import test from 'node:test';
import assert from 'node:assert/strict';
import { pull } from '../src/primitives/pull.js';
import { Scene } from '../src/core/scene.js';
import { offsetAt } from '../src/core/mapper.js';

const field = (strength) => {
  const scene = new Scene();
  pull(scene, [100, 100, 140, 48], 120, strength);
  return (x, y) => offsetAt(x, y, scene.data, scene.count);
};

test('pull leaves the box, its edge and everything past the reach where they are', () => {
  const at = field(1);
  for (const [x, y] of [[170, 124], [100, 100], [240, 148], [100, 124], [360, 124], [170, 268], [0, 0]]) {
    assert.deepEqual(at(x, y), { x: 0, y: 0 }, `${x},${y}`);
  }
});

test('pull draws the space in along the outward normal, the same on every side', () => {
  const at = field(1);
  // 40 px right of the box: it shows what lies 40 + 40·(2/3)² px out.
  assert.ok(Math.abs(at(280, 124).x - 40 * (2 / 3) ** 2) < 1e-9);
  assert.equal(at(280, 124).y, 0);
  assert.equal(at(280, 124).x, -at(60, 124).x);
  assert.equal(at(170, 188).y, -at(170, 60).y);
  // Past a corner the pull points away from the corner.
  const o = at(260, 168);
  assert.ok(Math.abs(o.x - o.y) < 1e-9 && o.x > 0);
});

test('pull keeps the inverse map in order up to its maximum', () => {
  for (const strength of [1, 2, 5]) {
    const at = field(strength);
    for (let x = -30; x < 380; x += 1) {
      for (let y = -30; y < 290; y += 1) {
        const o = at(x, y), a = at(x + 1, y), b = at(x, y + 1);
        const det = (1 + a.x - o.x) * (1 + b.y - o.y) - (a.y - o.y) * (b.x - o.x);
        assert.ok(det > .3, `${strength} ${x},${y} ${det}`);
      }
    }
  }
});
