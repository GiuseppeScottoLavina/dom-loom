import { definePrimitive } from '../core/primitives.js';
import { edge } from '../core/math.js';

// h.y selects a ping of light (0), heat (1), ink (2), a hologram projected (3) or a heat field
// along a bar (4). h.z: heat's clock, in seconds. p carries the point, radius and intensity. q
// carries RGB.
//
// A hologram (3) is drawn over its element: p carries how much of its structures (lines in the
// holo colour) and of its labels (white, grey and red) shows, and the shift of the structures'
// plane in px (the labels' plane is twice as high); q the element's background colour and how
// much the planes still glow; h.w how high they float, 0..1 (closer to the eye, they are larger).
//
// A ping (0) carries the element's centre, the distance at which its light falls to a quarter and
// how bright it is in p; its RGB and half width in q; its half height in h.z and how much the
// element itself shines in h.w.
//
// A heat field (4) comes as HEAT_ITEMS items over the same area: the bar, widened by HEAT_SIDE
// on each side, HEAT_TOP above and HEAT_BOTTOM below. Item k carries the temperatures at
// samples 7k to 7k + 7 of HEAT_N along the bar in p and q, and 7k in h.w. A temperature of 1
// is a hard hit; heat adds up to 2.
export const HEAT_N = 43;
export const HEAT_ITEMS = 6;
export const HEAT_SIDE = 30;
export const HEAT_TOP = 120;
export const HEAT_BOTTOM = 30;

/** How much of the heat at a point (in radii from the hot spot) reaches it: a plume that rises. */
function heatPlume(u, v) {
  return Math.exp(-u * u * 2.2) * Math.exp(-(Math.max(v, 0) ** 2) * 9 + Math.min(v, 0) * 1.5);
}

/** The heat field's haze at a point, for the item that covers it, or 0 (twin of heatHazeAt). */
function heatHazeAt(x, y, d, b) {
  const bx = d[b + 4] + HEAT_SIDE, by = d[b + 5] + HEAT_TOP, bw = d[b + 6] - 2 * HEAT_SIDE;
  const f = Math.min(Math.max((x - bx) / Math.max(bw, 1) * (HEAT_N - 1), 0), HEAT_N - 1);
  const from = d[b + 3];
  if (f < from || (f >= from + 7 && from + 7 < HEAT_N - 1)) return 0;
  const k = Math.min(Math.max(f - from, 0), 6.999), i = Math.floor(k);
  const s = [d[b + 8], d[b + 9], d[b + 10], d[b + 11], d[b + 12], d[b + 13], d[b + 14], d[b + 15]];
  const out = Math.max(bx - x, x - bx - bw, 0);
  const T = Math.min(s[i] + (s[i + 1] - s[i]) * (k - i), 1.4) * Math.exp(-out * out / 300);
  const above = by - y;
  const t = Math.min(Math.max((above + 6) / 10, 0), 1);
  const rise = t * t * (3 - 2 * t) * Math.exp(-Math.max(above, 0) / (26 + 36 * T));
  return T * .75 * rise * edge(x, y, d[b + 4], d[b + 5], d[b + 6], d[b + 7], 12);
}

export const MATERIAL = definePrimitive({
  kind: 44, name: 'material',
  functions: /* wgsl */ `
fn heatPlume(v: vec2f) -> f32 {
  return exp(-v.x * v.x * 2.2) * exp(-max(v.y, 0.0) * max(v.y, 0.0) * 9.0 + min(v.y, 0.0) * 1.5);
}
const HEAT_N: f32 = ${HEAT_N}.0;
fn heatBar(r: vec4f) -> vec4f {
  return vec4f(r.x + ${HEAT_SIDE}.0, r.y + ${HEAT_TOP}.0, r.z - ${2 * HEAT_SIDE}.0, r.w - ${HEAT_TOP + HEAT_BOTTOM}.0);
}
fn heatIndex(p: vec2f, b: vec4f) -> f32 {
  return clamp((p.x - b.x) / max(b.z, 1.0) * (HEAT_N - 1.0), 0.0, HEAT_N - 1.0);
}
fn heatOwns(it: Item, f: f32) -> bool {
  return f >= it.h.w && (f < it.h.w + 7.0 || it.h.w + 7.0 >= HEAT_N - 1.0);
}
fn heatAt(it: Item, f: f32) -> f32 {
  var s = array<f32, 8>(it.p.x, it.p.y, it.p.z, it.p.w, it.q.x, it.q.y, it.q.z, it.q.w);
  let k = clamp(f - it.h.w, 0.0, 6.999);
  let i = u32(k);
  return mix(s[i], s[i + 1u], k - f32(i));
}
// Incandescence: a dull red, then orange and yellow, white at its hottest.
fn heatColour(T: f32) -> vec3f {
  return vec3f(smoothstep(0.02, 0.4, T), 0.85 * smoothstep(0.3, 0.95, T), smoothstep(0.85, 1.5, T));
}
fn heatHazeAt(p: vec2f, it: Item) -> f32 {
  let b = heatBar(it.r);
  let f = heatIndex(p, b);
  if (!heatOwns(it, f)) { return 0.0; }
  let out = max(max(b.x - p.x, p.x - b.x - b.z), 0.0);
  let T = min(heatAt(it, f), 1.4) * exp(-out * out / 300.0);
  let above = b.y - p.y;
  let rise = smoothstep(-6.0, 4.0, above) * exp(-max(above, 0.0) / (26.0 + 36.0 * T));
  return T * 0.75 * rise * edgeF(p, it.r, 12.0);
}
// A hologram's planes, by colour over the floor f: x, how much of the pixel is a structure (a
// line in the holo colour: red weaker than green and blue, green about as strong as blue); y, a
// label (white, grey, or red). The grid, bluer than it is green, stays on the floor. By hue
// rather than brightness, so the faint edges of thin lines go with their line.
fn holoPlanes(c: vec3f, f: vec3f) -> vec2f {
  let d = max(c - f, vec3f(0.0));
  let lift = max(max(d.r, d.g), d.b);
  if (lift < 0.02) { return vec2f(0.0); }
  let red = d.r / max(max(d.g, d.b), 0.01);
  let green = d.g / max(d.b, 0.01);
  let line = (1.0 - smoothstep(0.62, 0.75, red)) * smoothstep(0.8, 0.9, green) * smoothstep(0.03, 0.1, lift);
  let label = smoothstep(0.66, 0.8, red) * smoothstep(0.04, 0.12, lift);
  return vec2f(line, label);
}
// What is under a line, a mark or a label at p: the darkest of the picture 3 and 7 px around it.
fn holoUnder(p: vec2f) -> vec4f {
  var under = srcAt(p + vec2f(3.0, 0.0));
  for (var i = 1; i < 8; i++) {
    let a = f32(i) * 1.5708 + select(0.0, 0.7854, i >= 4);
    let c = srcAt(p + select(3.0, 7.0, i >= 4) * vec2f(cos(a), sin(a)));
    if (luma(overBg(c)) < luma(overBg(under))) { under = c; }
  }
  return vec4f(overBg(under), under.a);
}`,
  offset: {
    whole: true,
    wgsl: /* wgsl */ `
      if (it.h.y == 1.0) {
        // Heat haze: the air over the hot spot shimmers, more above it than below.
        let v = (p - it.p.xy) / it.p.z;
        let a = heatPlume(v) * it.p.w * edgeF(p, it.r, 10.0);
        let t = it.h.z;
        o.x += (sin(p.y * 0.31 + t * 7.0) + 0.5 * sin(p.y * 0.17 - t * 4.3 + p.x * 0.04)) * a * 2.2;
        o.y += sin(p.x * 0.19 + t * 5.1) * a * 0.9;
      } else if (it.h.y == 4.0) {
        // The air over a hot bar shimmers where the bar is hot.
        let a = heatHazeAt(p, it);
        let t = it.h.z;
        o.x += (sin(p.y * 0.31 + t * 7.0) + 0.5 * sin(p.y * 0.17 - t * 4.3 + p.x * 0.04)) * a * 2.2;
        o.y += sin(p.x * 0.19 + t * 5.1) * a * 0.9;
      }`,
    js(x, y, d, b, out) {
      const mode = d[b + 1];
      if (mode === 4) {
        const a = heatHazeAt(x, y, d, b), t = d[b + 2];
        out.x += (Math.sin(y * .31 + t * 7) + .5 * Math.sin(y * .17 - t * 4.3 + x * .04)) * a * 2.2;
        out.y += Math.sin(x * .19 + t * 5.1) * a * .9;
        return;
      }
      if (mode !== 1) return;
      const k = edge(x, y, d[b + 4], d[b + 5], d[b + 6], d[b + 7], 10);
      const u = (x - d[b + 8]) / d[b + 10], v = (y - d[b + 9]) / d[b + 10];
      const a = heatPlume(u, v) * d[b + 11] * k, t = d[b + 2];
      out.x += (Math.sin(y * .31 + t * 7) + .5 * Math.sin(y * .17 - t * 4.3 + x * .04)) * a * 2.2;
      out.y += Math.sin(x * .19 + t * 5.1) * a * .9;
    },
  },
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r)) { continue; }
      if (it.h.y == 4.0) {
        // A heat field along a bar: it glows by temperature, the air above it shimmers, and
        // where it is hot it throws sparks.
        let b = heatBar(it.r);
        let f = heatIndex(p, b);
        let t = it.h.z;
        if (heatOwns(it, f)) {
          let out = max(max(b.x - p.x, p.x - b.x - b.z), 0.0);
          let T = heatAt(it, f) * exp(-out * out / 300.0);
          let dy = max(max(b.y - p.y, p.y - b.y - b.w), 0.0);
          let flicker = 0.86 + 0.14 * sin(t * 23.0 + p.x * 0.07) * sin(t * 31.0 - p.x * 0.05);
          // On the bar, and a bloom around it that widens with the heat.
          light += heatColour(T) * exp(-dy * dy / (6.0 + 40.0 * T)) * T * (0.4 + 1.2 * T) * flicker;
          // The air above: bands that climb and sway.
          let above = b.y - p.y;
          let rise = smoothstep(-2.0, 6.0, above) * exp(-max(above, 0.0) / (26.0 + 36.0 * T));
          let bands = 0.5 + 0.5 * sin(p.y * 0.42 + t * 9.0 + sin(p.x * 0.08 + t * 2.0) * 2.0);
          light += vec3f(1.0, 0.42, 0.12) * rise * bands * bands * min(T, 1.4) * 0.14;
        }
        // Each item throws its own sparks, from where along its part of the bar it is hot.
        for (var j = 0u; j < 5u; j++) {
          let seed = u32(it.h.w) * 131u + j * 977u + 17u;
          let period = 0.5 + 0.4 * hash01(seed);
          let phase = t / period + hash01(seed + 7u);
          let cycle = u32(floor(phase));
          let k = fract(phase);
          let draw = seed + cycle * 7919u;
          let fs = it.h.w + hash01(draw) * 7.0;
          let hot = heatAt(it, fs) - 0.45;
          // Fewer sparks as it cools.
          if (hot <= 0.0 || hash01(draw + 2u) > hot * 1.6) { continue; }
          let age = k * period;
          let vel0 = vec2f((hash01(draw + 1u) - 0.5) * 90.0, -(90.0 + hash01(draw + 3u) * 140.0));
          let start = vec2f(b.x + fs / (HEAT_N - 1.0) * b.z, b.y + b.w * 0.5);
          let head = start + vel0 * age + vec2f(0.0, 130.0 * age * age);
          let tail = head - (vel0 + vec2f(0.0, 260.0 * age)) * 0.03;
          let pa = p - tail;
          let ba = head - tail;
          let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.001), 0.0, 1.0);
          let d = length(pa - ba * h);
          light += vec3f(1.0, 0.68, 0.32) * exp(-d * d / 1.1) * (1.0 - k) * (1.0 - k) * min(hot * 2.5, 1.0) * 1.6;
        }
        continue;
      }
      if (it.h.y == 3.0) {
        // A hologram projected: the picture splits by colour into planes. The grid stays on the
        // floor; the structures float above it and the labels higher, both shifted up, then they
        // come down onto the floor. The planes add as light, so once they have landed (shift 0,
        // fully shown) the pixel is the picture again.
        let f = it.q.rgb;
        let shift = it.p.zw;
        let here = base;
        // Each plane, closer to the eye, is larger around the element's centre.
        let centre = it.r.xy + it.r.zw * 0.5;
        let lineAt = srcAt(centre + (p - shift - centre) / (1.0 + 0.04 * it.h.w));
        let labelAt = srcAt(centre + (p - 2.0 * shift - centre) / (1.0 + 0.08 * it.h.w));
        let atLine = overBg(lineAt);
        let atLabel = overBg(labelAt);
        let own = holoPlanes(here, f);
        let line = holoPlanes(atLine, f).x * it.p.x;
        let label = holoPlanes(atLabel, f).y * it.p.y;
        let glow = 1.0 + 0.7 * it.q.w;
        // Where a line or a label was, what is under it: the floor, the grid, a tinted area.
        let lifted = min(own.x + own.y, 1.0);
        var under = vec4f(here, shownAlpha);
        if (lifted > 0.0) { under = holoUnder(p); }
        shownAlpha = max(mix(shownAlpha, under.a, lifted), max(lineAt.a * line, labelAt.a * label));
        base = mix(here, under.rgb, lifted)
          + (atLine - f) * line * glow
          + (atLabel - f) * label * glow;
        // While they float, the planes give off a little of their light.
        light += u.holo.rgb * (line + label) * it.q.w * 0.12;
        continue;
      }
      if (it.h.y == 0.0) {
        // A ping: the element flares like a lamp set on the panel, and its light rakes across
        // what is shown around it. Edges that face it catch the light, edges turned away fall
        // into shadow, so labels and frames stand out in relief; it all fades with the distance.
        let c = it.p.xy;
        let half = vec2f(it.q.w, it.h.z);
        let round = min(half.y, 10.0);
        let qd = abs(p - c) - half + round;
        let out = length(max(qd, vec2f(0.0))) - round;
        let gap = max(out, 0.0);
        let away = p - (c + clamp(p - c, -half, half));
        let dir = away / max(length(away), 0.001);
        let e = 1.5;
        let gx = luma(peekSrc(p + vec2f(e, 0.0))) - luma(peekSrc(p - vec2f(e, 0.0)));
        let gy = luma(peekSrc(p + vec2f(0.0, e))) - luma(peekSrc(p - vec2f(0.0, e)));
        // Brightness that rises away from the lamp: an edge that faces it.
        let facing = dot(vec2f(gx, gy), dir);
        let reach = gap / it.p.z;
        let fall = 1.0 / ((1.0 + reach * reach) * (1.0 + reach * reach));
        let power = it.p.w * fall;
        let lit = luma(base);
        light += it.q.rgb * power * (0.04 + 0.55 * lit + 5.5 * max(facing, 0.0));
        base *= 1.0 - clamp(power * 3.0 * max(-facing, 0.0), 0.0, 0.8);
        // The lamp itself: its face lights up and a halo hugs it.
        light += it.q.rgb * it.h.w * (exp(-gap / 12.0) * 0.75 + select(0.0, 0.3 + 0.8 * lit, out < 0.0));
        continue;
      }
      let v = (p - it.p.xy) / it.p.z;
      let power = it.p.w * edgeF(p, it.r, 5.0);
      let dist = dot(v, v);
      if (it.h.y == 1.0) {
        // The hot spot, flattened along what burns: white at its hottest, then yellow, orange
        // and a dull red as it cools. Soot darkens what it touched and goes with the heat.
        let T = power;
        let w = vec2f(v.x, v.y * 2.6);
        let spot = dot(w, w);
        let col = vec3f(1.0, 0.25 + 0.75 * smoothstep(0.35, 0.95, T), 0.08 + 0.9 * smoothstep(0.7, 1.0, T));
        let t = it.h.z;
        // The ember breathes like a flame: two beating waves.
        let flicker = 0.84 + 0.16 * sin(t * 23.0 + p.x * 0.05) * sin(t * 31.0 - p.y * 0.07);
        light += col * exp(-spot * 3.0) * (0.35 + 1.4 * T) * T * flicker;
        // The air over it: faint bands that climb and sway as the heat rises.
        let bands = 0.5 + 0.5 * sin(p.y * 0.42 + t * 9.0 + sin(p.x * 0.08 + t * 2.0) * 2.0);
        light += vec3f(1.0, 0.45, 0.15) * heatPlume(v) * (0.03 + 0.13 * bands * bands) * T;
        base *= 1.0 - exp(-spot * 1.4) * T * (1.0 - T) * 0.9;
      } else if (it.h.y == 2.0) {
        let cell = vec2u(max(p, vec2f(0.0)));
        let fibre = hash01((cell.x / 3u) * 173u + cell.y * 7937u);
        let wet = power * (1.0 - smoothstep(0.73, 1.0, length(v) + fibre * 0.17));
        base = mix(base, base * it.q.rgb, wet * (0.78 + fibre * 0.22));
      }`,
  },
});
