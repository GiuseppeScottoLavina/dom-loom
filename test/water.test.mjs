import assert from 'node:assert/strict';
import test from 'node:test';
import { Waters } from '../src/behaviors/waters.js';
import { Vessels, mergeLayers } from '../src/behaviors/vessels.js';
import { mapThrough } from '../src/core/mapper.js';
import { primitives } from '../src/core/primitives.js';
import { Scene, U, UNIFORM_FLOATS } from '../src/core/scene.js';
import { buildShader } from '../src/core/shader.js';
import { WATER, waterShift } from '../src/primitives/water.js';
import { SPLASH, SPLASH_S, splashShift } from '../src/primitives/splash.js';
import { PourSim } from '../src/behaviors/pour-sim.js';
import { POUR, RING_GLASS, RING_POUR, RING_VESSEL, VESSEL } from '../src/primitives/vessel.js';

const W = 640;
const H = 400;
const uniforms = () => {
  const u = new Float32Array(UNIFORM_FLOATS);
  u[U.viewport + 2] = W;
  u[U.viewport + 3] = H;
  return u;
};

test('the swell maps a click to what is shown there, stays within its size and is still at the edge', () => {
  const rect = [40, 40, 400, 200];
  const scene = new Scene();
  scene.push(WATER, rect, [2.2, 7.5, 1, 1], [1, 1, 1]);
  let most = 0;
  for (let x = 60; x < 420; x += 17) {
    for (let y = 60; y < 220; y += 13) {
      const o = waterShift(x, y, rect, 2.2, 7.5);
      const p = mapThrough(x, y, uniforms(), scene.data, scene.count);
      assert.ok(Math.abs(p.x - x - o.x) < 1e-3 && Math.abs(p.y - y - o.y) < 1e-3);
      most = Math.max(most, Math.hypot(o.x, o.y));
    }
  }
  assert.ok(most > 0.8 && most < 2.3, `a swell of 2.2 px moves the picture by ${most.toFixed(2)} px at most`);
  assert.deepEqual(waterShift(40, 100, rect, 2.2, 7.5), { x: 0, y: 0 });
  assert.deepEqual(mapThrough(500, 300, uniforms(), scene.data, scene.count), { x: 500, y: 300 }, 'outside the water nothing moves');
});

test('the rings of a drop map a click to what is shown there, never fold the picture, and go out', () => {
  const rect = [40, 40, 560, 300];
  const at = [300, 180];
  for (const strength of [0.5, 1, 2]) {
    let most = 0;
    for (const age of [0.05, 0.2, 0.45, 0.9]) {
      const scene = new Scene();
      scene.push(SPLASH, rect, [...at, age, strength], [1, 1, 1]);
      let before = null;
      for (let x = 300; x < 590; x += 0.5) {
        const o = splashShift(x, 180, rect, at, age, strength);
        const p = mapThrough(x, 180, uniforms(), scene.data, scene.count);
        assert.ok(Math.abs(p.x - x - o.x) < 1e-3 && Math.abs(p.y - 180 - o.y) < 1e-3);
        if (before !== null) assert.ok(x + o.x > before, `the picture folds at ${x}, ${age} s after a drop of ${strength}`);
        before = x + o.x;
        most = Math.max(most, Math.abs(o.x));
      }
    }
    assert.ok(most > 2.5 * strength && most < 5.1 * strength, `a drop of ${strength} moves it by ${most.toFixed(1)} px`);
  }
  assert.deepEqual(splashShift(40, 180, rect, at, 0.9, 1), { x: 0, y: 0 }, 'still at the edge');
  assert.ok(Math.abs(splashShift(420, 180, rect, at, SPLASH_S, 1).x) < 1e-9);
});

test('the primitives are in the shader the page builds, each helper once', () => {
  const code = buildShader(primitives.all());
  for (const part of ['fn swellAt(', 'fn causticAt(', 'fn vesselTop(', 'fn pourOn(', 'fn ringPoint(', 'fn ringsAt(']) assert.equal(code.split(part).length, 2, part);
  for (const kind of [WATER, VESSEL, POUR, RING_VESSEL, RING_POUR, RING_GLASS, SPLASH]) assert.ok(code.includes(`kind == ${kind}u`));
});

/** A page with one [water] element, and the user and the clock in the test's hands. */
function lake({ attributes = {}, top = 10 } = {}) {
  const listeners = [];
  const doc = { hidden: false, modals: [], querySelectorAll() { return this.modals; }, defaultView: { innerWidth: 800, innerHeight: 600 } };
  const el = {
    getAttribute: (name) => ({ water: '', ...attributes })[name] ?? null,
    getBoundingClientRect: () => ({ left: 0, right: 300, top, bottom: top + 100, width: 300, height: 100 }),
  };
  const stage = {
    ownerDocument: doc, gpu: true, reduced: false, wakes: 0, drawn: 0,
    source: { querySelector: () => el, querySelectorAll: () => [el] },
    visible: () => true, rectOf: () => [0, 0, 300, 100],
    wake() { this.wakes++; }, draw() { this.drawn++; },
    listenGlobal(type, fn) { listeners.push(fn); },
  };
  let now = 1000;
  const real = performance.now;
  performance.now = () => now;
  const water = new Waters(stage);
  return {
    stage, doc, water,
    run(seconds) {
      let last = false;
      for (let i = 0; i < seconds * 30; i++) last = water.step(now += 1000 / 30, 1 / 30);
      return last;
    },
    move() { listeners[0](); },
    scrollTo(y) { top = y; },
    done() { performance.now = real; },
  };
}

test('water rests when nobody is there, and the next move wakes it', () => {
  const l = lake({ attributes: { 'water-idle': '5' } });
  try {
    assert.equal(l.run(3), true);
    assert.equal(l.water.amount, 1);
    assert.equal(l.run(5), false, 'no frames after the idle time and the calm');
    assert.equal(l.water.amount, 0);
    const before = l.stage.drawn;
    l.water.emit({});
    assert.equal(l.stage.drawn, before, 'and nothing is drawn over the page');
    l.move();
    assert.equal(l.stage.wakes, 1);
    assert.equal(l.run(1), true);
  } finally { l.done(); }
});

test('water never runs off screen, behind a modal dialog, in a hidden page or with reduced motion', () => {
  const l = lake({ attributes: { 'water-idle': '0' } });
  try {
    assert.equal(l.run(60), true, 'water-idle="0" does not tire');
    l.scrollTo(-400);
    assert.equal(l.run(0.5), false);
    l.move();
    assert.equal(l.stage.wakes, 0, 'a move elsewhere on the page does not wake water out of sight');
    l.scrollTo(10);
    assert.equal(l.run(0.5), true);
    l.doc.modals = [{ contains: () => false }];
    assert.equal(l.run(0.5), false);
    l.doc.modals = [{ contains: () => true }];
    assert.equal(l.run(0.5), true, 'water in the dialog itself moves');
    l.doc.modals = [];
    l.doc.hidden = true;
    assert.equal(l.run(0.5), false);
    l.doc.hidden = false;
    l.stage.reduced = true;
    assert.equal(l.run(0.5), false);
    assert.equal(l.water.amount, 0);
  } finally { l.done(); }
});

const keys = (merged) => merged.map(({ old, next }) => `${old ? old.key : '+'}>${next ? next.key : '-'}`).join(' ');
const layers = (s) => [...s].map((key) => ({ key }));

test('layers keep their place, leave from where they were and arrive where they belong', () => {
  assert.equal(keys(mergeLayers(layers('abc'), layers('abc'))), 'a>a b>b c>c');
  assert.equal(keys(mergeLayers(layers('abc'), layers('axbc'))), 'a>a +>x b>b c>c');
  assert.equal(keys(mergeLayers(layers('abc'), layers('ac'))), 'a>a b>- c>c');
  assert.equal(keys(mergeLayers([], layers('ab'))), '+>a +>b');
  // Two that change places: one stays, the other drains and rises again on the other side.
  assert.equal(keys(mergeLayers(layers('ab'), layers('ba'))).split(' ').length, 3);
});

/** A stage with one vessel whose layers the test sets. */
function tank(shares, width = 300, ring = 0) {
  const layer = ([key, share, color = 'rgb(255, 0, 0)']) => ({ dataset: { key }, style: {
    backgroundColor: color, own: { '--share': String(share) },
    getPropertyValue(name) { return this.own[name] ?? ''; }, setProperty(name, value) { this.own[name] = value; },
  } });
  const el = { children: shares.map(layer), by: null, getAttribute(name) { return name === 'vessel' ? 'mix' : this.by; }, hasAttribute: (name) => name === 'ring' && ring > 0, style: { backgroundColor: 'rgb(0, 0, 0)', paddingTop: `${ring || 10}px` } };
  globalThis.getComputedStyle = (node) => node.style;
  const stage = {
    gpu: true, reduced: false, wakes: 0, drawn: [],
    source: { querySelectorAll: () => [el] }, rectOf: () => [0, 0, width, ring ? width : 140], visible: () => true,
    observe() {}, wake() { this.wakes++; }, draw(name, scene, what) { this.drawn.push(what); },
  };
  const vessels = new Vessels(stage);
  const layers = () => vessels.states.get('mix').layers;
  return {
    stage, vessels, layers, el,
    set(next) { el.children = next.map(layer); vessels.sync(); },
    levels: () => layers().map((l) => Math.round(l.now * 10) / 10),
    /** Runs until it rests, or for `s` seconds; `each` sees every frame. Returns the seconds. */
    run(s = 12, each = () => {}) {
      let time = 0;
      while (time < s && vessels.step(0, 1 / 60)) {
        time += 1 / 60;
        vessels.emit({});
        each(stage.drawn.at(-1), time);
      }
      return time;
    },
  };
}

test('a vessel starts at rest, pours to new levels and rests on them', () => {
  const t = tank([['a', 60], ['b', 40]]);
  assert.equal(t.vessels.step(0, 1 / 30), false, 'at rest from the start');
  assert.deepEqual(t.levels(), [60, 40]);
  t.set([['a', 30], ['c', 50], ['b', 20]]);
  assert.equal(t.stage.wakes, 1);
  assert.deepEqual(t.levels(), [60, 0, 40], 'it goes on from the old levels');
  let most = 0;
  let streamed = 0;
  let first = null;
  const time = t.run(12, ({ streams, layers }) => {
    most = Math.max(most, t.layers().reduce((sum, l) => sum + l.now, 0));
    if (streams.length) streamed++;
    first ??= Math.max(...layers.at(-1).surface) - Math.min(...layers.at(-1).surface);
    for (const { surface } of layers) for (const y of surface) assert.ok(y >= 1 && y <= 140, `the liquid stays in the vessel (${y})`);
    layers.forEach(({ surface }, i) => i && surface.forEach((y, j) => assert.ok(y <= layers[i - 1].surface[j] + 0.01, 'no layer crosses the one under it')));
  });
  assert.ok(time > 1.5 && time < 4, `it settles in ${time.toFixed(1)} s`);
  assert.ok(streamed > 30, 'the new layer falls in as a stream');
  assert.ok(first < 0.5, `it starts from flat (${first} px)`);
  assert.ok(most < 100.5, `it never holds more than it can (${most})`);
  assert.deepEqual(t.levels(), [30, 50, 20]);
  t.set([['a', 30], ['c', 50], ['b', 20]]);
  assert.equal(t.stage.wakes, 1, 'the same layers drawn again move nothing');
  t.set([]);
  t.run();
  assert.deepEqual(t.levels(), []);
});

test('a layer that goes runs out without a stream, and what floats on it sinks there', () => {
  const t = tank([['a', 45], ['c', 25], ['b', 30]]);
  t.set([['a', 60], ['b', 40]]);
  let dip = 0;
  t.run(12, ({ streams, layers }) => {
    assert.equal(streams.length, 0);
    dip = Math.max(dip, Math.max(...layers.at(-1).surface) - Math.min(...layers.at(-1).surface));
  });
  assert.ok(dip > 4, `the top layer sinks (${dip.toFixed(1)} px)`);
  assert.deepEqual(t.levels(), [60, 40]);
});

test('a pour goes on when the page changes something else, and turns when it is changed again', () => {
  const t = tank([['a', 60], ['b', 40]]);
  const eggs = [['a', 45], ['c', 25], ['b', 30]];
  t.set(eggs);
  t.run(0.5);
  t.set(eggs); // any change in the stage reads the vessels again
  assert.equal(t.vessels.states.get('mix').streams[0].layer, t.layers()[1], 'the stream still fills its layer');
  t.run(0.2);
  const poured = t.levels()[1];
  assert.ok(poured > 3 && poured < 25, `half way (${poured})`);
  t.set([['a', 60], ['b', 40]]);
  assert.equal(t.levels()[1], poured, 'it turns from where it is');
  t.run(0.3);
  t.set(eggs);
  t.run();
  assert.deepEqual(t.levels(), [45, 25, 30]);
});

test('a share set in place pours the layer that grows most; every size of vessel settles', () => {
  for (const width of [30, 130, 600, 1600]) {
    const t = tank([['a', 20], ['b', 60], ['c', 20]], width);
    t.set([['a', 60], ['b', 20], ['c', 20]]);
    let layer;
    const time = t.run(12, ({ streams }) => { layer ??= streams.length && t.layers().findIndex((l) => l.stream); });
    assert.equal(layer, 0);
    assert.ok(time < 6, `${width} px wide: ${time.toFixed(1)} s`);
    assert.deepEqual(t.levels(), [60, 20, 20]);
  }
});

test('a tall vessel of many layers settles too: the waves between them do not feed each other', () => {
  for (const [width, shares, next] of [
    [200, [18, 22, 24, 36], [32, 18, 20, 30]],
    [160, [10, 20, 30, 15, 25], [30, 20, 10, 25, 15]],
    [400, [8, 12, 10, 14, 6, 16, 9, 11, 7, 7], [12, 8, 14, 10, 16, 6, 11, 9, 5, 9]],
  ]) {
    const t = tank(shares.map((share, i) => [`k${i}`, share]), width);
    t.stage.rectOf = () => [0, 0, width, 230];
    t.set(next.map((share, i) => [`k${i}`, share]));
    const time = t.run(12);
    assert.ok(time < 7, `${shares.length} layers: ${time.toFixed(1)} s`);
    assert.deepEqual(t.levels(), next);
  }
});

test('the shares of another measure (vessel-by) pour nothing; a new layer is poured all the same', () => {
  for (const ring of [0, 24]) {
    const t = tank([['a', 50], ['b', 30], ['c', 20]], 300, ring);
    t.el.by = 'weight';
    t.vessels.sync(); // as the page is drawn the first time
    t.el.by = 'cost';
    t.set([['a', 15], ['b', 65], ['c', 20]]);
    let streams = 0;
    let rough = 0;
    const time = t.run(12, (drawn) => {
      streams += drawn.streams.length;
      for (const { surface } of drawn.layers) rough = Math.max(rough, Math.max(...surface) - Math.min(...surface));
    });
    assert.equal(streams, 0);
    assert.ok(rough < 0.5, `the layers stay flat (${rough})`);
    assert.ok(time > 0.7 && time < 2, `${time.toFixed(1)} s`);
    assert.deepEqual(t.levels(), [15, 65, 20]);
    // The same measure: what grows is poured again.
    t.set([['a', 30], ['b', 50], ['c', 20]]);
    t.run(12, (drawn) => { streams += drawn.streams.length; });
    assert.ok(streams > 20);
    t.el.by = 'weight';
    t.set([['a', 30], ['d', 30], ['b', 20], ['c', 20]]);
    streams = 0;
    t.run(12, (drawn) => { streams = Math.max(streams, drawn.streams.length); });
    assert.equal(streams, 1, 'only the new one');
    assert.deepEqual(t.levels(), [30, 30, 20, 20]);
  }
});

test('a ring is a vessel laid out straight: its layers know where they start, and it closes when it is full', () => {
  const from = (t) => t.el.children.map((child) => child.style.getPropertyValue('--loom-from'));
  const t = tank([['a', 60], ['b', 40]], 140, 20);
  assert.deepEqual(from(t), ['0', '60']);
  t.set([['a', 30], ['c', 50], ['b', 20]]);
  assert.deepEqual(from(t), ['0', '30', '80']);
  const long = Math.PI * 120;
  let sim;
  const time = t.run(12, ({ rect, ring, layers, streams }) => {
    assert.deepEqual([ring.x, ring.y, ring.radius, ring.thick], [70, 70, 70, 20]);
    assert.ok(rect[2] === 20 && Math.abs(rect[3] - long) < 1e-6);
    for (const { surface } of layers) for (const y of surface) assert.ok(y >= 0 && y <= long + 0.01, String(y));
    for (const { x, width } of streams) assert.ok(x - width > 0 && x + width < 20, 'the stream is in the ring');
    sim ??= t.vessels.states.get('mix').sim;
  });
  assert.ok(time > 1.5 && time < 5, `it settles in ${time.toFixed(1)} s`);
  assert.deepEqual(t.levels(), [30, 50, 20]);
  assert.ok(Math.max(...t.stage.drawn.at(-1).layers.at(-1).surface) < 0.5, 'no air is left where it closes');
  t.set([['a', 50], ['c', 30], ['b', 20]]);
  t.run(0.6);
  sim = t.vessels.states.get('mix').sim;
  t.set([['a', 20], ['c', 60], ['b', 20]]);
  assert.equal(t.vessels.states.get('mix').sim, sim, 'a change on the way goes on with its waves, however thin it is');
});

test('liquids keep their mass and never go below nothing', () => {
  const sim = new PourSim(600, 130);
  const layers = [sim.layer(50), sim.layer(0), sim.layer(30)];
  for (let i = 0; i < 40; i++) {
    sim.add(layers[1], 0.5, 200, 12);
    sim.press(12, 200, 12);
    sim.step(layers, 1 / 60, 1.4);
  }
  for (const [i, mass] of [50, 20, 30].entries()) assert.ok(Math.abs(sim.mass(layers[i]) - mass) < 0.05, `layer ${i}: ${sim.mass(layers[i])}`);
  for (const { t } of layers) for (const v of t) assert.ok(v >= -1e-3, String(v));
  for (let i = 0; i < 40; i++) {
    sim.add(layers[1], -0.6, 400, 30);
    sim.step(layers, 1 / 20, 1.4);
  }
  assert.ok(sim.mass(layers[1]) < 0.01);
  for (const { t } of layers) for (const v of t) assert.ok(v >= -1e-3, String(v));
});

test('with reduced motion a vessel is at its new levels at once', () => {
  const t = tank([['a', 60]]);
  t.stage.reduced = true;
  t.set([['a', 20], ['b', 80]]);
  assert.deepEqual(t.levels(), [20, 80]);
  assert.equal(t.vessels.step(0, 1 / 30), false);
});
