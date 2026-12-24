import { definePrimitive } from '../core/primitives.js';
import { FADE } from '../core/math.js';

/**
 * A rounded, optionally slanted box of light or paint. h.y: blend (ADD, BEHIND, OVER, INK, INVERT, STENCIL);
 * r: rect; p: radius, skew, glow, alpha; q: rgb. In INK the glow is a soft ink shadow.
 */
export const PILL = definePrimitive({
  kind: 11,
  name: 'pill',
  light: {
    reach: (d, b) => {
      const m = 1 + FADE * Math.max(d[b + 10], 0);
      const lean = Math.abs(d[b + 9]) * (d[b + 7] / 2 + m);
      return [d[b + 4] - m - lean, d[b + 5] - m, d[b + 4] + d[b + 6] + m + lean, d[b + 5] + d[b + 7] + m];
    },
    wgsl: /* wgsl */ `
      let c = it.r.xy + it.r.zw * 0.5;
      let hb = it.r.zw * 0.5;
      var lp = p - c;
      lp.x += lp.y * it.p.y;
      let d = sdBox(lp, hb, min(it.p.x, min(hb.x, hb.y)));
      let fill = (1.0 - smoothstep(-0.7, 0.7, d)) * it.p.w;
      var glow = 0.0;
      if (it.p.z > 0.0) { glow = exp(-max(d, 0.0) / it.p.z) * 0.5 * it.p.w; }
      let mode = u32(it.h.y + 0.5);
      if (mode == 1u) {
        base = mix(base, it.q.rgb, fill * (1.0 - smoothstep(0.35, 0.8, luma(base))));
        light += it.q.rgb * glow * (1.0 - fill);
      } else if (mode == 5u) {
        base = mix(base, it.q.rgb * mix(1.0, 0.06, smoothstep(0.35, 0.8, luma(base))), fill);
        light += it.q.rgb * glow * (1.0 - fill);
      } else if (mode >= 3u) {
        base = paint(base, it.q.rgb, fill + glow * (1.0 - fill), mode);
      } else if (mode == 2u) {
        base = mix(base, it.q.rgb, fill);
        light += it.q.rgb * glow * (1.0 - fill);
      } else {
        light += it.q.rgb * (fill + glow);
      }`,
  },
});
