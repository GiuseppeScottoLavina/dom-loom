import test from 'node:test';
import assert from 'node:assert/strict';
import { Gauges, meterTone } from '../src/behaviors/gauges.js';

// What Chrome and Safari colour, also right on the two boundaries.
const tones = (low, high, optimum) => [0, 1, 2, 3, 4, 5].map((value) => meterTone({ value, low, high, optimum })).join('');

test('a meter has the tone the browser gives it', () => {
  assert.equal(tones(2, 4, 5), '221100', 'more is better');
  assert.equal(tones(2, 4, 0), '000112', 'less is better');
  assert.equal(tones(2, 4, 3), '110001', 'the middle is best');
  assert.equal(tones(0, 5, 2.5), '000000', 'no boundaries');
});

/** The meters that carry the panel's wave at `now`, after hits given as [name, at, value, visible]. */
function waves(hits, now) {
  const meters = new Map();
  const hidden = new Set();
  const drawn = [];
  const stage = {
    source: { querySelectorAll: () => [...meters.values()] }, gpu: true, reduced: false,
    skin: { durations: { hit: 950, complete: 700 } },
    wake() {}, play() {}, buzz() {}, visible: (el) => !hidden.has(el), rectOf: () => [0, 0, 100, 10],
    draw: (name, scene, state) => { if (state.hit) drawn.push([state.el.name, state.hit.wave]); },
  };
  for (const [name] of hits) {
    if (!meters.has(name)) meters.set(name, { name, localName: 'meter', min: 0, max: 100, low: 30, high: 60, optimum: 100, value: 100, getAttribute: () => null, hasAttribute: () => false });
  }
  const gauges = new Gauges(stage);
  for (const [name, at, value, visible = true] of hits) {
    const el = meters.get(name);
    el.value = value;
    if (!visible) hidden.add(el);
    gauges.syncControl(el, at);
  }
  gauges.emit({}, now);
  return drawn;
}

test('of the hits of one blow, the hardest shakes the stage, whatever their order', () => {
  assert.deepEqual(waves([['shield', 1000, 80], ['hull', 1000, 95]], 1016), [['shield', true], ['hull', false]]);
  assert.deepEqual(waves([['hull', 1000, 95], ['shield', 1001, 80]], 1016), [['hull', false], ['shield', true]]);
});

test('a later hit takes the wave over, also a lighter one', () => {
  assert.deepEqual(waves([['shield', 1000, 80], ['hull', 1300, 95]], 1316), [['shield', false], ['hull', true]]);
  assert.deepEqual(waves([['hull', 1300, 95], ['shield', 1000, 80]], 1316), [['hull', true], ['shield', false]]);
});

test('a meter out of view leaves the wave to one that shows', () => {
  assert.deepEqual(waves([['shield', 1000, 80, false], ['hull', 1000, 95]], 1016), [['hull', true]]);
});
