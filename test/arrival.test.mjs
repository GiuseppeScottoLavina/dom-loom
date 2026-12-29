// An arrival from a point: where its front is, from the first frame to the last.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrivalFront } from '../src/primitives/materialize.js';

const rect = [40, 60, 300, 80];

test('the front starts at the point and passes the farthest corner by the depth of its grains', () => {
  const far = Math.hypot(280, 60);
  assert.ok(arrivalFront(rect, [20, 20], 0) <= 0.01);
  assert.ok(arrivalFront(rect, [20, 20], 0) > 0, 'never 0: that is an arrival without a point');
  assert.equal(arrivalFront(rect, [20, 20], 1), far + 56);
  let last = 0;
  for (let k = 0.05; k <= 1; k += 0.05) {
    const at = arrivalFront(rect, [20, 20], k);
    assert.ok(at > last);
    last = at;
  }
});

test('from a point outside the element, it starts at the edge nearest to it', () => {
  assert.equal(arrivalFront(rect, [-30, 40], 0), 30);
  assert.equal(arrivalFront(rect, [303, 84], 0), 5);
});
