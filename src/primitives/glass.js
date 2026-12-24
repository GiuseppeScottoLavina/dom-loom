import { definePrimitive } from '../core/primitives.js';

// A bevel with a flat centre. p = band in px, gain, corner radius in px.
// The quartic profile has zero slope at both ends. Fade the tangent
// displacement near corners so the entire perimeter stays fixed.
export const GLASS = definePrimitive({
  kind: 40,
  name: 'glass',
  functions: /* wgsl */ `
// Closest point on the inner rectangle gives the normal of the
// rounded rim. Negative depth is outside the visible glass.
fn glassRim(p: vec2f, it: Item) -> vec3f {
  let local = p - it.r.xy;
  let r = vec2f(it.p.z);
  let ray = clamp(local, r, it.r.zw - r) - local;
  let len = length(ray);
  return vec3f(ray / max(len, 0.0001), (it.p.z - len) / it.p.x);
}

fn glassUV(p: vec2f, it: Item) -> vec2f {
  let local = p - it.r.xy;
  return clamp(min(local, it.r.zw - local) / it.p.x, vec2f(0.0), vec2f(1.0));
}`,
  offset: {
    // A bevel bends what is under it whole: no chromatic split, the text stays legible.
    whole: true,
    wgsl: /* wgsl */ `
      // Up to 18% of the band: the steepest point of the profile then stretches the
      // picture about 2.2 times, and the inverse map never folds (see test/glass.test.mjs).
      let amplitude = it.p.x * it.p.y * 0.18;
      if (it.p.z > 0.0) {
        let rim = glassRim(p, it);
        let t = clamp(rim.z, 0.0, 1.0);
        let profile = 4.0 * t * (1.0 - t);
        o += rim.xy * amplitude * profile * profile;
      } else {
        let t = glassUV(p, it);
        let profile = 4.0 * t * (1.0 - t);
        let inward = sign(it.r.xy + it.r.zw * 0.5 - p);
        o += inward * profile * profile * t.yx * amplitude;
      }`,
    js(x, y, d, b, out) {
      const w = d[b + 6], h = d[b + 7], band = d[b + 8];
      x -= d[b + 4];
      y -= d[b + 5];
      const radius = d[b + 10];
      if (radius > 0) {
        const dx = Math.min(Math.max(x, radius), w - radius) - x;
        const dy = Math.min(Math.max(y, radius), h - radius) - y;
        const len = Math.hypot(dx, dy);
        const t = (radius - len) / band;
        if (t <= 0 || t >= 1) return;
        const shift = band * d[b + 9] * .18 * (4 * t * (1 - t)) ** 2 / Math.max(len, .0001);
        out.x += dx * shift;
        out.y += dy * shift;
        return;
      }
      const u = Math.min(1, Math.min(x, w - x) / band);
      const v = Math.min(1, Math.min(y, h - y) / band);
      const scale = band * d[b + 9] * .18;
      out.x += Math.sign(w / 2 - x) * (4 * u * (1 - u)) ** 2 * v * scale;
      out.y += Math.sign(h / 2 - y) * (4 * v * (1 - v)) ** 2 * u * scale;
    },
  },
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (insideR(p, it.r)) {
        let t = glassUV(p, it);
        var grazing = 1.0 - min(t.x, t.y);
        var normal = sign(it.r.xy + it.r.zw * 0.5 - p) * (1.0 - t);
        if (it.p.z > 0.0) {
          let rim = glassRim(p, it);
          if (rim.z < 0.0 || rim.z >= 1.0) { continue; }
          grazing = 1.0 - rim.z;
          normal = rim.xy * grazing;
        }
        let fresnel = pow(grazing, 5.0);
        let facing = dot(normal, vec2f(0.28, 0.55));
        light += vec3f(0.77, 0.91, 1.0) * it.p.y * fresnel * (0.32 + 0.28 * facing);
      }`,
  },
});
