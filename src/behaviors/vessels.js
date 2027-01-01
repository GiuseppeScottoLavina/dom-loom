import { clamp01 } from '../core/spring.js';
import { PourSim } from './pour-sim.js';

const SELECTOR = '[vessel]';
const FALL = 2300; // px/s²: the stream falls from the vessel's rim
const FIRST = 190; // px/s: and leaves it with this speed
const ROOM = 0.55; // s: the layers that shrink make room in this time
const DRAIN = 0.95; // s: and one that leaves runs out in this
const TURN = 0.75; // s: the same layers go to the shares of another measure (vessel-by) in this
const PLACES = [0.37, 0.63, 0.5]; // where a stream falls, one after the other
const DRAG = 1.4; // 1/s: how fast a wave calms down
const LEVEL = 0.3; // px: a surface flatter than this is flat
const RING_WAVE = 140; // px/s: a wave in a full ring, whatever its size
const FORCE = 34; // per cent: how hard it presses at first
const RING_FORCE = 12;
const BLOW = 0.3; // s: what falls on the layers presses on them for this long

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

const smooth = (x) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
/** How much of a pour is in after the part x of its time: it opens, runs even and closes. */
const poured = (x) => {
  const k = clamp01(x);
  const ramp = 0.18;
  const even = 1 / (1 - ramp);
  if (k < ramp) return (even * k * k) / (2 * ramp);
  if (k > 1 - ramp) return 1 - (even * (1 - k) ** 2) / (2 * ramp);
  return even * (k - ramp / 2);
};
const fallen = (s) => (s > 0 ? FIRST * s + (FALL * s * s) / 2 : 0);
const fallTime = (px) => (Math.sqrt(FIRST * FIRST + 2 * FALL * Math.max(px, 0)) - FIRST) / FALL;

/**
 * An element with the `vessel` attribute is a stacked chart: its children are layers, the
 * first at the bottom, each as tall as its `--share` (a percentage of the vessel) in its own
 * background colour. CSS draws it, and that is what shows at rest. When the layers change,
 * the compositor pours them: the others make room, a new layer falls in as a stream, lands
 * under what floats on it, heaps up and spreads (behaviors/pour-sim.js); one that goes runs out
 * where it was. A vessel that the page draws again goes on from where the old one was when both
 * have the same value (`vessel="mix"`); `data-key` names a layer across changes (else its
 * position does).
 * `vessel-by` names what the shares measure (weight, cost). When that changes nothing was added:
 * the layers in both go to their new shares as they are, and only a new one is poured.
 * With `ring` it is rolled up: its floor and its rim meet at twelve o'clock, and it fills
 * clockwise. Here it is still a vessel, as wide as the ring is thick and as tall as it is long.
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
        child,
        key: child.dataset.key ?? String(index),
        share: Math.min(Math.max(parseFloat(style.getPropertyValue('--share')) || 0, 0), 100),
        color: rgb(style.backgroundColor),
      };
    }).filter((layer) => layer.share > 0);
  }

  /** No layout stacks the layers of a ring: the CSS of each is told how much is before it. */
  roundUp(layers) {
    let from = 0;
    for (const { child, share } of layers) {
      const before = String(Math.round(from * 1e4) / 1e4);
      if (child.style.getPropertyValue('--loom-from') !== before) child.style.setProperty('--loom-from', before);
      from += share;
    }
  }

  /** The vessel's inside and the part of it that the layers fill, px. `ring`: where that is rolled up. */
  measure(el) {
    const [x, y, w, h] = this.stage.rectOf(el);
    const style = getComputedStyle(el);
    const side = (name) => parseFloat(style[name]) || 0;
    const [left, top, right, bottom] = ['Left', 'Top', 'Right', 'Bottom'].map((name) => side(`border${name}Width`));
    if (el.hasAttribute('ring')) {
      const radius = Math.min(w - left - right, h - top - bottom) / 2;
      const thick = Math.min(side('paddingTop'), radius); // --vessel-ring, in px (vessel.css)
      const long = 2 * Math.PI * (radius - thick / 2);
      return {
        rect: [0, 0, thick, long], radius: 0, background: rgb(style.backgroundColor), floor: long, height: long,
        ring: { x: x + left + (w - left - right) / 2, y: y + top + (h - top - bottom) / 2, radius, thick },
      };
    }
    const floor = y + h - bottom - side('paddingBottom');
    return {
      rect: [x + left, y + top, w - left - right, h - top - bottom],
      radius: Math.max(side('borderTopLeftRadius') - top, 0),
      background: rgb(style.backgroundColor),
      floor,
      height: floor - (y + top + side('paddingTop')),
      ring: null,
    };
  }

  /** Reads the vessels of the page; `first`: those there when the stage starts are at rest. */
  read(first = false) {
    const stage = this.stage;
    const seen = new Set();
    let moved = false;
    for (const el of stage.source.querySelectorAll(SELECTOR)) {
      const key = el.getAttribute('vessel') || el;
      const next = this.layersOf(el);
      if (el.hasAttribute('ring')) this.roundUp(next);
      if (seen.has(key)) continue;
      seen.add(key);
      let state = this.states.get(key);
      if (!state) {
        state = { el, by: el.getAttribute('vessel-by'), layers: [], sim: null, time: 0, streams: [], drops: [], turn: 0, alive: 0, calm: 0, moving: false };
        this.states.set(key, state);
        if (first) state.layers = next.map((layer) => ({ key: layer.key, color: layer.color, tint: layer.color, from: layer.share, to: layer.share, now: layer.share, leaving: false }));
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

  /** What moves the layers, as large as the vessel is now; null where nothing can be drawn. */
  ready(state) {
    const size = this.stage.reduced || !this.stage.gpu ? null : this.measure(state.el);
    if (!size || size.rect[2] < 4 || size.height < 4) return null;
    const { rect: [, , width], height, ring } = size;
    if (!state.sim || Math.abs(state.width - width) > 1 || Math.abs(state.height - height) > 1) {
      state.sim = new PourSim(width, height, ring ? RING_WAVE ** 2 / height : undefined);
      Object.assign(state, { width, height });
      for (const l of state.layers) l.flow = null;
    }
    return size;
  }

  /** Something falls on a vessel, at `point` (px of the canvas): its layers rock and come to rest. */
  drop(el, point, strength) {
    const state = [...this.states.values()].find((s) => s.el === el);
    const size = state?.layers.length ? this.ready(state) : null;
    if (!size) return false;
    const { rect, ring } = size;
    let x = rect[2] * PLACES[0];
    if (point && ring) x = ring.radius - Math.hypot(point[0] - ring.x, point[1] - ring.y);
    else if (point) x = point[0] - rect[0];
    if (!state.moving) state.time = ROOM;
    for (const l of state.layers) {
      l.flow ??= state.sim.layer(l.now);
      if (state.moving) continue;
      l.from = l.now;
      l.lasts = ROOM;
    }
    state.drops.push({ x: Math.min(Math.max(x, rect[2] * 0.1), rect[2] * 0.9), strength, clock: 0 });
    state.calm = 0;
    state.moving = true;
    return true;
  }

  pour(state, next) {
    let change = 0;
    const by = state.el.getAttribute('vessel-by');
    const turned = by !== state.by;
    state.by = by;
    const layers = mergeLayers(state.layers, next).map(({ old, next: to }) => {
      const target = to?.share ?? 0;
      change += Math.abs(target - (old?.to ?? 0));
      // The same object as long as the layer lives: the stream that fills it holds it. One that
      // goes has no key: the same key drawn again is a new layer.
      return Object.assign(old ?? { color: to.color, now: 0, from: 0, flow: null, stream: null }, {
        key: to?.key ?? null, tint: to?.color ?? old.color, to: target, fresh: !old, leaving: !to,
      });
    });
    state.layers = layers;
    if (change < 0.01) {
      state.moving ||= layers.some((l) => l.color.some((c, i) => Math.abs(c - l.tint[i]) > 0.002));
      return state.moving;
    }
    const size = this.ready(state);
    if (!size) {
      this.settle(state);
      return false;
    }
    const { rect: [, , width], ring } = size;
    state.time = 0;
    state.calm = 0;
    state.moving = true;
    // A stream still falling ends here: its tail falls in.
    for (const stream of state.streams) {
      stream.from -= stream.clock;
      stream.until = Math.min(stream.until - stream.clock, 0);
      stream.clock = 0;
      stream.layer = null;
    }
    // What is poured: the new layers; without any, and when none goes, the one that grows most.
    let falls = layers.filter((l) => l.fresh);
    const goes = layers.some((l) => l.leaving && l.now > 0.5);
    if (!falls.length && !goes && !turned) {
      const most = layers.reduce((a, b) => (b.to - b.now > a.to - a.now ? b : a), layers[0]);
      if (most && most.to - most.now > 2) falls = [most];
    }
    const drains = goes && !falls.length;
    let start = 0.1;
    for (const l of layers) {
      l.flow ??= state.sim.layer(l.now);
      l.from = l.now;
      l.stream = null;
      l.lasts = l.leaving || drains ? DRAIN : turned ? TURN : ROOM; // what fills the room of a layer that goes keeps its pace
      l.drain = l.leaving ? PLACES[state.turn % PLACES.length] : 0;
      if (!falls.includes(l)) continue;
      const share = l.to - l.now;
      l.lasts = Math.min(Math.max(0.55 + share * 0.014, 0.65), 1.7);
      l.stream = { layer: l, color: l.tint, at: PLACES[state.turn++ % PLACES.length], from: start, until: Infinity, clock: 0, in: 0, width: ring ? Math.min(3 + share * 0.05, width * 0.24) : Math.min(5 + share * 0.1, 11, width * 0.05) };
      state.streams.push(l.stream);
      start += 0.3;
    }
    if (goes) state.turn++;
    return true;
  }

  settle(state) {
    state.moving = false;
    state.streams = [];
    state.drops = [];
    state.alive = 0;
    state.sim = null;
    state.layers = state.layers.filter((l) => !l.leaving);
    for (const l of state.layers) {
      l.now = l.from = l.to;
      l.color = l.tint;
      l.flow = l.stream = null;
    }
  }

  sync() {
    this.read();
  }

  step(now, dt) {
    let active = false;
    for (const state of this.states.values()) {
      if (this.stage.reduced || !this.stage.gpu) this.settle(state);
      else if (state.moving) {
        // A slow frame is several short ones: what falls in must not land in lumps.
        const parts = Math.ceil(Math.min(dt, 0.1) * 80);
        for (let i = 0; i < parts && state.moving; i++) this.flow(state, Math.min(dt, 0.1) / parts);
      }
      active = state.moving || active;
    }
    return active;
  }

  /** A short time of a vessel on the move. */
  flow(state, dt) {
    const { sim, layers, streams } = state;
    let tinting = false;
    for (const l of layers) {
      const k = 1 - Math.exp(-dt * 7);
      if (l.color.every((c, i) => Math.abs(c - l.tint[i]) < 0.003)) l.color = l.tint;
      else {
        l.color = l.color.map((c, i) => c + (l.tint[i] - c) * k);
        tinting = true;
      }
    }
    if (!sim) {
      state.moving = tinting;
      return;
    }
    state.time += dt;
    let busy = tinting;
    for (const l of layers) {
      if (l.stream) continue;
      const mass = l.from + (l.to - l.from) * smooth(state.time / l.lasts);
      // One that leaves is drawn out at one place, and what lies on it sinks there.
      if (l.leaving) sim.add(l.flow, mass - l.now, l.drain * sim.width, sim.width * 0.05);
      else sim.scale(l.flow, mass);
      l.now = mass;
      busy = busy || state.time < l.lasts;
    }
    for (const stream of streams) {
      stream.clock += dt;
      const x = stream.at * sim.width;
      const surface = sim.heightAt(layers.map((layer) => layer.flow), x);
      const gap = Math.max(state.rim ?? 0, 0) + sim.height * (1 - surface / 100);
      stream.head = fallen(stream.clock - stream.from);
      stream.tail = fallen(stream.clock - stream.until);
      stream.lands = stream.head >= gap && stream.tail < gap;
      const l = stream.layer;
      if (l && stream.lands) {
        stream.in += dt;
        const mass = l.from + (l.to - l.from) * poured(stream.in / l.lasts);
        sim.add(l.flow, mass - l.now, x, Math.max(stream.width * 1.3, sim.dx));
        l.now = mass;
        // The rim closes in time for the last drop to be the last of the layer.
        if (stream.until === Infinity && stream.in + fallTime(gap) >= l.lasts) stream.until = stream.clock;
      }
      // It dents the surface it falls on, most at the first blow.
      if (stream.lands) sim.press(5 + 9 * Math.exp(-stream.in * 9), x, Math.max(stream.width, sim.dx));
      stream.gone = stream.tail >= gap;
      if (stream.gone && l) {
        sim.scale(l.flow, l.to);
        l.now = l.to;
        l.stream = null;
      }
    }
    state.streams = streams.filter((stream) => !stream.gone);
    for (const drop of state.drops) {
      sim.press((state.el.hasAttribute('ring') ? RING_FORCE : FORCE) * drop.strength * Math.exp(-drop.clock * 12), drop.x, Math.max(sim.width * 0.07, sim.dx));
      drop.clock += dt;
    }
    state.drops = state.drops.filter((drop) => drop.clock < BLOW);
    busy = busy || state.streams.length > 0 || state.drops.length > 0;
    state.calm = busy ? 0 : state.calm + dt;
    const flows = layers.map((l) => l.flow);
    // Left alone, the waves between four layers or more feed each other: what holds them back grows.
    sim.step(flows, dt, DRAG + Math.max(state.calm - 0.4, 0) * 9);
    if (state.calm) sim.level(flows, dt, Math.min(state.calm * 5, 9));
    // How far the surfaces are from flat, px.
    let rough = 0;
    for (const l of layers) for (const t of l.flow.t) rough = Math.max(rough, (Math.abs(t - l.now) * sim.height) / 100);
    state.alive += ((busy ? 1 : clamp01(rough / 5)) - state.alive) * (1 - Math.exp(-dt * 9));
    if (!busy && rough < LEVEL && state.alive < 0.04) this.settle(state);
  }

  emit(scene) {
    const stage = this.stage;
    for (const state of this.states.values()) {
      const { el, layers, sim } = state;
      if (!state.moving || !stage.visible(el)) continue;
      const { rect, radius, background, floor, height, ring } = this.measure(el);
      if (rect[2] < 4 || rect[3] < 4) continue;
      state.rim = floor - height - rect[1];
      const n = sim?.n ?? 2;
      const under = new Float32Array(n);
      const px = height / 100;
      const heights = layers.map((l) => {
        // Close to the rim a wave is held down: it does not leave the vessel.
        return Float32Array.from({ length: n }, (_, j) => {
          under[j] += l.flow ? l.flow.t[j] : l.now;
          // A full ring closes on itself: no air is left under its rim.
          if (ring) return Math.max(floor - under[j] * px, 0);
          const air = floor - under[j] * px - rect[1] - 1;
          return rect[1] + 1 + (air > 12 ? air : 2 * Math.log1p(Math.exp(air / 2)));
        });
      });
      const at = (surface, x) => surface[Math.min(Math.max(Math.floor(x * n), 0), n - 1)];
      stage.draw('vessel', scene, {
        el, rect, radius, background, ring,
        alive: state.alive,
        layers: layers.map((l, i) => ({ surface: heights[i], color: l.color })),
        streams: state.streams.filter((s) => s.head > 0).map((s) => {
          const own = layers.findIndex((l) => l.stream === s);
          return {
            x: rect[0] + s.at * rect[2], width: s.width, color: s.color,
            head: rect[1] + s.head, tail: rect[1] + s.tail,
            surface: at(heights.at(-1), s.at), // where it meets the liquid
            bed: at(heights[own < 0 ? heights.length - 1 : own], s.at), // and its own layer
            time: s.clock, landed: s.in,
          };
        }),
      });
    }
  }
}
