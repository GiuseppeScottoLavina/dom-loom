import { definePrimitive } from '../core/primitives.js';
import { FADE } from '../core/math.js';

/** A ring of light. r: cx, cy, radius, width; p: alpha; q: rgb. */
export const RING = definePrimitive({
  kind: 12,
  name: 'ring',
  light: {
    reach: (d, b) => {
      const r = d[b + 6] + Math.sqrt(FADE) * d[b + 7];
      return [d[b + 4] - r, d[b + 5] - r, d[b + 4] + r, d[b + 5] + r];
    },
    wgsl: /* wgsl */ `
      let d = abs(length(p - it.r.xy) - it.r.z) / it.r.w;
      light += it.q.rgb * exp(-d * d) * it.p.x;`,
  },
});
