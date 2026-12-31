// The wheels of a number that turns over: which columns turn, and how they go on when a step comes
// while they are in motion (core/drum.js).
import assert from 'node:assert/strict';
import test from 'node:test';

// A field 120 x 42 whose digits are 10 px wide, centred; the probe of the text is a span on the page.
const css = { fontSize: '18px', textAlign: 'center', direction: 'ltr', appearance: 'textfield', borderTopWidth: '0px', borderBottomWidth: '1px', borderLeftWidth: '0px', borderRightWidth: '0px', paddingLeft: '10px', paddingRight: '10px' };
globalThis.getComputedStyle = () => css;
const doc = {
  createElement: () => ({ style: {}, remove() {}, set textContent(text) { this.firstChild = text; }, getBoundingClientRect() { return { left: 0, width: this.firstChild.length * 10 }; } }),
  createRange: () => ({ setStart(_, i) { this.i = i; }, setEnd() {}, getBoundingClientRect() { return { left: this.i * 10, width: 10 }; } }),
  documentElement: { append() {} },
};
const { Drum, changed, columnsOf } = await import('../src/core/drum.js');
const { Scene, ITEM_FLOATS } = await import('../src/core/scene.js');
const RECT = [0, 0, 120, 42];
const field = (value) => ({ value, ownerDocument: doc });
const at = (text, x = 0, w = 10) => [...text].map((char, i) => [x + i * w, w, char]);

/** What a frame draws: { x, turned, next, round, back } of each wheel. */
function drawn(drum) {
  const scene = new Scene();
  drum.push(scene);
  return Array.from({ length: scene.count }, (_, i) => {
    const d = scene.data.subarray(i * ITEM_FLOATS, (i + 1) * ITEM_FLOATS);
    const pitch = d[13];
    return { x: d[4], turned: d[8] / pitch, next: Math.round(d[9] / pitch), round: d[10], back: Math.round(d[14] / pitch) };
  });
}
const run = (drum, ms) => { for (let t = 0; t < ms; t += 16) drum.step(0.016); };

/** A step as the stage makes it: the old picture is kept, the value changes, the new picture comes. */
function step(drum, value, direction, version, wait = 32) {
  if (!drum.waits(version)) drum.taken(80);
  drum.el.value = value;
  drum.turn(RECT, direction, version);
  run(drum, wait);
  drum.arrived();
}

test('only the digits that change turn', () => {
  assert.deepEqual(changed(at('19'), at('18')), [[10, 10]]);
  assert.deepEqual(changed(at('1299'), at('1300')), [[10, 10], [20, 10], [30, 10]]);
  assert.deepEqual(changed(at('99'), at('100')), [[0, 10], [10, 10], [20, 10]], 'a new one turns in');
  assert.deepEqual(changed(at('12.5'), at('12')), [[20, 10], [30, 10]], 'those that go turn away');
  assert.deepEqual(changed(at(''), at('1')), [[0, 10]]);
});

test('digits that move turn together, without those that stand still', () => {
  assert.deepEqual(changed(at('99', 50), at('100', 45)), [[45, 30]], 'a centred number that gets longer');
  const narrow = [[0, 10, '2'], [10, 6, '1'], [16, 10, '9']];
  const wide = [[0, 10, '2'], [10, 10, '2'], [20, 10, '0']];
  assert.deepEqual(changed(narrow, wide), [[10, 20]], 'the 2 in front stays');
});

test('the columns of a centred field; none where the text is longer than the field or its place is not known', () => {
  assert.deepEqual(columnsOf(field('19'), RECT, '19', '18'), [[60, 10]]);
  assert.equal(columnsOf(field('1'), RECT, '1234567890123', '1234567890124'), null);
  css.appearance = 'auto';
  assert.equal(columnsOf(field('19'), RECT, '19', '18'), null, 'the browser\'s spin buttons take room');
  css.appearance = 'textfield';
});

test('a wheel turns once and stops flat on its new face, the one on its left a little after it', () => {
  const drum = new Drum(field('19'));
  step(drum, '20', 1, 1);
  let [tens, units] = drawn(drum);
  assert.deepEqual([tens.x, units.x, tens.next, units.next], [50, 60, 1, 1]);
  assert.ok(units.turned > 0 && units.round > 0 && tens.turned === 0 && tens.round === 0, 'the units go first');
  run(drum, 100);
  [tens, units] = drawn(drum);
  assert.ok(tens.turned > 0 && tens.turned < units.turned && units.round > 0.5, JSON.stringify([tens, units]));
  run(drum, 900);
  assert.equal(drum.step(0.016), false);
  assert.deepEqual(drawn(drum), [], 'at rest the page is drawn, not the wheels');
});

test('a step while they turn goes on from there, with the face that leaves', () => {
  const drum = new Drum(field('19'));
  step(drum, '20', 1, 1);
  run(drum, 90);
  const before = drawn(drum);
  drum.taken(80);
  const after = drawn(drum);
  before.forEach((wheel, i) => {
    assert.ok(Math.abs(after[i].turned - (wheel.turned - 1)) < 1e-6, 'the new face is the old one now, where it was');
    assert.deepEqual([after[i].round, after[i].back], [wheel.round, -1], 'as round as it was, and the face before it is still there');
  });
  drum.el.value = '21';
  drum.turn(RECT, 1, 2);
  drum.arrived();
  assert.deepEqual(drawn(drum).map((wheel) => [wheel.x, wheel.next]).sort(), [[50, 0], [60, 1]], 'the tens end their turn, the units go on');
  run(drum, 1000);
  assert.deepEqual(drawn(drum), []);
});

test('steps faster than it turns (a key held down) never leave it more than one face behind', () => {
  const drum = new Drum(field('100'));
  for (let i = 1; i <= 30; i++) {
    step(drum, String(100 + i), 1, i, 16);
    for (const wheel of drawn(drum)) assert.ok(Math.abs(wheel.turned) <= 1.2, `step ${i}: ${wheel.turned}`);
  }
  run(drum, 1000);
  assert.deepEqual(drawn(drum), []);
});

test('a step whose picture has not come keeps the face it turns from', () => {
  const drum = new Drum(field('5'));
  drum.taken(0);
  drum.el.value = '6';
  drum.turn(RECT, 1, 7);
  run(drum, 32);
  const [{ turned }] = drawn(drum);
  assert.ok(drum.waits(7) && !drum.waits(8), 'until there is a newer picture the old one stays');
  assert.equal(drum.text, '5');
  drum.el.value = '7';
  drum.turn(RECT, 1, 7);
  assert.ok(drawn(drum)[0].turned === turned && drawn(drum)[0].next === 0);
  run(drum, 600);
  assert.ok(drawn(drum)[0].turned < 0.4, 'it waits for its new face before it turns to it');
});

test('at the end of the range the last wheel gives a little and comes back', () => {
  const drum = new Drum(field('24'));
  drum.taken(0);
  drum.bump(RECT, 1);
  let far = 0;
  for (let t = 0; t < 900; t += 16) {
    drum.step(0.016);
    for (const wheel of drawn(drum)) {
      assert.equal(wheel.x, 60);
      far = Math.max(far, wheel.turned);
    }
  }
  assert.ok(far > 0.05 && far < 0.25, String(far));
  assert.deepEqual(drawn(drum), []);
});
