import { Spring, clamp01 } from '../core/spring.js';

// One field per stage. Anchor it to the layout, never to the displaced pointer.
export class Magnets {
  constructor(stage) {
    this.stage = stage;
    this.open = new Spring(0, { stiffness: 280, damping: 32, epsilon: .002 });
    this.current = this.pressed = this.hover = this.focus = null;
    // The polyfill may restore focus programmatically after a pointer press.
    // Track keyboard navigation separately from the browser's focus ring.
    let keyboard = true;
    stage.listenGlobal('keydown', e => {
      if (e.key === 'Tab' || e.key.startsWith('Arrow')) keyboard = true;
    }, { capture: true });
    const target = e => {
      const el = e.target.closest?.('[magnetic]');
      return el && stage.source.contains(el) && !el.matches(':disabled') ? el : null;
    };
    const hover = e => {
      if (e.pointerType === 'touch' || this.pressed !== null || e.buttons) return;
      this.hover = target(e);
      this.select(this.hover);
    };
    stage.listen('pointerover', hover);
    stage.listen('pointermove', hover);
    stage.listen('pointerleave', () => {
      this.hover = null;
      if (this.pressed === null) this.select(this.focus);
    });
    stage.listen('focusin', e => {
      this.focus = keyboard && e.target.matches(':focus-visible') ? target(e) : null;
      if (this.pressed === null) this.select(this.focus || this.hover);
    });
    stage.listen('focusout', () => {
      this.focus = null;
      if (this.pressed === null) this.select(this.hover);
    });
    stage.listen('pointerdown', e => {
      keyboard = false;
      this.focus = null;
      if (e.isPrimary && this.pressed === null) this.pressed = e.pointerId;
    }, { capture: true });
    stage.listenGlobal('pointerup', e => {
      if (this.pressed !== e.pointerId) return;
      this.pressed = null;
      this.hover = e.pointerType === 'touch' ? null : target(e);
      this.select(this.hover || this.focus);
      if (this.current) stage.wake();
    }, { capture: true });
    const cancel = () => {
      this.pressed = this.hover = this.focus = null;
      this.select(null);
      if (this.current) stage.wake();
    };
    stage.listenGlobal('pointercancel', e => {
      if (this.pressed === e.pointerId) cancel();
    }, { capture: true });
    stage.listenGlobal('blur', cancel);
    // A scroll cancels the tap. Wait for actual activation before moving pixels.
    stage.listen('click', e => {
      if (e.pointerType !== 'touch' || !stage.gpu || stage.reduced) return;
      const el = target(e);
      if (!el) return;
      this.current = el;
      this.open.snap(0).kick(38);
      stage.wake();
    });
  }

  select(el) {
    if (!this.stage.gpu || this.stage.reduced) return;
    if (el && el !== this.current) {
      this.current = el;
      this.open.snap(0);
    }
    const goal = el ? 1 : 0;
    if (this.open.target === goal) return;
    this.open.set(goal);
    this.stage.wake();
  }

  step(now, dt) {
    const el = this.current;
    if (!el) return false;
    if (this.stage.reduced || !this.stage.gpu || !this.stage.source.contains(el) ||
        !el.matches('[magnetic]:not(:disabled)') || !this.stage.visible(el)) {
      this.open.snap(0);
      this.current = null;
      return false;
    }
    if (this.pressed !== null) return false;
    const moving = this.open.step(dt);
    if (!moving && !this.open.target) this.current = null;
    return moving;
  }

  emit(scene) {
    const el = this.current;
    if (!el || this.stage.reduced || this.open.x <= 0) return;
    const rect = this.stage.rectOf(el);
    if (rect[2] <= 0 || rect[3] <= 0) return;
    const value = parseFloat(el.getAttribute('magnetic'));
    const strength = clamp01(this.open.x) * (Number.isFinite(value) ? Math.min(.8, Math.max(0, value)) : .42);
    this.stage.draw('magnetic', scene, { el, rect, strength });
  }
}
