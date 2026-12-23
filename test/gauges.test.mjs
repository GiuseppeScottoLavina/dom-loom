import test from 'node:test';
import assert from 'node:assert/strict';
import { meterTone } from '../src/behaviors/gauges.js';

// What Chrome and Safari colour, also right on the two boundaries.
const tones = (low, high, optimum) => [0, 1, 2, 3, 4, 5].map((value) => meterTone({ value, low, high, optimum })).join('');

test('a meter has the tone the browser gives it', () => {
  assert.equal(tones(2, 4, 5), '221100', 'more is better');
  assert.equal(tones(2, 4, 0), '000112', 'less is better');
  assert.equal(tones(2, 4, 3), '110001', 'the middle is best');
  assert.equal(tones(0, 5, 2.5), '000000', 'no boundaries');
});
