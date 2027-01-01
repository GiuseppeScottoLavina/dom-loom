import { rgbOf } from '../core/color.js';
import { cornersOf } from '../engines/place.js';
import { GLINT } from '../primitives/glint.js';

const WAYS = { right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] };
const SHUT = 0.3; // the last part of a pass that stops inside its element: the light goes out there

/** It leaves quickly and slows down as it arrives. */
const ease = (t) => 1 - (1 - t) ** 2.2;

/**
 * Passes of light over elements, asked for from code (dom-loom/glint). One element has one pass at a
 * time: what is asked for meanwhile is one more after it, with the last options given.
 */
export class Glints {
  constructor(stage) {
    this.stage = stage;
    this.passes = new Map(); // element -> { now: pass, next: pass or null }
    stage.listenOn(document, 'visibilitychange', () => {
      if (document.hidden) this.clear();
    });
  }

  play(el, { color, direction, duration, delay, cover } = {}) {
    const { stage } = this;
    if (!stage.gpu || stage.reduced || document.hidden || !stage.source.contains(el) || !stage.visible(el)) return Promise.resolve(false);
    const number = (value, or, min, max) => (Number.isFinite(value) ? Math.min(Math.max(value, min), max) : or);
    const pass = {
      rgb: rgbOf(color, el),
      way: WAYS[direction] ?? WAYS.right,
      ms: number(duration, 560, 120, 3000),
      delay: number(delay, 0, 0, 10000),
      cover: number(cover, 1, 0, 1),
      corners: cornersOf(el),
      start: null,
    };
    const state = this.passes.get(el);
    if (state) {
      // The one that waits is the same wait for whoever asked for it.
      state.next = Object.assign(pass, { delay: 0, ...(state.next && { done: state.next.done, resolve: state.next.resolve }) });
    }
    if (!pass.done) pass.done = new Promise((resolve) => (pass.resolve = resolve));
    if (!state) this.passes.set(el, { now: pass, next: null });
    stage.wake();
    return pass.done;
  }

  end(el, state, completed) {
    state.now.resolve(completed);
    if (completed && state.next) Object.assign(state, { now: state.next, next: null });
    else {
      state.next?.resolve(false);
      this.passes.delete(el);
    }
  }

  clear() {
    for (const [el, state] of [...this.passes]) this.end(el, state, false);
  }

  step(now) {
    if (this.passes.size && (!this.stage.gpu || this.stage.reduced)) this.clear();
    for (const [el, state] of [...this.passes]) {
      if (!el.isConnected || !this.stage.visible(el)) {
        this.end(el, state, false);
        continue;
      }
      state.now.start ??= now + state.now.delay;
      if (now - state.now.start >= state.now.ms) {
        const over = state.now.start + state.now.ms;
        this.end(el, state, true);
        // The one after goes on from the end of this one.
        if (this.passes.has(el)) state.now.start = Math.max(over, now - 50);
      }
    }
    this.now = now;
    return this.passes.size > 0;
  }

  emit(scene) {
    for (const [el, { now: pass }] of this.passes) {
      const t = (this.now - pass.start) / pass.ms;
      if (!(t > 0 && t < 1)) continue;
      const rect = this.stage.rectOf(el);
      const [x, y] = pass.way;
      const long = Math.abs(x) * rect[2] + Math.abs(y) * rect[3];
      const wide = Math.abs(y) * rect[2] + Math.abs(x) * rect[3];
      if (long < 1 || wide < 1) continue;
      const tail = Math.min(Math.max(long * 0.16, 10), 70);
      const lean = 0.14 * wide;
      const whole = pass.cover >= 1;
      // A whole pass leaves on the other side with all its light; one that stops goes out where it is.
      const front = -lean + (whole ? long + 2 * lean + tail * 3.2 : long * pass.cover + lean) * (whole ? t ** 1.15 : ease(t));
      const gain = whole ? 1 : 1 - Math.max((t - 1 + SHUT) / SHUT, 0) ** 1.5;
      scene.push(GLINT, rect, [front, tail, gain, pass.corners[0] + pass.corners[1] * Math.min(rect[2], rect[3])], pass.rgb, x, y);
    }
  }

  dispose() {
    this.clear();
  }
}
