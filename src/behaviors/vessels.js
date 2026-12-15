import { Spring, clamp01 } from '../core/spring.js';

const SELECTOR = '[vessel]';
const FLOW = { stiffness: 46, damping: 8.5, epsilon: 0.02 }; // a level on its way: it overshoots a little
const SLOSH = 1.15; // 1/s: how fast the waves die down
const STILL = 0.012;

const rgb = (value) => {
  const m = value.match(/[\d.]+/g);
  // color(srgb r g b) is in 0..1 already; rgb() is in 0..255.
  const scale = value.startsWith('color(') ? 1 : 255;
  return m ? m.slice(0, 3).map((n) => Number(n) / scale) : [1, 1, 1];
};

/**
 * The old layers and the new ones in one order: the layers in both keep their place (their
 * longest common run), one that moved or left drains where it was, one that arrives rises
 * where it belongs. Layers are { key, … }; returns [{ old, next }], bottom up.
 */
export function mergeLayers(old, next) {
  const n = old.length;
  const m = next.length;
  const run = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      run[i][j] = old[i].key === next[j].key ? run[i + 1][j + 1] + 1 : Math.max(run[i + 1][j], run[i][j + 1]);
    }
  }
  const merged = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && old[i].key === next[j].key) merged.push({ old: old[i++], next: next[j++] });
    else if (j >= m || (i < n && run[i + 1][j] >= run[i][j + 1])) merged.push({ old: old[i++], next: null });
    else merged.push({ old: null, next: next[j++] });
  }
  return merged;
}

/**
 * An element with the `vessel` attribute is a stacked chart: its children are layers, the
 * first at the bottom, each as tall as its `--share` (a percentage of the vessel) in its own
 * background colour. CSS draws it, and that is what shows at rest. When the layers change,
 * the compositor pours from the old levels to the new ones: the surfaces slosh and settle.
 * A vessel that the page draws again goes on from where the old one was when both have the
 * same value (`vessel="mix"`); `data-key` names a layer across changes (else its position does).
 */
export class Vessels {
  constructor(stage) {
    this.stage = stage;
    this.states = new Map(); // the vessel's name, or the element -> state
    this.watching = false;
    this.read(true);
  }

  layersOf(el) {
    return [...el.children].map((child, index) => {
      const style = getComputedStyle(child);
      return {
        key: child.dataset.key ?? String(index),
        share: Math.min(Math.max(parseFloat(style.getPropertyValue('--share')) || 0, 0), 100),
        color: rgb(style.backgroundColor),
      };
    }).filter((layer) => layer.share > 0);
  }

  /** Reads the vessels of the page; `first`: those there when the stage starts are at rest. */
  read(first = false) {
    const stage = this.stage;
    const seen = new Set();
    let moved = false;
    for (const el of stage.source.querySelectorAll(SELECTOR)) {
      const key = el.getAttribute('vessel') || el;
      if (seen.has(key)) continue;
      seen.add(key);
      const next = this.layersOf(el);
      let state = this.states.get(key);
      if (!state) {
        state = { el, layers: [], slosh: 0, phase: 0, lean: 1 };
        this.states.set(key, state);
        if (first) state.layers = next.map((layer) => ({ ...layer, level: new Spring(layer.share, FLOW), leaving: false }));
      }
      state.el = el;
      moved = this.pour(state, next) || moved;
    }
    for (const key of this.states.keys()) if (!seen.has(key)) this.states.delete(key);
    if (seen.size && !this.watching) {
      this.watching = true;
      // A level set in place (style="--share: 40") is no structural change: the stage does not report it.
      stage.observe(stage.source, { subtree: true, attributes: true, attributeFilter: ['style'] }, (records) => {
        if (records.some((r) => r.target.parentElement?.hasAttribute('vessel'))) this.read();
      });
    }
    if (moved) stage.wake();
  }

  pour(state, next) {
    let change = 0;
    state.layers = mergeLayers(state.layers.map((layer) => (layer.leaving ? { ...layer, key: null } : layer)), next).map(({ old, next: to }) => {
      const level = old?.level ?? new Spring(0, FLOW);
      const target = to?.share ?? 0;
      change += Math.abs(target - level.target);
      level.set(target);
      return { key: (to ?? old).key, color: old?.color ?? to.color, tint: to?.color ?? old.color, level, leaving: !to };
    });
    if (change < 0.01) return state.layers.some((l) => l.color.some((c, i) => Math.abs(c - l.tint[i]) > 0.002));
    if (this.stage.reduced || !this.stage.gpu) {
      this.settle(state);
      return false;
    }
    // A bigger pour makes bigger waves; a small one still shows.
    state.slosh = Math.min(Math.max(state.slosh, 0.3 + change / 70), 1);
    state.lean = -state.lean;
    return true;
  }

  settle(state) {
    state.slosh = 0;
    state.layers = state.layers.filter((l) => !l.leaving);
    for (const l of state.layers) {
      l.level.snap();
      l.color = l.tint;
    }
  }

  sync() {
    this.read();
  }

  step(now, dt) {
    let active = false;
    for (const state of this.states.values()) {
      if (this.stage.reduced || !this.stage.gpu) {
        this.settle(state);
        continue;
      }
      let moving = false;
      for (const l of state.layers) {
        moving = l.level.step(dt) || moving;
        const k = 1 - Math.exp(-dt * 7);
        if (l.color.every((c, i) => Math.abs(c - l.tint[i]) < 0.003)) l.color = l.tint;
        else {
          l.color = l.color.map((c, i) => c + (l.tint[i] - c) * k);
          moving = true;
        }
      }
      state.phase += dt * 5.2;
      state.slosh *= Math.exp(-dt * SLOSH * (moving ? 1 : 1.8));
      if (!moving && state.slosh < STILL) this.settle(state);
      state.moving = moving || state.slosh > 0;
      active = state.moving || active;
    }
    return active;
  }

  emit(scene) {
    const stage = this.stage;
    for (const state of this.states.values()) {
      const { el, layers } = state;
      if (!state.moving || !stage.visible(el)) continue;
      const [x, y, w, h] = stage.rectOf(el);
      const style = getComputedStyle(el);
      const side = (name) => parseFloat(style[name]) || 0;
      const border = side('borderTopWidth');
      const inside = [x + side('borderLeftWidth'), y + border, w - side('borderLeftWidth') - side('borderRightWidth'), h - border - side('borderBottomWidth')];
      if (inside[2] < 4 || inside[3] < 4) continue;
      const bottom = y + h - side('borderBottomWidth') - side('paddingBottom');
      const height = bottom - (inside[1] + side('paddingTop'));
      let filled = 0;
      stage.draw('vessel', scene, {
        el,
        rect: inside,
        radius: Math.max(side('borderTopLeftRadius') - border, 0),
        background: rgb(style.backgroundColor),
        slosh: state.slosh,
        phase: state.phase,
        lean: state.lean,
        layers: layers.map((l) => {
          filled = Math.max(filled + l.level.x, 0);
          return { surface: bottom - clamp01(filled / 100) * height, color: l.color };
        }),
      });
    }
  }
}
