// One vec4 per sample: source UV (relative to its crop), current CSS x/y.
// Never read pixels back to the CPU. A renderer can sample the captured crop
// at these UVs. Sample count is independent of devicePixelRatio.
export class Transport {
  constructor(cols, rows) {
    if (![cols, rows].every(Number.isInteger) || cols < 1 || rows < 1 || cols * rows > 16384) {
      throw new RangeError('Expected 1 to 16384 transport samples');
    }
    const data = this.data = new Float32Array(cols * rows * 4);
    for (let y = 0, i = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, i += 4) {
        data[i] = (x + .5) / cols;
        data[i + 1] = (y + .5) / rows;
      }
    }
  }

  // Seek rather than integrate so interrupted transitions can reverse or
  // immediately settle. Re-read the destination rect after layout changes.
  sample(from, to, progress, bend = 0) {
    for (const rect of [from, to]) {
      if (rect.length !== 4 || !rect.every(Number.isFinite) || rect[2] < 0 || rect[3] < 0) {
        throw new RangeError('Expected a finite CSS rectangle');
      }
    }
    if (!Number.isFinite(progress) || !Number.isFinite(bend)) throw new RangeError('Invalid transport parameters');
    const t = Math.max(0, Math.min(1, progress));
    const k = t * t * (3 - 2 * t);
    const arc = 4 * k * (1 - k) * bend;
    const d = this.data;
    for (let i = 0; i < d.length; i += 4) {
      const u = d[i], v = d[i + 1];
      const x = from[0] + u * from[2], y = from[1] + v * from[3];
      const tx = to[0] + u * to[2], ty = to[1] + v * to[3];
      // Vary the arc across the source so rows fan apart in flight.
      const bow = arc * (.5 + v);
      d[i + 2] = (1 - k) * x + k * tx - bow * (ty - y);
      d[i + 3] = (1 - k) * y + k * ty + bow * (tx - x);
    }
    return d;
  }
}
