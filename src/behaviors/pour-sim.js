/**
 * Liquids that lie on each other in a vessel, in one dimension: each layer has a thickness in
 * every column and flows on its own from where the stack is high to where it is low (shallow
 * water). What is poured heaps up where it lands and spreads, waves cross the vessel and come
 * back from its sides, and no two layers can mix or cross. Thickness is in per cent of the
 * vessel's height, x in px.
 */
const GRAVITY = 3400; // px/s²: a wave crosses 600 px of a full vessel in about a second
const FLOATS_ON = 0.55; // how much a layer feels the surface of the whole stack, against its own
const SUBSTEP = 1 / 240;
const VISCOUS = 7; // 1/s: what smooths ripples as short as a column

export class PourSim {
  /** `gravity`: px/s², for a vessel that is not seen upright (a ring). */
  constructor(width, height, gravity = GRAVITY) {
    this.gravity = gravity;
    this.width = Math.max(width, 24);
    this.height = Math.max(height, 8);
    this.n = Math.round(Math.min(Math.max(this.width / 8, 6), 96));
    this.dx = this.width / this.n;
    // No wave may pass a column in one step (its speed is that of a vessel filled to the rim).
    this.substep = Math.min(SUBSTEP, (0.5 * this.dx) / Math.sqrt(gravity * this.height * 1.2));
    this.left = 0; // s: time that did not fill a step
    this.top = new Float32Array(this.n);
    this.under = new Float32Array(this.n);
    this.push = new Float32Array(this.n); // what presses on the surface, per cent
  }

  /** A layer `share` per cent tall, still. */
  layer(share) {
    return { t: new Float32Array(this.n).fill(share), u: new Float32Array(this.n + 1) };
  }

  mass({ t }) {
    let sum = 0;
    for (const v of t) sum += v;
    return sum / this.n;
  }

  /** Brings a layer to `mass`, the same everywhere: it makes no wave. */
  scale(layer, mass) {
    const now = this.mass(layer);
    if (now > 1e-4) for (let j = 0; j < this.n; j++) layer.t[j] *= mass / now;
    else layer.t.fill(mass);
  }

  /** Adds `mass` around x (px), over `spread` px; a negative one takes it from there first. */
  add(layer, mass, x, spread) {
    const { n, dx } = this;
    let sum = 0;
    const weight = (j) => Math.exp(-(((j + 0.5) * dx - x) ** 2) / (2 * spread * spread)) + 1e-6;
    for (let j = 0; j < n; j++) sum += weight(j);
    let left = mass * n;
    for (let j = 0; j < n; j++) {
      const part = Math.max((mass * n * weight(j)) / sum, -layer.t[j] * 0.35);
      layer.t[j] += part;
      left -= part;
    }
    // More than the columns there hold comes from the whole layer.
    if (left < -1e-6) this.scale(layer, Math.max(this.mass(layer) + left / n, 0));
  }

  press(amount, x, spread) {
    for (let j = 0; j < this.n; j++) this.push[j] += amount * Math.exp(-(((j + 0.5) * this.dx - x) ** 2) / (2 * spread * spread));
  }

  /** Height of the whole stack at x (px), per cent. */
  heightAt(layers, x) {
    const j = Math.min(Math.max(Math.floor(x / this.dx), 0), this.n - 1);
    return layers.reduce((sum, { t }) => sum + t[j], 0);
  }

  /** Draws every layer toward flat, `rate` in a second: the last slow swell would take long. */
  level(layers, dt, rate) {
    const k = 1 - Math.exp(-dt * rate);
    for (const layer of layers) {
      const mean = this.mass(layer);
      for (let j = 0; j < this.n; j++) layer.t[j] += (mean - layer.t[j]) * k;
    }
  }

  /** `drag`: 1/s, how fast it calms down. Layers from the bottom up. */
  step(layers, dt, drag) {
    const { n, dx, top, under, push } = this;
    // Steps of one length: the same waves at any frame rate.
    const h = this.substep;
    this.left += dt;
    const force = (this.gravity * this.height) / 100 / dx;
    const fastest = (0.4 * dx) / h;
    const keep = Math.exp(-drag * h);
    for (; this.left >= h; this.left -= h) {
      top.fill(0);
      for (const { t } of layers) for (let j = 0; j < n; j++) top[j] += t[j];
      under.fill(0);
      for (const { t, u } of layers) {
        for (let j = 0; j < n; j++) under[j] += t[j];
        let before = 0;
        for (let j = 1; j < n; j++) {
          const slope = (under[j] - under[j - 1]) * (1 - FLOATS_ON) + (top[j] - top[j - 1]) * FLOATS_ON + push[j] - push[j - 1];
          const calm = VISCOUS * h * (before - 2 * u[j] + u[j + 1]);
          before = u[j];
          u[j] = Math.min(Math.max((u[j] - force * slope * h + calm) * keep, -fastest), fastest);
        }
      }
      for (const { t, u } of layers) {
        let flow = 0; // through the left side of the column
        for (let j = 0; j < n; j++) {
          const v = j + 1 < n ? u[j + 1] : 0;
          const next = v > 0 ? v * t[j] : v * (t[j + 1] ?? 0);
          // The column on the right is not changed yet: what flows left still reads its old thickness.
          t[j] += ((flow - next) * h) / dx;
          flow = next;
        }
      }
    }
    push.fill(0);
  }
}
