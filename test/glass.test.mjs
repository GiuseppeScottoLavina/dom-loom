import test from 'node:test';
import assert from 'node:assert/strict';
import { GLASS } from '../src/primitives/glass.js';
import { Scene } from '../src/core/scene.js';
import { offsetAt } from '../src/core/mapper.js';

test('glass keeps its boundary and centre fixed and refracts opposite rims symmetrically', () => {
  const scene = new Scene();
  scene.push(GLASS, [20, 10, 200, 160], [36, 1]);
  const at = (x, y) => offsetAt(x, y, scene.data, scene.count);
  for (const [x, y] of [[19, 20], [20, 28], [38, 10], [120, 90], [56, 46], [220, 30]]) {
    assert.deepEqual(at(x, y), { x: 0, y: 0 });
  }
  assert.ok(Math.abs(at(38, 90).x - 6.48) < 1e-6);
  assert.equal(at(38, 90).x, -at(202, 90).x);
  assert.equal(at(120, 28).y, -at(120, 152).y);
  assert.equal(at(38, 28).x, at(38, 90).x / 2);
});

test('the glass inverse map preserves local orientation even around corners', () => {
  const scene = new Scene();
  scene.push(GLASS, [0, 0, 144, 144], [36, 1]);
  const at = (x, y) => offsetAt(x, y, scene.data, scene.count);
  for (let x = 0; x < 144; x++) {
    for (let y = 0; y < 144; y++) {
      const o = at(x, y), a = at(x + 1, y), b = at(x, y + 1);
      const det = (1 + a.x - o.x) * (1 + b.y - o.y) - (a.y - o.y) * (b.x - o.x);
      assert.ok(det > .25);
    }
  }
});

test('rounded glass follows the inward normal and leaves the clipped corners untouched', () => {
  const scene = new Scene();
  scene.push(GLASS, [20, 10, 200, 104], [28, 1, 52]);
  const at = (x, y) => offsetAt(x, y, scene.data, scene.count);
  assert.deepEqual(at(28, 18), { x: 0, y: 0 });
  assert.deepEqual(at(72, 62), { x: 0, y: 0 });
  for (let i = 0; i <= 90; i++) {
    const angle = i * Math.PI / 180;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const o = at(72 - 38 * dx, 62 - 38 * dy);
    assert.ok(Math.abs(o.x - dx * 5.04) < 1e-6);
    assert.ok(Math.abs(o.y - dy * 5.04) < 1e-6);
  }
});

test('a capsule at maximum bevel thickness keeps radial targets in order', () => {
  const scene = new Scene();
  scene.push(GLASS, [0, 0, 128, 64], [32, 1, 32]);
  let last = -Infinity;
  for (let x = 0; x <= 128; x += .05) {
    const mapped = x + offsetAt(x, 32, scene.data, scene.count).x;
    assert.ok(mapped > last);
    last = mapped;
  }
});
