import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { Spring, clamp01 } from '../core/spring.js';
import { MATERIAL, HEAT_N, HEAT_ITEMS, HEAT_SIDE, HEAT_TOP, HEAT_BOTTOM } from '../primitives/material.js';

const selector = '[emissive], [heat], [ink]';
const pressed = '[heat], [ink]';
// A ping's light: how far from the element it falls to a quarter, in CSS pixels; how long it
// takes to flare and how fast it dies, in seconds.
const PING_REACH = 110;
const PING_RISE = .06;
const PING_FADE = .32;
function colour(raw, fallback) {
  if (!/^#[a-f0-9]{6}$/i.test(raw)) return fallback;
  return [1, 3, 5].map(i => parseInt(raw.slice(i, i + 2), 16) / 255);
}

/** How much of a meter or a progress bar is filled, from 0 to 1; all of any other element. */
function filledOf(el) {
  if (el.localName !== 'meter' && el.localName !== 'progress') return 1;
  const min = el.localName === 'meter' ? el.min : 0;
  return el.max > min ? Math.min(Math.max((el.value - min) / (el.max - min), 0), 1) : 1;
}

class Materials {
  constructor(stage) {
    this.stage = stage;
    this.spots = [];
    this.x = new Spring(0);
    this.y = new Spring(0);
    this.card = null;
    this.clock = 0;
    this.fields = new Map(); // element -> its heat field (see scorch)
    this.pings = []; // { el, rgb, level, rising }: one lamp per element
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
      const el = e.target.closest?.(pressed);
      if (el && stage.source.contains(el)) this.add(el, stage.pointOf(e), e.pointerId);
    });
    stage.listen('click', e => {
      if (!stage.gpu || stage.reduced) return;
      const lamp = e.target.closest?.('[emissive]');
      if (lamp && stage.source.contains(lamp) && !lamp.disabled) return this.ping(lamp);
      if (e.detail !== 0) return;
      const el = e.target.closest?.(pressed);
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
    const mode = el.hasAttribute('ink') ? 2 : 1;
    const rgb = mode === 2 ? colour(el.getAttribute('ink'), [.12, .23, .6]) : [1, .5, .2];
    if (this.spots.length === 6) this.spots.shift();
    this.spots.push({ el, x: x - left, y: y - top, mode, rgb, id, age: 0, power: .55 });
    this.stage.wake();
  }

  /** An [emissive] element sends out its light: a front that crosses the whole stage. */
  ping(el) {
    // Pressed again while it still shines, the lamp flares again from where it is: it never drops.
    let lamp = this.pings.find(g => g.el === el);
    if (!lamp) this.pings.push(lamp = { el, rgb: null, level: 0, rising: true });
    lamp.rgb = colour(el.getAttribute('emissive'), [.1, .95, .82]);
    lamp.rising = true;
    this.stage.wake();
  }

  /**
   * Heat put into an element (see scorch below): a flash where it lands, and a share spread
   * over the whole element, which warms as hits come close together.
   */
  scorch(el, at, amount, whole) {
    if (!this.stage.gpu || this.stage.reduced || !this.stage.source.contains(el)) return false;
    let field = this.fields.get(el);
    if (!field) this.fields.set(el, field = { T: new Float32Array(HEAT_N), next: new Float32Array(HEAT_N) });
    const c = Math.min(Math.max(at, 0), 1) * (HEAT_N - 1);
    const end = filledOf(el) * (HEAT_N - 1) + .5;
    for (let i = 0; i < HEAT_N; i++) {
      const flash = Math.exp(-(((i - c) / 1.8) ** 2));
      field.T[i] = Math.min(2, field.T[i] + amount * (flash + (i <= end ? whole : 0)));
    }
    this.stage.wake();
    return true;
  }

  /**
   * Heat spreads along the element and goes into the air, faster the hotter it is. On a meter
   * or a progress bar, past the end of what is filled there is nothing to hold it: it goes
   * twice as fast, and what is left slides back to the end.
   */
  stepHeat(dt) {
    let active = false;
    for (const [el, field] of this.fields) {
      if (!this.stage.source.contains(el)) {
        this.fields.delete(el);
        continue;
      }
      const filled = filledOf(el);
      const steps = Math.max(1, Math.ceil(Math.min(dt, .1) * 120));
      const h = Math.min(dt, .1) / steps;
      let hottest = 0;
      // Past the end, what is left slides back to the end, as the bar empties: the heat of
      // hits close together gathers on the edge.
      const end = filled * (HEAT_N - 1) + .5;
      const slide = Math.min(1, 24 * h);
      for (let n = 0; n < steps; n++) {
        const { T, next } = field;
        for (let i = 0; i < HEAT_N; i++) {
          const spread = T[Math.max(i - 1, 0)] + T[Math.min(i + 1, HEAT_N - 1)] - 2 * T[i];
          const held = i <= end;
          const cool = (.6 + .2 * T[i]) * T[i] * (held ? 1 : 2);
          const moved = (i + 1 < HEAT_N && i + 1 > end ? slide * T[i + 1] : 0) - (held ? 0 : slide * T[i]);
          next[i] = Math.min(2, Math.max(0, T[i] + h * (.5 * spread - cool) + moved));
        }
        field.T = next;
        field.next = T;
      }
      for (const t of field.T) hottest = Math.max(hottest, t);
      if (hottest < .004) this.fields.delete(el);
      else active = true;
    }
    return active;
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
      this.pings.length = 0;
      this.fields.clear();
      return false;
    }
    // The heat haze's clock, in seconds: it keeps the air moving while a spot is hot.
    this.clock = (now / 1000) % 600;
    const moving = this.x.step(dt) | this.y.step(dt);
    if (!moving && !this.x.target && !this.y.target) this.card = null;
    let active = this.stepHeat(dt) || Boolean(moving);
    // A lamp flares in PING_RISE, then dies down; it goes once its light is under 1 %.
    for (const g of this.pings) {
      if (g.rising) g.rising = (g.level = Math.min(1, g.level + dt / PING_RISE)) < 1;
      else g.level *= Math.exp(-dt / PING_FADE);
    }
    this.pings = this.pings.filter(g => (g.rising || g.level > .01) && this.stage.source.contains(g.el));
    if (this.pings.length) active = true;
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
    for (const g of this.pings) {
      if (!stage.visible(g.el)) continue;
      const [x, y, w, h] = stage.rectOf(g.el);
      // Eased, so the flare starts and ends soft. Past four times PING_REACH it is all but out.
      const power = g.level * g.level * (3 - 2 * g.level);
      const pad = PING_REACH * 4;
      scene.push(MATERIAL, [x - pad, y - pad, w + 2 * pad, h + 2 * pad], [x + w / 2, y + h / 2, PING_REACH, power], [...g.rgb, w / 2], 0, h / 2, power);
    }
    for (const s of this.spots) {
      if (!stage.visible(s.el)) continue;
      const r = stage.rectOf(s.el);
      const x = r[0] + s.x, y = r[1] + s.y;
      const radius = 16 + Math.sqrt(s.age) * 115;
      scene.push(MATERIAL, r, [x, y, radius, s.power], s.rgb, s.mode, s.mode === 1 ? this.clock : s.age * 12);
    }
    for (const [el, { T }] of this.fields) {
      if (!stage.visible(el)) continue;
      const [x, y, w, h] = stage.rectOf(el);
      const area = [x - HEAT_SIDE, y - HEAT_TOP, w + 2 * HEAT_SIDE, h + HEAT_TOP + HEAT_BOTTOM];
      for (let k = 0; k < HEAT_ITEMS; k++) {
        const from = k * 7;
        const part = T.subarray(from, from + 8);
        if (Math.max(...part) < .004) continue;
        scene.push(MATERIAL, area, [part[0], part[1], part[2], part[3]], [part[4], part[5], part[6], part[7]], 4, this.clock, from);
      }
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

/**
 * Heats an element of a stage, a bar above all. A hit flashes at a point along it (`at`, a
 * fraction of its width), and a share of its heat (`whole`, 0.45 by default) goes over the whole
 * element: hits close together add up, and the element warms through a dull red, orange and
 * yellow to white; between hits far apart it cools down. The air above it shimmers, and where
 * it is hot it throws sparks. `amount` 1 is a hard hit; heat adds up to 2. On a meter or a
 * progress bar the heat stays on the filled part: past its end it slides back to the end and
 * cools twice as fast. A visual effect only. Returns false when effects are unavailable (no
 * WebGPU, reduced motion, not in a stage).
 */
export function scorch(el, { at = 0.5, amount = 1, whole = 0.45 } = {}) {
  const stage = el.closest('loom-stage');
  return stage?.behavior?.('materials')?.scorch(el, at, amount, whole) ?? false;
}
