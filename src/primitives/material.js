import { definePrimitive } from '../core/primitives.js';
import { edge } from '../core/math.js';

// h.y selects light (0), heat (1), ink (2) or a diffraction layer (3).
// p carries the point, radius and intensity. q carries RGB or parallax.
export const MATERIAL = definePrimitive({
  kind: 44, name: 'material',
  offset: {
    whole: true,
    wgsl: /* wgsl */ `
      if (it.h.y == 3.0) {
        o += it.q.xy * edgeF(p, it.r, 18.0);
      } else if (it.h.y == 1.0) {
        let v = (p - it.p.xy) / it.p.z;
        o.x += sin(p.y * 0.26 + it.h.z) * exp(-dot(v, v) * 2.0) * it.p.w * 2.5 * edgeF(p, it.r, 8.0);
      }`,
    js(x, y, d, b, out) {
      const mode = d[b + 1];
      if (mode !== 3 && mode !== 1) return;
      const k = edge(x, y, d[b + 4], d[b + 5], d[b + 6], d[b + 7], mode === 3 ? 18 : 8);
      if (mode === 3) {
        out.x += d[b + 12] * k;
        out.y += d[b + 13] * k;
      } else {
        const u = (x - d[b + 8]) / d[b + 10], v = (y - d[b + 9]) / d[b + 10];
        out.x += Math.sin(y * .26 + d[b + 2]) * Math.exp(-2 * (u * u + v * v)) * d[b + 11] * 2.5 * k;
      }
    },
  },
  light: {
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r)) { continue; }
      let v = (p - it.p.xy) / it.p.z;
      let power = it.p.w * edgeF(p, it.r, 5.0);
      let dist = dot(v, v);
      if (it.h.y == 0.0) {
        // Surface relief modulates the light that reaches nearby labels.
        let dx = luma(sampleSrc(p + vec2f(1.0, 0.0))) - luma(sampleSrc(p - vec2f(1.0, 0.0)));
        let dy = luma(sampleSrc(p + vec2f(0.0, 1.0))) - luma(sampleSrc(p - vec2f(0.0, 1.0)));
        let incidence = clamp(0.42 - dot(v, vec2f(dx, dy)), 0.1, 1.0);
        light += it.q.rgb * power * incidence * exp(-dist * 2.7);
      } else if (it.h.y == 1.0) {
        let heat = power * exp(-dist * 2.0);
        light += vec3f(1.0, 0.52 * heat, 0.22 * heat * heat) * heat;
      } else if (it.h.y == 2.0) {
        let cell = vec2u(max(p, vec2f(0.0)));
        let fibre = hash01((cell.x / 3u) * 173u + cell.y * 7937u);
        let wet = power * (1.0 - smoothstep(0.73, 1.0, length(v) + fibre * 0.17));
        base = mix(base, base * it.q.rgb, wet * (0.78 + fibre * 0.22));
      } else {
        let hue = p.x * 0.036 + p.y * 0.021 + dot(it.q.xy, vec2f(0.25, 0.2));
        let rainbow = 0.5 + 0.5 * cos(hue + vec3f(0.0, 2.094, 4.189));
        light += rainbow * power * (0.25 + 0.75 * luma(base)) * 0.45;
      }`,
  },
});
