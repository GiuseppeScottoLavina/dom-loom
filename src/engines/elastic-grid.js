// Fixed boundary membrane. Interleaved XY offsets in CSS pixels, matching
// stage.field. Keep private storage so another behaviour's field is never cleared.
const H = 1 / 120;
const MAX_STEPS = 12;
const MAX_SPEED = 1200;

export class ElasticGrid {
  constructor(cols, rows) {
    if (![cols, rows].every(Number.isInteger) || cols < 3 || rows < 3 || cols * rows > 65536) {
      throw new RangeError('Expected a grid of 3x3 or larger, up to 65536 cells');
    }
    this.cols = cols;
    this.rows = rows;
    this.data = new Float32Array(cols * rows * 2);
    this.velocity = new Float32Array(this.data.length);
    this.active = false;
    this.remainder = 0;
  }

  reset() {
    this.data.fill(0);
    this.velocity.fill(0);
    this.remainder = 0;
    this.active = false;
  }

  // Integer cell coordinates and an impulse in CSS px/s.
  kick(x, y, vx, vy) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || x >= this.cols - 1 ||
        y < 1 || y >= this.rows - 1 || !Number.isFinite(vx) || !Number.isFinite(vy) || !(vx || vy)) return;
    const i = 2 * (y * this.cols + x);
    const v = this.velocity;
    v[i] = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v[i] + vx));
    v[i + 1] = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v[i + 1] + vy));
    this.active = true;
  }

  step(dt) {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return this.active;
    // Drop time beyond 100 ms on resume. Carry fractional ticks at high refresh rates.
    this.remainder += Math.min(dt, H * MAX_STEPS);
    while (this.remainder >= H - 1e-12) {
      this.remainder -= H;
      if (!this.tick()) {
        this.reset();
        break;
      }
    }
    return this.active;
  }

  tick() {
    const { velocity: v, data: d, cols, rows } = this;
    const stride = 2 * cols;
    // Read all neighbour displacements at the same instant, then drift.
    for (let y = 1; y < rows - 1; y++) {
      for (let i = y * stride + 2; i < (y + 1) * stride - 2; i++) {
        const lap = d[i - 2] + d[i + 2] + d[i - stride] + d[i + stride] - 4 * d[i];
        v[i] += H * (900 * lap - 100 * d[i] - 12 * v[i]);
      }
    }
    let moving = false;
    for (let i = 0; i < d.length; i++) {
      d[i] += H * v[i];
      if (Math.abs(d[i]) > 0.005 || Math.abs(v[i]) > 0.05) moving = true;
    }
    return moving;
  }
}
