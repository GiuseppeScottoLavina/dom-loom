import assert from 'node:assert/strict';
import test from 'node:test';
import { Waters } from '../src/behaviors/waters.js';
import { Vessels, mergeLayers } from '../src/behaviors/vessels.js';
import { mapThrough } from '../src/core/mapper.js';
import { primitives } from '../src/core/primitives.js';
import { Scene, U, UNIFORM_FLOATS } from '../src/core/scene.js';
import { buildShader } from '../src/core/shader.js';
import { WATER, waterShift } from '../src/primitives/water.js';
import { VESSEL } from '../src/primitives/vessel.js';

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

test('both primitives are in the shader the page builds, each helper once', () => {
  const code = buildShader(primitives.all());
  for (const part of ['fn swellAt(', 'fn causticAt(']) assert.equal(code.split(part).length, 2, part);
  for (const kind of [WATER, VESSEL]) assert.ok(code.includes(`kind == ${kind}u`));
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
function tank(shares) {
  const layer = ([key, share, color = 'rgb(255, 0, 0)']) => ({ dataset: { key }, style: { backgroundColor: color, getPropertyValue: () => String(share) } });
  const el = { children: shares.map(layer), getAttribute: () => 'mix' };
  globalThis.getComputedStyle = (node) => node.style;
  const stage = { gpu: true, reduced: false, wakes: 0, source: { querySelectorAll: () => [el] }, observe() {}, wake() { this.wakes++; } };
  const vessels = new Vessels(stage);
  return {
    stage, vessels,
    set(next) { el.children = next.map(layer); vessels.sync(); },
    levels: () => vessels.states.get('mix').layers.map((l) => Math.round(l.level.x * 10) / 10),
  };
}

test('a vessel starts at rest, pours to new levels and rests on them', () => {
  const t = tank([['a', 60], ['b', 40]]);
  assert.equal(t.vessels.step(0, 1 / 30), false, 'at rest from the start');
  assert.deepEqual(t.levels(), [60, 40]);
  t.set([['a', 30], ['c', 50], ['b', 20]]);
  assert.equal(t.stage.wakes, 1);
  assert.deepEqual(t.levels(), [60, 0, 40], 'it goes on from the old levels');
  let frames = 0;
  let sum = [Infinity, -Infinity];
  while (t.vessels.step(0, 1 / 30) && frames++ < 400) {
    const total = t.vessels.states.get('mix').layers.reduce((s, l) => s + l.level.x, 0);
    sum = [Math.min(sum[0], total), Math.max(sum[1], total)];
  }
  assert.ok(frames > 20 && frames < 200, `it settles in ${(frames / 30).toFixed(1)} s`);
  assert.deepEqual(t.levels(), [30, 50, 20]);
  assert.ok(sum[0] > 99.5 && sum[1] < 100.5, `a full vessel stays full while it pours (${sum})`);
  t.set([['a', 30], ['c', 50], ['b', 20]]);
  assert.equal(t.stage.wakes, 1, 'the same layers drawn again move nothing');
  t.set([]);
  while (t.vessels.step(0, 1 / 30)) frames++;
  assert.deepEqual(t.levels(), []);
});

test('with reduced motion a vessel is at its new levels at once', () => {
  const t = tank([['a', 60]]);
  t.stage.reduced = true;
  t.set([['a', 20], ['b', 80]]);
  assert.deepEqual(t.levels(), [20, 80]);
  assert.equal(t.vessels.step(0, 1 / 30), false);
});
