// Flights over the page: when each one leaves, and what ends it. No GPU: the canvas, its context
// and the device only take the calls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Sky } from '../src/engines/sky.js';

function page() {
  let next = null;
  const encoder = { beginRenderPass: () => ({ end() {} }), finish: () => ({}) };
  const device = { createCommandEncoder: () => encoder, queue: { submit() {} } };
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) };
  const lifted = []; // what is in the top layer, in its order
  const open = []; // dialogs and menus that are open
  const added = [];
  const shown = () => added.some((c) => c.dataset.loomSky === 'open');
  const document = {
    defaultView: { innerWidth: 400, innerHeight: 800, devicePixelRatio: 2, requestAnimationFrame: (f) => ((next = f), 1) },
    body: { append(el) { el.isConnected = true; added.push(el); } },
    createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, getContext: () => context,
      showPopover() { lifted.push(this); }, hidePopover() { lifted.splice(lifted.indexOf(this), 1); } }),
    querySelector: () => open[0] ?? null,
  };
  /** Runs the frame that was asked for, if one was. */
  const frame = (now) => {
    const f = next;
    next = null;
    f?.(now);
    return Boolean(f);
  };
  return { sky: new Sky(document), device, lifted, open, added, shown, frame };
}

function flight(device, options) {
  const seen = { drawn: [], ended: null, landed: false, cleared: false };
  return { seen, device, format: 'bgra8unorm', ends: [null, null], a: [0, 0, 40, 20], ms: 100, start: null, delay: 0,
    pass: { update: (to, progress) => seen.drawn.push(progress), drawAt() {}, clear: () => (seen.cleared = true) },
    to: () => [100, 100, 40, 20], land: () => (seen.landed = true), done: (completed) => (seen.ended = completed), ...options };
}

test('a flight that waits for its turn does not need its destination in sight yet', () => {
  const { sky, device, shown, frame } = page();
  let place = null;
  const f = flight(device, { delay: 60, to: () => place });
  sky.add(f);
  frame(1000);
  frame(1040);
  assert.equal(f.seen.ended, null, 'out of sight while it waits: it goes on waiting');
  assert.equal(shown(), false, 'and there is no canvas yet');
  place = [100, 500, 40, 20];
  frame(1080);
  assert.deepEqual(f.seen.drawn.map((p) => p.toFixed(1)), ['0.2']);
  frame(1130);
  assert.equal(f.seen.landed, true);
  frame(1160);
  assert.equal(f.seen.ended, true);
  assert.equal(shown(), false);
  assert.equal(frame(1176), false, 'and no more frames are asked for');
});

test('a destination out of sight when the flight leaves, or on the way, ends it', () => {
  const { sky, device, shown, frame } = page();
  const never = flight(device, { delay: 60, to: () => null });
  let place = [100, 100, 40, 20];
  const lost = flight(device, { to: () => place });
  sky.add(never);
  sky.add(lost);
  frame(1000);
  frame(1050);
  assert.equal(never.seen.ended, null);
  assert.equal(lost.seen.drawn.length, 1);
  place = null;
  frame(1070);
  assert.equal(never.seen.ended, false);
  assert.equal(lost.seen.ended, false);
  assert.equal(never.seen.cleared && lost.seen.cleared, true);
  assert.equal(shown(), false);
});

test('a flight cancelled while it waits ends at once', () => {
  const { sky, device, frame } = page();
  const f = flight(device, { delay: 500 });
  sky.add(f);
  frame(1000);
  sky.end(f, false);
  assert.equal(f.seen.ended, false);
  frame(1016);
  assert.equal(frame(1032), false);
});

test('a flight draws no more frames a second than its stage', () => {
  const { sky, device, frame } = page();
  const f = flight(device, { ms: 1000, fps: 60 });
  sky.add(f);
  // A display of 120 Hz, for half a second.
  for (let i = 0; i <= 60; i++) assert.equal(frame(1000 + i * (1000 / 120)), true);
  assert.ok(f.seen.drawn.length >= 29 && f.seen.drawn.length <= 31, `${f.seen.drawn.length} frames`);
  const free = page();
  const g = flight(free.device, { ms: 1000, fps: 0 });
  free.sky.add(g);
  for (let i = 0; i <= 60; i++) free.frame(1000 + i * (1000 / 120));
  assert.equal(g.seen.drawn.length, 60, 'and without a limit, every one');
});

test('a flight says when it lands, and goes on after that', () => {
  const { sky, device, frame } = page();
  const f = flight(device, { lands: 0.8 });
  sky.add(f);
  frame(1000);
  frame(1070);
  assert.equal(f.seen.landed, false);
  frame(1085);
  assert.equal(f.seen.landed, true);
  assert.equal(f.seen.ended, null);
  frame(1101);
  assert.equal(f.seen.ended, true);
});

test('one canvas for every flight: it is in the page before the first, and stays there, one clear pixel', () => {
  const { sky, device, lifted, added, shown, frame } = page();
  sky.prepare();
  sky.prepare();
  assert.equal(added.length, 1);
  assert.equal(shown(), false, 'it is not seen');
  for (const start of [1000, 2000]) {
    sky.add(flight(device));
    frame(start);
    frame(start + 50);
    assert.equal(shown(), true);
    assert.equal(lifted.length, 0, 'over the page its z-index is enough');
    assert.ok(added[0].width > 100);
    frame(start + 110);
    assert.equal(shown(), false);
    assert.equal(added[0].width, 1, 'its pixels are given back');
    assert.equal(added[0].style.width, '1px');
  }
  assert.equal(added.length, 1);
  // A page that replaced its body gets it again.
  added[0].isConnected = false;
  sky.add(flight(device));
  frame(3000);
  frame(3050);
  assert.equal(added.length, 2);
  assert.equal(added[0], added[1]);
});

test('with a dialog open the canvas goes above it, again for one that opened since, and out of the top layer at the end', () => {
  const { sky, device, lifted, open, frame } = page();
  open.push('dialog');
  lifted.push('dialog');
  sky.add(flight(device));
  frame(1000);
  frame(1050);
  assert.deepEqual(lifted, ['dialog', sky.canvas]);
  open.push('menu');
  lifted.push('menu');
  frame(1060);
  assert.deepEqual(lifted, ['dialog', sky.canvas, 'menu'], 'nothing in the frames of a flight that is on its way');
  sky.add(flight(device));
  frame(1070);
  frame(1080);
  assert.deepEqual(lifted, ['dialog', 'menu', sky.canvas]);
  frame(1180);
  assert.deepEqual(lifted, ['dialog', 'menu']);

  // A dialog in a shadow tree: the document does not know it, what leaves from it does.
  const other = page();
  const host = { parentNode: null, matches: () => false };
  const dialog = { parentNode: { host, parentNode: null }, matches: () => true };
  other.sky.add(flight(other.device, { ends: [{ parentNode: dialog, matches: () => false }, host] }));
  other.frame(1000);
  other.frame(1050);
  assert.deepEqual(other.lifted, [other.sky.canvas]);
});
