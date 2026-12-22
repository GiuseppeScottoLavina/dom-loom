import { Spring, clamp01 } from '../core/spring.js';

const TILT_MAX = 0.16; // radians, about nine degrees
// Critically damped: the card settles without swinging past flat, so its glare fades once.
const SPRING = { stiffness: 170, damping: 27, epsilon: 0.0005 };

/**
 * An element with the `tilt` attribute (a card) turns toward the pointer in
 * perspective, with a glare where the pointer is. Its content stays live: a click
 * lands on what is drawn under the pointer. In a scroller the card shows only where
 * the scroller shows it, and when the scroller moves under a still pointer, the card
 * under the pointer is the one that turns.
 */
export class Tilts {
  constructor(stage) {
    this.stage = stage;
    this.states = new Map();
    this.current = null;
    this.client = null; // the last mouse point, in the viewport
    this.pointer = null; // the same, in the canvas's CSS pixels
    stage.listen('pointermove', (e) => {
      if (e.pointerType === 'touch' || stage.reduced) return;
      this.client = { clientX: e.clientX, clientY: e.clientY };
      this.pointer = stage.pointOf(e);
      const card = e.target.closest?.('[tilt]');
      // Through a portal the card is shown elsewhere: it turns only toward a pointer over it.
      this.hover(card && stage.source.contains(card) && stage.shows(card, this.pointer) ? card : null);
    });
    stage.listen('pointerleave', () => {
      this.client = this.pointer = null;
      this.leave();
    });
    // A scroller moving under a still pointer sends no pointermove.
    stage.listen('scroll', (e) => {
      if (!this.client || !e.target.contains?.(this.current ?? e.target.querySelector?.('[tilt]'))) return;
      this.pointer = stage.pointOf(this.client);
      this.hover(this.cardAt(this.pointer));
    }, { capture: true });
  }
  /** The card shown under a point, if any: in its box and in what its scrollers show. */
  cardAt([x, y]) {
    for (const card of this.stage.source.querySelectorAll('[tilt]')) {
      if (!this.stage.visible(card)) continue;
      const [cx, cy, cw, ch] = this.stage.rectOf(card);
      const [left, top, right, bottom] = this.shown(card, [cx, cy, cw, ch]);
      if (x >= cx && x < cx + cw && y >= cy && y < cy + ch && x >= left && x < right && y >= top && y < bottom) return card;
    }
    return null;
  }
  /** What the scrollers around a card show of it: left, top, right, bottom. */
  shown(card, [x, y, w, h]) {
    let left = x, top = y, right = x + w, bottom = y + h;
    for (let el = card.parentElement; el && el !== this.stage.source && this.stage.source.contains(el); el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const [ex, ey, ew, eh] = this.stage.rectOf(el);
      if (style.overflowX !== 'visible') { left = Math.max(left, ex); right = Math.min(right, ex + ew); }
      if (style.overflowY !== 'visible') { top = Math.max(top, ey); bottom = Math.min(bottom, ey + eh); }
    }
    return [left, top, right, bottom];
  }
  hover(card) {
    if (card !== this.current) this.leave();
    if (!card) return;
    this.current = card;
    const s = this.state(card);
    const [x, y, w, h] = this.stage.rectOf(card);
    const [px, py] = this.pointer;
    const nx = clamp01((px - x) / w) * 2 - 1;
    const ny = clamp01((py - y) / h) * 2 - 1;
    s.rx.set(-ny * TILT_MAX);
    s.ry.set(nx * TILT_MAX);
    s.lift.set(1.025);
    s.glow.set(1);
    // The glare stays where the pointer is on the card, as the card moves.
    s.glare = [px - x, py - y];
    this.stage.wake();
  }
  state(card) {
    let s = this.states.get(card);
    if (!s) {
      s = { rx: new Spring(0, SPRING), ry: new Spring(0, SPRING), lift: new Spring(1, SPRING), glow: new Spring(0, SPRING), glare: [0, 0] };
      this.states.set(card, s);
    }
    return s;
  }
  leave() {
    const s = this.current && this.states.get(this.current);
    this.current = null;
    if (!s) return;
    s.rx.set(0);
    s.ry.set(0);
    s.lift.set(1);
    s.glow.set(0);
    this.stage.wake();
  }
  step(now, dt) {
    let active = false;
    for (const [card, s] of this.states) {
      const moving = s.rx.step(dt) | s.ry.step(dt) | s.lift.step(dt) | s.glow.step(dt);
      if (moving) active = true;
      else if (card !== this.current && s.glow.x === 0) this.states.delete(card);
    }
    return active;
  }
  emit(scene) {
    for (const [card, s] of this.states) {
      if (!this.stage.visible(card)) continue;
      // At rest the springs hold their targets exactly; flat with no glare is the page itself.
      if (s.rx.x === 0 && s.ry.x === 0 && s.lift.x === 1 && s.glow.x === 0) continue;
      const rect = this.stage.rectOf(card);
      const [left, , right] = this.shown(card, rect);
      const cut = left > rect[0] + 0.5 || right < rect[0] + rect[2] - 0.5;
      this.stage.draw('tilt', scene, {
        el: card, rect, rotX: s.rx.x, rotY: s.ry.x, lift: s.lift.x,
        glow: Math.max(0, Math.min(1, s.glow.x)),
        glare: [rect[0] + s.glare[0], rect[1] + s.glare[1]],
        clip: cut ? [left, right] : [0, 0],
      });
    }
  }
}
