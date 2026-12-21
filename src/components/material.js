import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { Spring, clamp01 } from '../core/spring.js';
import { MATERIAL } from '../primitives/material.js';

const selector = '[emissive], [heat], [ink]';
function colour(raw, fallback) {
  if (!/^#[a-f0-9]{6}$/i.test(raw)) return fallback;
  return [1, 3, 5].map(i => parseInt(raw.slice(i, i + 2), 16) / 255);
}

class Materials {
  constructor(stage) {
    this.stage = stage;
    this.spots = [];
    this.x = new Spring(0);
    this.y = new Spring(0);
    this.card = null;
    const point = e => {
      if (stage.reduced || !stage.gpu || !e.isPrimary) return;
      const el = e.target.closest?.('[hologram]');
      if (!el || !stage.source.contains(el)) return this.leave();
      const [x, y, w, h] = stage.rectOf(el);
      if (!w || !h) return;
      const [px, py] = stage.pointOf(e);
      this.card = el;
      this.x.set(2 * clamp01((px - x) / w) - 1);
      this.y.set(2 * clamp01((py - y) / h) - 1);
      stage.wake();
    };
    stage.listen('pointermove', point);
    stage.listen('pointerleave', () => this.leave());
    stage.listen('pointerdown', e => {
      point(e);
      if (!stage.gpu || stage.reduced || e.button !== 0) return;
      const el = e.target.closest?.(selector);
      if (el && stage.source.contains(el)) this.add(el, stage.pointOf(e), e.pointerId);
    });
    stage.listen('click', e => {
      if (e.detail !== 0 || !stage.gpu || stage.reduced) return;
      const el = e.target.closest?.(selector);
      if (!el || !stage.source.contains(el)) return;
      const [x, y, w, h] = stage.rectOf(el);
      this.add(el, [x + w / 2, y + h / 2], null);
    });
    const lift = e => {
      for (const spot of this.spots) if (spot.id === e.pointerId) spot.id = null;
      if (e.pointerType === 'touch' || e.type === 'pointercancel') this.leave();
      if (this.spots.length) stage.wake();
    };
    stage.listenGlobal('pointerup', lift, { capture: true });
    stage.listenGlobal('pointercancel', lift, { capture: true });
    stage.listenGlobal('blur', () => {
      for (const spot of this.spots) spot.id = null;
      this.leave();
      if (this.spots.length) stage.wake();
    });
  }

  add(el, [x, y], id) {
    const [left, top] = this.stage.rectOf(el);
    const mode = el.hasAttribute('ink') ? 2 : el.hasAttribute('heat') ? 1 : 0;
    const rgb = mode === 2 ? colour(el.getAttribute('ink'), [.12, .23, .6]) :
      colour(el.getAttribute('emissive'), [.1, .95, .82]);
    if (this.spots.length === 6) this.spots.shift();
    this.spots.push({ el, x: x - left, y: y - top, mode, rgb, id, age: 0, power: .55 });
    this.stage.wake();
  }

  leave() {
    if (!this.card) return;
    this.x.set(0);
    this.y.set(0);
    this.stage.wake();
  }

  step(now, dt) {
    if (!this.stage.gpu || this.stage.reduced) {
      this.card = null;
      this.x.snap(0);
      this.y.snap(0);
      this.spots.length = 0;
      return false;
    }
    const moving = this.x.step(dt) | this.y.step(dt);
    if (!moving && !this.x.target && !this.y.target) this.card = null;
    let active = Boolean(moving);
    for (let i = this.spots.length - 1; i >= 0; i--) {
      const s = this.spots[i];
      s.age = Math.min(1, s.age + dt);
      s.power = clamp01(s.power + dt * (s.id !== null ? 1.7 : s.mode === 2 ? -.52 : -1.15));
      if (!s.power || !this.stage.source.contains(s.el)) this.spots.splice(i, 1);
      else if (s.id === null || s.power < 1 || s.age < 1) active = true;
    }
    return active;
  }

  emit(scene) {
    const stage = this.stage;
    for (const s of this.spots) {
      if (!stage.visible(s.el)) continue;
      const r = stage.rectOf(s.el);
      const x = r[0] + s.x, y = r[1] + s.y;
      const radius = s.mode === 0 ? 190 : 16 + Math.sqrt(s.age) * 115;
      const area = s.mode === 0 ? [x - radius, y - radius, radius * 2, radius * 2] : r;
      scene.push(MATERIAL, area, [x, y, radius, s.power], s.rgb, s.mode, s.age * 12);
    }
    if (!this.card || !stage.visible(this.card)) return;
    for (const el of this.card.querySelectorAll('[depth]')) {
      const depth = Math.max(-1, Math.min(1, Number(el.getAttribute('depth')) || 0));
      if (!depth || !stage.visible(el)) continue;
      const x = this.x.x * depth, y = this.y.x * depth;
      scene.push(MATERIAL, stage.rectOf(el), [0, 0, 1, Math.hypot(x, y)], [-6 * x, -6 * y], 3);
    }
  }
}

defineComponent('materials', Materials, 69);
