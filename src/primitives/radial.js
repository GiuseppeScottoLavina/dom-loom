import { definePrimitive } from '../core/primitives.js';

// Inverse radial warp in CSS pixels. A compact kernel makes displacement
// and its derivative zero at the rim. Positive strength magnifies the centre.
export const RADIAL = definePrimitive({
  kind: 39,
  name: 'radial',
  offset: {
    whole: true,
    wgsl: /* wgsl */ `
      let delta = p - it.p.xy;
      let uv = delta / it.p.z;
      let weight = max(0.0, 1.0 - dot(uv, uv));
      o -= delta * it.p.w * weight * weight;`,
    js(x, y, d, b, out) {
      const dx = x - d[b + 8], dy = y - d[b + 9];
      const u = dx / d[b + 10], v = dy / d[b + 10];
      const weight = Math.max(0, 1 - u * u - v * v);
      const scale = d[b + 11] * weight * weight;
      out.x -= dx * scale;
      out.y -= dy * scale;
    },
  },
});

// An isolated field must stay monotone. For overlapping fields the caller
// must share the strength budget (sum of absolute strengths <= 0.8).
export function radial(scene, x, y, radius, strength) {
  if (![x, y, radius, strength].every(Number.isFinite) || radius < 0.5 || !strength) return;
  const gain = Math.max(-0.8, Math.min(0.8, strength));
  scene.push(RADIAL, [x - radius, y - radius, 2 * radius, 2 * radius], [x, y, radius, gain]);
}
