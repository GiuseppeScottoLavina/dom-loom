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
      stage.wake();
    }, { capture: true });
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
      el.scrollBy({ left: by, behavior: stage.reduced ? 'auto' : 'smooth' });
      stage.play('swipe');
    });
    // On a touch screen without native HTML-in-Canvas, a strip in view gets its pictures
    // ready before the first drag (see #warm).
    if (globalThis.matchMedia?.('(pointer: coarse)').matches && globalThis.IntersectionObserver) {
      this.waiting = new Set(); // strips in view, until the page is still
      this.view = new IntersectionObserver((entries) => {
        for (const { target, intersectionRatio } of entries) {
          if (intersectionRatio >= 0.99) this.waiting.add(target);
          else this.waiting.delete(target);
        }
        this.#settle();
      }, { threshold: 0.99 });
      stage.listenGlobal('scroll', () => this.#settle(), { capture: true, passive: true });
      this.sync(); // the stage may have read its content before this component arrived
    }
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
  /** Warms the strips in view once nothing has scrolled for a moment. */
  #settle() {
    clearTimeout(this.timer);
    this.timer = this.waiting.size ? setTimeout(() => this.#warm(), 200) : 0;
  }
  /**
   * The polyfill draws a scrolling strip from pictures of its parts. For a mouse it makes
   * them when the pointer comes over the strip. For a finger it makes them after a repaint
   * of the canvas, and only if the strip is in view then: one that the page scrolled into
   * view later had none, and its first drag stuttered while they were made. So the strip
   * tells it that a pointer came and went. The events do not bubble: only listeners in the
   * capture phase see them.
   */
  #warm() {
    this.timer = 0;
    const stage = this.stage;
    // Not drawing yet: emit() asks again.
    if (stage.dataset.renderer !== 'webgpu') return;
    const strips = [...this.waiting];
    this.waiting.clear();
    if (String(stage.dataset.mode).startsWith('native')) return;
    for (const el of strips) {
      if (!stage.source.contains(el)) continue;
      for (const type of ['pointerover', 'pointerout']) {
        el.dispatchEvent(new PointerEvent(type, { composed: true, pointerType: 'mouse' }));
      }
    }
  }
  sync() {
    if (!this.view) return;
    for (const el of this.stage.source.querySelectorAll('[carousel]')) this.view.observe(el);
  }
  dispose() {
    this.#land();
    clearTimeout(this.timer);
    this.view?.disconnect();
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
    if (this.waiting?.size && !this.timer) this.#settle();
    for (const [el, s] of this.states) {
      if (!this.stage.visible(el) || Math.abs(s.speed.x) < 0.002) continue;
      this.stage.draw('bend', scene, { el, rect: this.stage.rectOf(el), speed: s.speed.x });
    }
  }
}
