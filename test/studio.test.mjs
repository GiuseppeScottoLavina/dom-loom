import test from 'node:test';
import assert from 'node:assert/strict';
import { publish } from '../src/engines/fields.js';
import { Scene, U, UNIFORM_FLOATS } from '../src/core/scene.js';
import { mapThrough, offsetAt } from '../src/core/mapper.js';
import { definePrimitive, primitives } from '../src/core/primitives.js';
import { ORGANIC } from '../src/primitives/organic.js';
import { MATERIAL, HEAT_N, HEAT_ITEMS, HEAT_SIDE, HEAT_TOP, HEAT_BOTTOM } from '../src/primitives/material.js';
import { PORTAL } from '../src/primitives/portal.js';
import { TRANSPORT } from '../src/primitives/transport.js';
import { createHistory } from '../src/components/history.js';

function field() {
  return { data: new Float32Array(4), active: false, writes: 0, changed() { this.writes++; } };
}

test('layers are isolated across stages, removable in either order and never feed back into a solver', () => {
  for (const reverse of [true, false]) {
    const f = field(), other = field();
    const a = new Float32Array([1, 2, 3, 4]), b = new Float32Array([2, -1, 0, -4]);
    publish(f, a, true);
    publish(other, b, true);
    publish(f, b, true);
    assert.deepEqual([...f.data], [3, 1, 3, 0]);
    assert.deepEqual([...a], [1, 2, 3, 4]);
    assert.deepEqual([...b], [2, -1, 0, -4]);
    const frozen = f.data.slice();
    a.fill(5);
    publish(f, a, true);
    assert.deepEqual([...f.data], [7, 4, 5, 1]);
    publish(f, reverse ? a : b, false);
    assert.deepEqual(f.data, reverse ? b : a);
    assert.ok(f.active);
    publish(f, reverse ? b : a, false);
    assert.ok(!f.active && f.data.every(v => v === 0));
    assert.deepEqual([...frozen], [3, 1, 3, 0]);
    assert.ok(other.active);
    assert.deepEqual(other.data, b);
    publish(f, a, false);
    assert.equal(f.writes, 5);
    assert.throws(() => publish(f, f.data, true), RangeError);
    assert.throws(() => publish(f, new Float32Array(1), true), RangeError);
  }
});

function uniforms() {
  const u = new Float32Array(UNIFORM_FLOATS);
  u.set([600, 400, 300, 200], U.viewport);
  return u;
}

// A displacement for the tests: strictly inside its rect (not on its edge), every point
// shifts by q.xy.
const SHIFT = definePrimitive({
  kind: 60,
  name: 'test-shift',
  offset: {
    wgsl: 'if (p.x > it.r.x && p.y > it.r.y && p.x < it.r.x + it.r.z && p.y < it.r.y + it.r.w) { o += it.q.xy; }',
    js(x, y, d, b, out) {
      if (x <= d[b + 4] || y <= d[b + 5] || x >= d[b + 4] + d[b + 6] || y >= d[b + 5] + d[b + 7]) return;
      out.x += d[b + 12];
      out.y += d[b + 13];
    },
  },
});

test('portal forwards one hop, keeps half-open bounds and composes with the target displacement', () => {
  const s = new Scene(), u = uniforms();
  s.push(PORTAL, [0, 0, 50, 25], [100, 50, 150, 100]);
  s.push(PORTAL, [100, 50, 150, 100], [0, 0, 50, 25]);
  s.push(SHIFT, [100, 50, 150, 100], [0, 0, 0, 0], [3, -5]);
  assert.deepEqual(mapThrough(25, 12.5, u, s.data, s.count), { x: 178, y: 95 });
  assert.deepEqual(mapThrough(50, 10, u, s.data, s.count), { x: 50, y: 10 });
  assert.deepEqual(mapThrough(0, 0, u, s.data, s.count), { x: 100, y: 50 });
});

test('only heat changes input. A flight leaves the underlying control active', () => {
  const s = new Scene(), u = uniforms(), area = [0, 0, 150, 150];
  s.push(TRANSPORT, area, area, [50, 50, 100, 100], .5, 20, 20);
  // A ping, ink and a hologram are light: they leave every point where it is.
  for (const mode of [0, 2, 3]) s.push(MATERIAL, area, [75, 75, 30, 1], [1, 1, 1], mode);
  assert.deepEqual(mapThrough(75, 75, u, s.data, s.count), { x: 75, y: 75 });
  s.push(MATERIAL, area, [75, 75, 30, 1], [], 1, .7);
  const at = (x, y) => offsetAt(x, y, s.data, s.count);
  // At the hot spot the haze has its full strength; its clock (h.z) is 0.7 s.
  const t = .7;
  assert.ok(Math.abs(at(75, 75).x - (Math.sin(75 * .31 + t * 7) + .5 * Math.sin(75 * .17 - t * 4.3 + 75 * .04)) * 2.2) < 1e-6);
  assert.ok(Math.abs(at(75, 75).y - Math.sin(75 * .19 + t * 5.1) * .9) < 1e-6);
  assert.deepEqual(at(0, 75), { x: 0, y: 0 });
  assert.ok(Math.abs(at(10, 75).x) < .001);
  // The heat rises: a radius above the spot it is far stronger than a radius below.
  const strength = (y) => {
    const one = new Scene();
    one.push(MATERIAL, area, [75, 75, 30, 1], [], 1, 0);
    // With the clock at 0 and x = 75 the waves' phase is known: divide it out.
    const o = offsetAt(75, y, one.data, one.count);
    return Math.abs(o.y / Math.sin(75 * .19));
  };
  assert.ok(strength(45) > 4 * strength(105), `above ${strength(45)}, below ${strength(105)}`);
});

test('a heat field bends the air above a hot bar only, one item at each point along it', () => {
  // A bar 420 x 12 at (100, 200), hot over its left half, as six items over the same area.
  const bar = [100, 200, 420, 12];
  const area = [bar[0] - HEAT_SIDE, bar[1] - HEAT_TOP, bar[2] + 2 * HEAT_SIDE, bar[3] + HEAT_TOP + HEAT_BOTTOM];
  const T = Array.from({ length: HEAT_N }, (_, i) => (i < 21 ? 1.2 : 0));
  const s = new Scene();
  for (let k = 0; k < HEAT_ITEMS; k++) {
    const part = T.slice(k * 7, k * 7 + 8);
    s.push(MATERIAL, area, part.slice(0, 4), part.slice(4, 8), 4, 0.7, k * 7);
  }
  const at = (x, y) => offsetAt(x, y, s.data, s.count);
  const size = (o) => Math.hypot(o.x, o.y);
  // Above the hot half the air moves; above the cold half, below the bar and beyond the area, not.
  const above = (x) => Math.max(...[180, 186, 190, 194].map((y) => size(at(x, y))));
  assert.ok(above(160) > 0.5, `above the hot half: ${above(160)}`);
  assert.ok(above(460) < 1e-3, `above the cold half: ${above(460)}`);
  assert.ok(size(at(160, 230)) < 1e-6, 'below the bar');
  assert.ok(size(at(160, area[1] - 1)) < 1e-6, 'beyond the area');
  // Where one item hands over to the next (sample 7), the haze goes on without a step.
  const seam = bar[0] + 7 / (HEAT_N - 1) * bar[2];
  for (const y of [182, 190]) {
    const [a, b] = [at(seam - 0.01, y), at(seam + 0.01, y)];
    assert.ok(Math.abs(a.x - b.x) < 0.02 && Math.abs(a.y - b.y) < 0.02, `continuous at the seam (${a.x}, ${b.x})`);
  }
});

test('organic cut protects the old page, opens in both directions and yields every pixel at completion', () => {
  const u = uniforms();
  u[U.wipeActive] = 1;
  u[U.wipeBand] = .25;
  u[U.wipeStyle] = ORGANIC;
  const sample = x => mapThrough(x, 100, u, new Float32Array(0), 0);
  for (const dir of [-1, 1]) {
    u[U.wipeDir] = dir;
    u[U.wipeFront] = 0;
    for (let x = 0; x < 300; x++) assert.equal(sample(x), null);
    u[U.wipeFront] = .625;
    assert.equal(sample(dir > 0 ? 290 : 10), null);
    assert.ok(sample(dir > 0 ? 10 : 290));
    u[U.wipeFront] = 1.25;
    for (let x = 0; x < 300; x++) assert.deepEqual(sample(x), { x, y: 100 });
  }
  assert.equal(primitives.get(ORGANIC).name, 'organic');
});

test('checkpoint storage enforces bytes, privacy, expiry, cancellation and teardown', async t => {
  const noop = () => {};
  const stub = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  };
  let resize, change, now = 0, blocked = false;
  stub('ResizeObserver', class { constructor(f) { resize = f; } observe() {} disconnect() {} });
  stub('MutationObserver', class { constructor(f) { change = f; } observe() {} disconnect() {} });
  stub('document', new EventTarget());
  stub('performance', { now: () => now });
  const owner = { clients: new Set() };
  const frame = () => ({ width: 1024, height: 1024 });
  const stage = { behavior: () => owner, gpu: true, isConnected: true, clientWidth: 512, clientHeight: 512,
    matches: () => false, source: { querySelector: () => blocked }, querySelector: frame, contains: () => false,
    _still: async () => frame() };
  const h = createHistory(stage);
  t.after(() => h.dispose());
  for (let i = 0; i < 7; i++) assert.ok(await h.capture());
  assert.equal(h.length, 4);
  assert.equal(h.bytes, 16 * 1024 * 1024);
  const preview = { getContext: () => ({ clearRect: noop, drawImage: noop }) };
  assert.ok(h.show(preview, 3));
  assert.equal(h.show(preview, 4), false);
  now = 16000;
  assert.equal(h.show(preview), false);
  assert.equal(h.bytes, 0);
  await h.capture();
  blocked = true;
  change();
  assert.equal(h.length, 0);
  assert.equal(await h.capture(), false);
  blocked = false;
  await h.capture();
  stage.clientWidth++;
  resize();
  assert.equal(h.bytes, 0);
  const pending = h.capture();
  h.clear();
  assert.equal(await pending, false);
  assert.equal(h.length, 0);
  h.dispose();
  assert.equal(owner.clients.size, 0);
  assert.equal(await h.capture(), false);
});
