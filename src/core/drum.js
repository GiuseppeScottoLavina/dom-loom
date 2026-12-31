// A number that turns over like a counter: each digit that changes is a wheel of its own.
import { ROLL } from '../primitives/roll.js';
import { Spring, clamp01 } from './spring.js';

// One turn takes about a third of a second, and goes a little past its face before it stops.
const TURN = { stiffness: 330, damping: 25, epsilon: 0.004 };
// The next wheel to the left follows after this (s).
const CARRY = 0.045;
// A wheel leaves as soon as it is asked to, and no farther than this until its new face is there.
const AHEAD = 0.3;
const SHUTTER = 1 / 110; // s: what a wheel turns in this time is blurred
const NEAR = 0.6; // px: the same place, for two columns of text

const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * The wheels of a field. The old picture is on face 0 of each, the live one on face `to` (1 or -1),
 * which is there once the page has drawn it. A step while they turn goes on from where they are.
 */
export class Drum {
  wheels = [];
  #inner = [0, 0]; // y, height: the field between its borders, px
  #pitch = 0;
  #live = true;
  #strip = 0;

  constructor(el) {
    this.el = el;
    this.text = el.value; // what the old picture shows
    this.version = null; // the page's picture when the value changed, until a newer one is there
  }

  /** Where the field is in the picture (y, height), and whether the faces of now will still be seen. */
  get field() {
    return this.#inner;
  }
  get turning() {
    return this.wheels.length > 0;
  }

  /** The value has changed since the old picture was taken, and the page's does not show it yet: it is still the old one. */
  waits(version) {
    return this.version !== null && version <= this.version;
  }

  /**
   * The old picture is the live one now. `strip`: how far under it is what it was before, in the
   * place of the field (px; 0: not kept).
   */
  taken(strip) {
    this.#strip = strip;
    this.version = null;
    this.text = this.el.value;
    for (const wheel of this.wheels) {
      wheel.back = -wheel.to;
      wheel.at.x -= wheel.to;
      // Steps that come faster than it turns (a key held down): it skips a face, and goes on.
      if (Math.abs(wheel.at.x) > 1) wheel.at.x -= Math.trunc(wheel.at.x);
      wheel.to = 0;
      wheel.at.set(0);
    }
  }

  /** The value has changed: turns the wheels that differ, up (1) or down (-1). `rect`: the field. */
  turn(rect, direction, version) {
    this.version = version;
    this.#live = false;
    this.place(rect);
    const inner = [rect[0] + 1, rect[2] - 2];
    const columns = columnsOf(this.el, rect, this.text, this.el.value) ?? [inner];
    const going = this.wheels;
    this.wheels = columns.map(([x, w], i) => {
      const same = going.find((g) => Math.abs(g.x - x) < NEAR && Math.abs(g.w - w) < NEAR)
        ?? going.find((g) => g.x < x + w && x < g.x + g.w);
      return { x, w, at: same?.at ?? new Spring(0, TURN), round: same?.round ?? 0, to: direction, back: same?.back ?? 0, wait: same ? 0 : CARRY * (columns.length - 1 - i) };
    });
    // Those that had not stopped yet and do not change now end their turn.
    for (const g of going) if (!this.wheels.some((o) => g.x < o.x + o.w - NEAR && o.x < g.x + g.w - NEAR)) this.wheels.push(g);
  }

  /** Nothing to turn to (the end of the range): the last wheel gives a little and comes back. */
  bump(rect, direction) {
    this.place(rect);
    const [x, w] = digitsOf(this.el, rect, this.text)?.at(-1) ?? [rect[0] + 1, rect[2] - 2];
    let wheel = this.wheels.find((g) => g.x < x + w - NEAR && x < g.x + g.w - NEAR);
    if (!wheel) this.wheels.push(wheel = { x, w, at: new Spring(0, TURN), round: 0, to: 0, back: 0, wait: 0 });
    wheel.at.kick(direction * 5);
  }

  /** The new face is there. */
  arrived() {
    this.version = null;
    this.#live = true;
  }

  place(rect) {
    const css = getComputedStyle(this.el);
    const px = (name) => parseFloat(css[name]) || 0;
    const top = px('borderTopWidth') + 0.5;
    this.#inner = [rect[1] + top, Math.max(rect[3] - top - px('borderBottomWidth') - 0.5, 1)];
    // Flat, a face shows nothing of the next one: that is past the edge of the field.
    this.#pitch = this.#inner[1] / 2 + 0.62 * (px('fontSize') || 16);
  }

  /** False once every wheel has stopped. */
  step(dt) {
    let moving = !this.#live;
    for (const wheel of this.wheels) {
      const { at, to } = wheel;
      wheel.wait -= dt;
      if (wheel.wait > 0) {
        moving = true;
        continue;
      }
      at.set(this.#live ? to : to * AHEAD);
      const turning = at.step(dt);
      // Flat when it shows a face and stands still.
      const off = Math.abs(at.x - Math.round(at.x));
      const aim = Math.max(smooth(0, 0.3, off), smooth(0, 5, Math.abs(at.v)));
      wheel.round += (aim - wheel.round) * (1 - Math.exp(-dt / (aim > wheel.round ? 0.028 : 0.05)));
      wheel.done = this.#live && !turning && wheel.round < 0.02;
      if (!wheel.done) moving = true;
    }
    if (this.#live) this.wheels = this.wheels.filter((wheel) => !wheel.done);
    return moving;
  }

  push(scene) {
    if (!this.wheels.length) return;
    const [y, h] = this.#inner;
    const left = Math.min(...this.wheels.map((wheel) => wheel.x));
    const right = Math.max(...this.wheels.map((wheel) => wheel.x + wheel.w));
    const middle = (left + right) / 2;
    for (const { x, w, at, round, to, back } of this.wheels) {
      scene.push(ROLL, [x, y, w, h], [at.x * this.#pitch, this.#live ? to * this.#pitch : 0, round, at.v * this.#pitch * SHUTTER], [middle, this.#pitch, this.#strip ? back * this.#pitch : 0, this.#strip]);
    }
  }
}

const TEXT = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontKerning', 'fontVariantNumeric', 'fontFeatureSettings',
  'fontVariationSettings', 'fontOpticalSizing', 'letterSpacing', 'wordSpacing', 'textTransform', 'textRendering'];

/** Where each character of `text` is in a field, [x, width, character]; null where that cannot be told. */
function digitsOf(el, rect, text) {
  const css = getComputedStyle(el);
  const px = (name) => parseFloat(css[name]) || 0;
  const left = px('borderLeftWidth') + px('paddingLeft');
  const room = rect[2] - left - px('borderRightWidth') - px('paddingRight');
  const align = { start: css.direction === 'rtl' ? 'right' : 'left', end: css.direction === 'rtl' ? 'left' : 'right' }[css.textAlign] ?? css.textAlign;
  // The browser's own spin buttons take room on the right, how much is not said.
  if (align !== 'left' && css.appearance !== 'textfield' && css.appearance !== 'none') return null;
  // A text field does not say where its letters are: the same text, for a moment, in the page.
  const doc = el.ownerDocument;
  const probe = doc.createElement('span');
  probe.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; visibility: hidden; white-space: pre; pointer-events: none;';
  for (const name of TEXT) if (css[name]) probe.style[name] = css[name];
  probe.textContent = text;
  doc.documentElement.append(probe);
  const range = doc.createRange();
  const from = probe.getBoundingClientRect();
  const digits = text ? [...text].map((char, i) => {
    range.setStart(probe.firstChild, i);
    range.setEnd(probe.firstChild, i + 1);
    const r = range.getBoundingClientRect();
    return [r.left - from.left, r.width, char];
  }) : [];
  probe.remove();
  // Longer than the field: it is scrolled.
  if (from.width > room + 0.5) return null;
  const at = rect[0] + left + (room - from.width) * ({ right: 1, center: 0.5 }[align] ?? 0);
  return digits.map(([x, w, char]) => [at + x, w, char]);
}

/**
 * The columns that turn when a field's text changes, [x, width]: one for each character that differs
 * where the others stay in their place, else one for all that is not the same; null: the whole field.
 */
export function columnsOf(el, rect, before, after) {
  const was = digitsOf(el, rect, before);
  const now = digitsOf(el, rect, after);
  if (!was || !now) return null;
  return changed(was, now);
}

/** @internal The same, from where the characters were and are. */
export function changed(was, now) {
  const near = (a, b) => Math.abs(a[0] - b[0]) < NEAR && Math.abs(a[1] - b[1]) < NEAR;
  const overlap = (a, b) => a[0] < b[0] + b[1] - NEAR && b[0] < a[0] + a[1] - NEAR;
  const columns = [];
  let apart = true;
  for (const a of was) {
    const b = now.find((o) => overlap(a, o));
    if (b && !near(a, b)) apart = false;
    else if (!b || b[2] !== a[2]) columns.push(a);
  }
  for (const b of now) if (!was.some((o) => overlap(b, o))) columns.push(b);
  if (apart) return columns.sort((a, b) => a[0] - b[0]).map(([x, w]) => [x, w]);
  // Digits of different widths, or a centred number that gets longer: what stands still stays out.
  const same = (a, b) => a && b && a[2] === b[2] && near(a, b);
  let head = 0;
  while (same(was[head], now[head])) head++;
  let tail = 0;
  while (tail < Math.min(was.length, now.length) - head && same(was.at(-1 - tail), now.at(-1 - tail))) tail++;
  const rest = [...was.slice(head, was.length - tail), ...now.slice(head, now.length - tail)];
  const x = Math.min(...rest.map((r) => r[0]));
  return [[x, Math.max(...rest.map((r) => r[0] + r[1])) - x]];
}
