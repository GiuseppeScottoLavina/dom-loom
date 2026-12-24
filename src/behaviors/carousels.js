import { Spring } from '../core/spring.js';

// A strip does not snap while the mouse drags it ('dragged', with a closed hand) or while it
// glides to a slide after that ('gliding'): base.css. These are states of the stage, not
// attributes or styles of the strip: over the polyfill, a change of the strip throws away the
// pictures it scrolls with, and in Safari every drag began and ended with a stutter while
// they were made again. Without :state(), attributes of the strip.
const MODES = ['dragged', 'gliding'];
const STATES = Boolean(globalThis.CSS?.supports?.('selector(:state(loom-strip-dragged))'));
const internals = new WeakMap();
function setMode(stage, el, mode) {
  if (STATES && !internals.has(stage)) internals.set(stage, stage.attachInternals());
  for (const name of MODES) {
    if (!STATES) el.toggleAttribute(`data-${name}`, name === mode);
    else if (name === mode) internals.get(stage).states.add(`loom-strip-${name}`);
    else internals.get(stage).states.delete(`loom-strip-${name}`);
  }
}

/** `left`, kept between the two ends of the strip `el`. */
function within(el, left) {
  const room = el.scrollWidth - el.clientWidth;
  return getComputedStyle(el).direction === 'rtl' ? Math.max(-room, Math.min(0, left)) : Math.max(0, Math.min(room, left));
}

/**
 * A scroll container with the `carousel` attribute: the mouse can drag it, buttons
 * with aria-controls pointing at it and data-step="1" / "-1" move it a slide, and
 * while it moves it curves like film, the more the faster.
 */
export class Carousels {
  constructor(stage) {
    this.stage = stage;
    this.states = new Map();
    this.drag = null;
    this.glide = null; // { el, timer }: a strip on its way to a slide after a drag
    const root = stage.source;
    const state = (el) => {
      let s = this.states.get(el);
      if (!s) {
        // Critically damped: when the strip stops, the curve eases out without bending back.
        s = { speed: new Spring(0, { stiffness: 120, damping: 23, epsilon: 0.002 }), last: el.scrollLeft, at: performance.now() };
        this.states.set(el, s);
      }
      return s;
    };
    stage.listen('scroll', (e) => {
      const el = e.target;
      if (!el.matches?.('[carousel]') || !root.contains(el)) return;
      if (this.glide?.el === el) this.#glide(el);
      const s = state(el);
      const now = performance.now();
      const dt = Math.max(now - s.at, 8);
      const v = (el.scrollLeft - s.last) / dt;
      s.last = el.scrollLeft;
      s.at = now;
      s.speed.set(Math.max(-4, Math.min(4, v)));
      clearTimeout(s.rest);
      s.rest = setTimeout(() => this.#rest(el, s), 200);
      stage.wake();
    }, { capture: true });
    // A finger may hold the strip past an end.
    for (const type of ['touchstart', 'touchend', 'touchcancel']) {
      stage.listen(type, (e) => { this.touched = e.touches.length > 0; }, { capture: true, passive: true });
    }
    stage.listen('pointerdown', (e) => {
      const el = e.target.closest?.('[carousel]');
      if (!el || e.pointerType !== 'mouse' || e.button !== 0 || !root.contains(el)) return;
      this.drag = { el, pointerId: e.pointerId, x: e.clientX, scroll: el.scrollLeft, moved: false };
    });
    stage.listenGlobal('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.pointerId !== e.pointerId || !root.contains(d.el)) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < 5) return;
      if (!d.moved) {
        d.moved = true;
        // Nor is it a press on the button it started from.
        stage.behavior('presses')?.cancel(performance.now(), e.pointerId);
        // Snapping would fight the hand; it comes back on release.
        this.#land();
        setMode(stage, d.el, 'dragged');
      }
      d.el.scrollLeft = d.scroll - dx;
    });
    const release = (event) => {
      const d = this.drag;
      if (!d || (event.type !== 'blur' && d.pointerId !== event.pointerId)) return;
      this.drag = null;
      if (!d?.moved) return;
      const left = d.el.scrollLeft;
      setMode(stage, d.el, null);
      // Re-enabling snapping jumps to a slide: go there gliding instead, and snap again once
      // there (Safari would snap at the first step).
      const target = d.el.scrollLeft;
      if (!stage.reduced && Math.abs(target - left) >= 1) {
        setMode(stage, d.el, 'gliding');
        d.el.scrollLeft = left;
        d.el.scrollTo({ left: target, behavior: 'smooth' });
        this.#glide(d.el);
      }
      // A drag is not a click on the slide under the pointer.
      const swallow = (e) => e.stopPropagation();
      stage.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => stage.removeEventListener('click', swallow, { capture: true }));
    };
    stage.listenGlobal('pointerup', release);
    stage.listenGlobal('pointercancel', release);
    stage.listenGlobal('blur', release);
    stage.listen('click', (e) => {
      const button = e.target.closest?.('button[data-step][aria-controls]');
      if (!button || !root.contains(button)) return;
      const el = root.querySelector(`#${CSS.escape(button.getAttribute('aria-controls'))}`);
      if (!el?.matches('[carousel]')) return;
      const slide = el.firstElementChild;
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const by = (slide ? slide.getBoundingClientRect().width + gap : el.clientWidth) * (Number(button.dataset.step) || 1);
      // Quick clicks count from the slide it is going to. Never past an end: Safari on an iPad
      // lets a smooth scroll go there, and leaves the strip there.
      const s = state(el);
      const to = within(el, (s.to ?? el.scrollLeft) + by);
      if (Math.abs(to - (s.to ?? el.scrollLeft)) < 1) return;
      s.to = to;
      clearTimeout(s.rest);
      s.rest = setTimeout(() => this.#rest(el, s), 200);
      el.scrollTo({ left: to, behavior: stage.reduced ? 'auto' : 'smooth' });
      stage.play('swipe');
    });
  }
  /** `el` has stopped. Whatever moved it (a script's smooth scroll), it does not stay past an end. */
  #rest(el, s) {
    s.to = null;
    if (this.touched || this.drag || !el.isConnected) return;
    const to = within(el, el.scrollLeft);
    if (Math.abs(to - el.scrollLeft) > 1) el.scrollTo({ left: to, behavior: this.stage.reduced ? 'auto' : 'smooth' });
  }
  /** `el` glides until it has not scrolled for a moment. */
  #glide(el) {
    clearTimeout(this.glide?.timer);
    this.glide = { el, timer: setTimeout(() => this.#land(), 150) };
  }
  #land() {
    if (!this.glide) return;
    clearTimeout(this.glide.timer);
    setMode(this.stage, this.glide.el, null);
    this.glide = null;
  }
  dispose() {
    this.#land();
    for (const s of this.states.values()) clearTimeout(s.rest);
  }
  step(now, dt) {
    let active = false;
    const t = performance.now();
    for (const [el, s] of this.states) {
      if (!this.stage.source.contains(el) || !el.hasAttribute('carousel')) {
        this.states.delete(el);
        continue;
      }
      // No scroll for a moment: it has stopped.
      if (t - s.at > 70) s.speed.set(0);
      if (s.speed.step(dt) || Math.abs(s.speed.x) > 0.002) active = true;
    }
    return active;
  }
  emit(scene) {
    for (const [el, s] of this.states) {
      if (!this.stage.visible(el) || Math.abs(s.speed.x) < 0.002) continue;
      this.stage.draw('bend', scene, { el, rect: this.stage.rectOf(el), speed: s.speed.x });
    }
  }
}
