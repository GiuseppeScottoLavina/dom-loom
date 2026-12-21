import { Transport } from '../src/engines/transport.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ElasticGrid } from '../src/engines/elastic-grid.js';
import { radial } from '../src/primitives/radial.js';
import { Scene, FIELD_COLS, FIELD_ROWS } from '../src/core/scene.js';
import { offsetAt } from '../src/core/mapper.js';

test('radial fields keep targets ordered, with an exact identity outside the disc', () => {
  for (const gain of [-10, -0.5, 0.5, 10]) {
    const scene = new Scene();
    radial(scene, 100, 100, 80, gain);
    let previous = -Infinity;
    for (let x = 0; x <= 200; x += 0.125) {
      const o = offsetAt(x, 100, scene.data, scene.count);
      assert.equal(o.y, 0);
      assert.ok(x + o.x > previous);
      previous = x + o.x;
      if (Math.abs(x - 100) >= 80 || x === 100) assert.equal(o.x, 0);
      else assert.equal(Math.sign(o.x), Math.sign((100 - x) * gain));
    }
    assert.deepEqual(offsetAt(30, 30, scene.data, scene.count), { x: 0, y: 0 });
  }
});

test('fields compose in scene coordinates and skip degenerate inputs', () => {
  const scene = new Scene();
  for (const r of [0, -2, Infinity, NaN]) radial(scene, 0, 0, r, 1);
  radial(scene, NaN, 0, 50, 1);
  radial(scene, 0, 0, 50, 0);
  assert.equal(scene.count, 0);
  radial(scene, 0, 0, 10, .4);
  radial(scene, 6, 0, 10, .4);
  const o = offsetAt(3, 4, scene.data, scene.count);
  assert.equal(o.x, 0);
  assert.ok(Math.abs(o.y + 1.8) < 1e-6);
});

function excited() {
  const g = new ElasticGrid(13, 9);
  g.kick(6, 4, 800, -400);
  return g;
}

test('elastic grid gives identical states at 30, 60, 90, 120 and 144 Hz', () => {
  const reference = excited();
  for (let i = 0; i < 60; i++) reference.step(1 / 120);
  assert.ok(reference.data.some(Boolean));
  for (const hz of [30, 60, 90, 120, 144]) {
    const g = excited();
    for (let i = 0; i < hz / 2; i++) g.step(1 / hz);
    assert.deepEqual(g.data, reference.data);
    assert.deepEqual(g.velocity, reference.velocity);
  }
});

test('elastic waves propagate symmetrically, pin the rim and become exactly idle', () => {
  const g = excited();
  const dx = (x, y) => g.data[2 * (y * g.cols + x)];
  g.step(1 / 60);
  assert.ok(dx(5, 4) > 0);
  assert.equal(dx(5, 4), dx(7, 4));
  assert.equal(dx(6, 3), dx(6, 5));
  for (let i = 0; i < 180; i++) {
    g.step(1 / 60);
    assert.equal(dx(0, 4), 0);
    assert.equal(dx(6, 8), 0);
  }
  assert.equal(g.active, false);
  assert.ok(g.data.every(x => x === 0) && g.velocity.every(x => x === 0));
  assert.equal(g.step(1), false);
});

test('tab resume is bounded and invalid impulses cannot pollute the field', () => {
  const g = excited(), reference = excited();
  g.step(NaN);
  g.step(3600);
  reference.step(.1);
  assert.deepEqual(g.data, reference.data);
  assert.throws(() => new ElasticGrid(2, 4), RangeError);
  assert.throws(() => new ElasticGrid(65536, 65536), RangeError);
  const grid = new ElasticGrid(FIELD_COLS, FIELD_ROWS);
  grid.kick(0, 2, 20, 10);
  grid.kick(3, 2, NaN, 1);
  grid.kick(3.1, 2, 10, 1);
  assert.equal(grid.step(.01), false);
  grid.kick(3, 2, Number.MAX_VALUE, -Number.MAX_VALUE);
  grid.step(.1);
  assert.ok(grid.data.every(Number.isFinite));
  grid.reset();
  assert.equal(grid.active, false);
  assert.equal(grid.remainder, 0);
});

test('transport retains UVs, reverses exactly and handles a moving or point destination', () => {
  const flight = new Transport(2, 1);
  const a = [10, 20, 80, 40], b = [100, 200, 40, 20];
  const buffer = flight.sample(a, b, -1, .3);
  assert.deepEqual([...buffer], [.25, .5, 30, 40, .75, .5, 70, 40]);
  const halfway = flight.sample(a, b, .5, .25).slice();
  assert.deepEqual([...halfway], [.25, .5, 27.5, 145, .75, .5, 57.5, 140]);
  assert.equal(flight.sample(a, b, 1, .25), buffer);
  assert.deepEqual([...buffer], [.25, .5, 110, 210, .75, .5, 130, 210]);
  assert.deepEqual(flight.sample(a, b, .5, .25), halfway);
  flight.sample(a, [12, 16, 0, 0], 2, .25);
  assert.deepEqual([...buffer], [.25, .5, 12, 16, .75, .5, 12, 16]);
});

test('transport rejects excessive allocations and invalid geometry before writing', () => {
  assert.throws(() => new Transport(129, 128), RangeError);
  const flight = new Transport(128, 128);
  const rect = [0, 0, 200, 100];
  const copy = flight.sample(rect, rect, .5).slice();
  assert.equal(copy.byteLength, 256 * 1024);
  assert.throws(() => flight.sample(rect, [0, 0, -1, 0], .8), RangeError);
  assert.throws(() => flight.sample(rect, rect, NaN), RangeError);
  assert.deepEqual(flight.data, copy);
});
