import { definePrimitive } from '../core/primitives.js';
import { edge } from '../core/math.js';

const SOFT = 14; // px: the swell fades out toward the edge of the element, so nothing tears
const FOCUS = 1.6; // how deep the bottom lies: deeper, the light folds into more and thinner lines

/**
 * The surface: a sum of plane waves, each with its direction (rad), its wave number (rad/px),
 * its speed (rad/s), its phase and its weight. The shader and its twin are both made from
 * this table. The first SWELL of them, the long ones, are those that move the picture.
 */
const WAVES = [
  [0.35, 0.031, 0.62, 0.0, 0.3],
  [1.92, 0.037, -0.71, 1.7, 0.28],
  [2.83, 0.046, 0.83, 4.1, 0.24],
  [1.17, 0.058, -0.94, 2.6, 0.18],
  [0.71, 0.083, 1.16, 5.2, 0.3],
  [2.36, 0.097, -1.31, 0.9, 0.28],
  [1.57, 0.121, 1.52, 3.3, 0.24],
  [3.02, 0.138, -1.73, 2.1, 0.2],
].map(([angle, k, speed, phase, weight]) => ({
  x: Math.cos(angle), y: Math.sin(angle), kx: Math.cos(angle) * k, ky: Math.sin(angle) * k, speed, phase, weight,
}));
const SWELL = 4;

const f = (n) => {
  const s = String(Number(n.toFixed(6)));
  return /[.e]/.test(s) ? s : `${s}.0`;
};
const angleAt = (w) => `(p.x * ${f(w.kx)} + p.y * ${f(w.ky)}) * s + t * ${f(w.speed)} + ${f(w.phase)}`;

/** How far the swell shifts the picture at (x, y), for a swell of one px (swellAt). */
function swell(x, y, t, s, out) {
  out.x = 0;
  out.y = 0;
  for (let i = 0; i < SWELL; i++) {
    const w = WAVES[i];
    const a = Math.cos((x * w.kx + y * w.ky) * s + t * w.speed + w.phase) * w.weight;
    out.x += w.x * a;
    out.y += w.y * a;
  }
  return out;
}

const TMP = { x: 0, y: 0 };

/**
 * Content under water: a slow swell bends the picture by a pixel or two, and the light that
 * the same waves gather wanders over it in caustics. Unlike FLUID it moves by itself.
 * r: the element; p: the swell (px), the time (s), the light (0..1), the scale of the waves
 * (2: twice as dense); q: the colour of the light.
 */
export const WATER = definePrimitive({
  kind: 37,
  name: 'water',
  functions: /* wgsl */ `
fn swellAt(p: vec2f, t: f32, s: f32) -> vec2f {
  var o = vec2f(0.0);
${WAVES.slice(0, SWELL).map((w) => `  o += vec2f(${f(w.x)}, ${f(w.y)}) * cos(${angleAt(w)}) * ${f(w.weight)};`).join('\n')}
  return o;
}
// The light through the surface: each wave is a lens, and where together they focus (the
// determinant of the light's map nears zero) the light gathers in a line.
fn causticAt(p: vec2f, t: f32, s: f32) -> f32 {
  var xx = 0.0;
  var xy = 0.0;
  var yy = 0.0;
  var c = 0.0;
${WAVES.map((w) => `  c = sin(${angleAt(w)}) * ${f(w.weight * FOCUS)};
  xx += ${f(w.x * w.x)} * c;
  xy += ${f(w.x * w.y)} * c;
  yy += ${f(w.y * w.y)} * c;`).join('\n')}
  let fold = (1.0 - xx) * (1.0 - yy) - xy * xy;
  return clamp(0.24 / (abs(fold) + 0.18) - 0.24, 0.0, 1.2);
}`,
  offset: {
    whole: true, // a swell bends the picture, it does not split its colours
    wgsl: /* wgsl */ `
      o += swellAt(p, it.p.y, it.p.w) * it.p.x * edgeF(p, it.r, ${SOFT}.0);`,
    js(x, y, d, b, out) {
      const k = d[b + 8] * edge(x, y, d[b + 4], d[b + 5], d[b + 6], d[b + 7], SOFT);
      if (k === 0) return;
      swell(x, y, d[b + 9], d[b + 11], TMP);
      out.x += TMP.x * k;
      out.y += TMP.y * k;
    },
  },
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r) || u.wipe.x > 0.5) { continue; }
      let wet = causticAt(p, it.p.y, it.p.w) * it.p.z;
      // Light falls on what is there: it lifts the picture, and a dark bottom takes less of it.
      // (On the picture itself: daylight has no scan lines.)
      base = base * (1.0 + wet * 0.55) + it.q.rgb * wet * (0.07 + 0.4 * luma(base));`,
  },
});

/** Its offset as the mapper computes it (for tests). */
export const waterShift = (x, y, rect, px, time, scale = 1, out = { x: 0, y: 0 }) => {
  const k = px * edge(x, y, rect[0], rect[1], rect[2], rect[3], SOFT);
  swell(x, y, time, scale, out);
  out.x *= k;
  out.y *= k;
  return out;
};
