import { definePrimitive } from '../core/primitives.js';
import { edge, smoothstep } from '../core/math.js';

const SOFT = 14; // px: the rings fade out toward the edge of the element, so nothing tears
export const SPLASH_S = 2.1; // s: how long a drop is seen

/** What the rings are at r px from the drop, `age` s after it, for a drop of `s`: [slope, height], about -1..1. */
function rings(r, age, s, out) {
  const long = 34 + 20 * s; // px from a ring to the next: a strong one is longer, or the picture would fold
  const behind = (330 + 60 * s) * age * (1 - 0.14 * age) - r;
  const k = smoothstep(-0.3 * long, 0.2 * long, behind) * Math.exp(-Math.max(behind, 0) / (1.9 * long) - 0.95 * age)
    * (1 - smoothstep(SPLASH_S - 1, SPLASH_S, age)) / Math.sqrt(1 + r / 160) * smoothstep(0, 18, r);
  // The rings at the front are closer together, as in water.
  const turn = (6.28318 * behind) / long - 1.1 * Math.exp(-Math.max(behind, 0) / long);
  out.x = Math.cos(turn) * k;
  out.y = Math.sin(turn) * k;
  return out;
}

const TMP = { x: 0, y: 0 };
const SHIFT = 5; // px, for a drop of 1

function shift(x, y, d, b, out) {
  const s = d[b + 11];
  const k = SHIFT * s * edge(x, y, d[b + 4], d[b + 5], d[b + 6], d[b + 7], SOFT);
  if (k === 0) return;
  const dx = x - d[b + 8], dy = y - d[b + 9];
  const far = Math.hypot(dx, dy);
  const part = (rings(far, d[b + 10], s, TMP).x * k) / Math.max(far, 1e-3);
  out.x += dx * part;
  out.y += dy * part;
}

/**
 * A drop that falls on what an element shows, as if it lay under water: rings run out from it and
 * bend the picture, and their crests catch light. A glow where it fell goes out at once.
 * r: the element; p: where it fell (canvas px), its age (s), its strength; q: the colour of the light.
 */
export const SPLASH = definePrimitive({
  kind: 51,
  name: 'splash',
  functions: /* wgsl */ `
fn ringsAt(r: f32, age: f32, s: f32) -> vec2f {
  let long = 34.0 + 20.0 * s;
  let behind = (330.0 + 60.0 * s) * age * (1.0 - 0.14 * age) - r;
  let k = smoothstep(-0.3 * long, 0.2 * long, behind) * exp(-max(behind, 0.0) / (1.9 * long) - 0.95 * age)
    * (1.0 - smoothstep(${SPLASH_S - 1}, ${SPLASH_S}, age)) / sqrt(1.0 + r / 160.0) * smoothstep(0.0, 18.0, r);
  let turn = 6.28318 * behind / long - 1.1 * exp(-max(behind, 0.0) / long);
  return vec2f(cos(turn), sin(turn)) * k;
}`,
  offset: {
    whole: true, // a ring bends the picture, it does not split its colours
    wgsl: /* wgsl */ `
      let away = p - it.p.xy;
      let far = length(away);
      o += away / max(far, 1e-3) * ringsAt(far, it.p.z, it.p.w).x * ${SHIFT}.0 * it.p.w * edgeF(p, it.r, ${SOFT}.0);`,
    js: shift,
  },
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r) || u.wipe.x > 0.5) { continue; }
      let away = p - it.p.xy;
      let far = length(away);
      let ring = ringsAt(far, it.p.z, it.p.w) * min(it.p.w, 1.5) * edgeF(p, it.r, ${SOFT}.0);
      // A crest gathers light and a trough has less; the side that faces the light, high on the left, shines.
      let crest = pow(max(ring.y, 0.0), 1.6);
      let n = normalize(vec3f(-away / max(far, 1e-3) * ring.x * 1.5, 1.0));
      let shine = pow(max(dot(n, normalize(vec3f(-0.5, -0.65, 1.25))), 0.0), 26.0) - pow(0.836, 26.0);
      let fell = exp(-far * far / (260.0 + 260.0 * it.p.w) - it.p.z * 11.0) * min(it.p.w, 1.5);
      if (luma(u.bg.rgb) < 0.5) {
        base *= 1.0 + 0.7 * crest - 0.35 * max(-ring.y, 0.0);
        light += it.q.rgb * (crest * 0.6 + fell * 0.6) + mix(it.q.rgb, vec3f(1.0), 0.7) * (max(shine, 0.0) * 0.85 + fell * 0.3);
      } else {
        // Light does not show on white paper: the rings are a shade of its colour.
        base = mix(base, base * it.q.rgb * 0.85, clamp(crest * 0.8 + fell * 0.7, 0.0, 0.8));
      }`,
  },
});

/** Its offset as the mapper computes it (for tests). */
export const splashShift = (x, y, rect, at, age, strength, out = { x: 0, y: 0 }) => {
  out.x = out.y = 0;
  shift(x, y, [0, 0, 0, 0, ...rect, ...at, age, strength], 0, out);
  return out;
};
