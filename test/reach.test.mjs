// The lists each pixel walks (core/reach.js): who is in them, in what order, and the box of each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listReach, REACH_FLOATS } from '../src/core/reach.js';
import { U, UNIFORM_FLOATS } from '../src/core/scene.js';

const GHOST = 6;
const MORPH = 4;
const GLOW = 50; // paints light, says where
const LAMP = 51; // paints light, does not say where
const DENT = 52; // moves the picture
const BOTH = 53;
const boxed = (d, b) => [d[b + 4] - 10, d[b + 5] - 10, d[b + 4] + d[b + 6] + 10, d[b + 5] + d[b + 7] + 10];
const tables = {
  lights: { [GLOW]: { reach: boxed }, [LAMP]: {}, [BOTH]: { reach: 'rect' } },
  moves: { [DENT]: true, [BOTH]: true },
};

function list(items) {
  const data = new Float32Array(items.length * 16);
  items.forEach((item, i) => data.set(item, i * 16));
  const uniforms = new Float32Array(UNIFORM_FLOATS);
  const reach = new Float32Array(data.length);
  listReach({ data, count: items.length }, tables, uniforms, reach);
  let at = 0;
  const take = (n) => Array.from({ length: n }, () => {
    const b = at++ * REACH_FLOATS;
    return { box: [...reach.subarray(b, b + 4)], item: reach[b + 4] };
  });
  return { lights: take(uniforms[U.lights]), offsets: take(uniforms[U.offsets]), flights: take(uniforms[U.flights]) };
}
const item = (kind, h, r, p = [0, 0, 0, 0], q = [0, 0, 0, 0]) => [kind, ...h, ...r, ...p, ...q];
const still = [0, 0, 0];
const contains = (box, [x, y, w, h]) => box[0] <= x && box[1] <= y && box[2] >= x + w && box[3] >= y + h;

test('lights, offsets and flights are listed apart, each in the order of the scene', () => {
  const { lights, offsets, flights } = list([
    item(DENT, still, [0, 0, 10, 10]), item(GLOW, still, [20, 20, 10, 10]), item(MORPH, still, [1, 1, 5, 5]),
    item(BOTH, still, [40, 40, 10, 10]), item(GHOST, still, [50, 50, 5, 5]), item(GLOW, still, [60, 60, 1, 1]),
  ]);
  assert.deepEqual(lights.map((x) => x.item), [1, 3, 5]);
  assert.deepEqual(offsets.map((x) => x.item), [0, 3]);
  assert.deepEqual(flights.map((x) => x.item), [2, 4]);
});

test('a light reaches as far as it says, its rect, or everywhere when it says nothing', () => {
  const { lights } = list([
    item(GLOW, still, [20, 30, 10, 10]), item(BOTH, still, [40, 50, 10, 20]), item(LAMP, still, [0, 0, 1, 1]),
  ]);
  assert.deepEqual(lights[0].box, [10, 20, 40, 50]);
  assert.deepEqual(lights[1].box, [40, 50, 50, 70]);
  assert.ok(contains(lights[2].box, [-1e6, -1e6, 2e6, 2e6]));
});

test('a flight reaches its streak and its places in the old and the new picture', () => {
  const r = [100, 100, 50, 20];
  const { flights } = list([
    item(MORPH, [0.5, 30, -12], r, [300, 90, 50, 20], [10, 200, 60, 25]),
    item(GHOST, [0, 0.5, 1], [5, 6, 7, 8]),
  ]);
  const { box } = flights[0];
  assert.ok(contains(box, [70, 100, 80, 32]), 'the streak runs against the speed');
  assert.ok(contains(box, [282, 90, 86, 20]), 'the old place, and 18 px of push beside it');
  assert.ok(contains(box, [10, 200, 60, 25]), 'the new place');
  assert.deepEqual(flights[1].box, [5, 6, 12, 14]);
});

test('the lists of a full scene fit in as much room as its items', () => {
  const { lights, offsets, flights } = list(Array.from({ length: 200 }, (_, i) => item(i % 4 ? BOTH : MORPH, still, [i, 0, 1, 1])));
  assert.deepEqual([lights.length, offsets.length, flights.length], [150, 150, 50]);
  assert.equal(flights.at(-1).item, 196);
});
