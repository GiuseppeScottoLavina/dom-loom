import { definePrimitive } from '../core/primitives.js';

/**
 * A layer of liquid in a vessel: everything from its surface down, in one colour. Layers are
 * pushed from the top one down, so each covers what lies under the one above it.
 * r: the vessel's inside; h: corner radius, how much it moves (0: flat colour, as CSS draws it);
 * p: where its surface is in the parts (Scene.extend: a y in px for each column, 16 a part), how
 * many columns, its highest and its lowest point (y, px); q: rgb.
 * It paints over the page's own layers and moves no content, so there is no input twin.
 */
export const VESSEL = definePrimitive({
  kind: 38,
  name: 'vessel',
  functions: /* wgsl */ `
fn vesselY(first: u32, k: u32) -> f32 {
  let part = items[first + (k >> 4u)];
  let row = (k >> 2u) & 3u;
  var v = part.h;
  if (row == 1u) { v = part.r; } else if (row == 2u) { v = part.p; } else if (row == 3u) { v = part.q; }
  return v[k & 3u];
}
// The surface at x (0..1 across the vessel) and how much it rises from a column to the next.
fn vesselTop(first: u32, n: u32, x: f32) -> vec2f {
  let at = clamp(x, 0.0, 1.0) * f32(n) - 0.5;
  let k = i32(floor(at));
  let t = at - floor(at);
  let last = i32(n) - 1;
  let a = vesselY(first, u32(clamp(k - 1, 0, last)));
  let b = vesselY(first, u32(clamp(k, 0, last)));
  let c = vesselY(first, u32(clamp(k + 1, 0, last)));
  let d = vesselY(first, u32(clamp(k + 2, 0, last)));
  // A cubic B-spline: no corner shows between two columns.
  let s = 1.0 - t;
  return vec2f(
    (a * s * s * s + b * (3.0 * t * t * t - 6.0 * t * t + 4.0) + c * (3.0 * s * s * s - 6.0 * s * s + 4.0) + d * t * t * t) / 6.0,
    (-a * s * s + b * (3.0 * t * t - 4.0 * t) + c * (1.0 + 2.0 * t - 3.0 * t * t) + d * t * t) * 0.5);
}
// How far y is under the surface of a layer, at x px across a vessel this wide, and how much the
// surface leans there.
fn vesselDepth(it: Item, x: f32, y: f32, width: f32) -> vec2f {
  let top = vesselTop(u32(u.misc.w + 0.5) + u32(it.p.x + 0.5) / 64u, u32(it.p.y + 0.5), x / width);
  let lean = top.y * it.p.y / width;
  return vec2f((y - top.x) / sqrt(1.0 + lean * lean), lean);
}`,
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r) || p.y < it.p.z - 1.0 || u.wipe.x > 0.5) { continue; }
      let vhalf = it.r.zw * 0.5;
      let vin = clamp(0.5 - sdBox(p - it.r.xy - vhalf, vhalf, min(it.h.y, min(vhalf.x, vhalf.y))) * u.misc.z, 0.0, 1.0);
      var vdepth = p.y - it.p.w;
      var vlean = 0.0;
      // Under its lowest point a layer is full: only the pixels near the surface look for it.
      if (it.p.y > 0.5 && vdepth < 24.0) {
        let vat = vesselDepth(it, p.x - it.r.x, p.y, it.r.z);
        vdepth = vat.x;
        vlean = vat.y;
      }
      // Lit from the upper left: a bright skin on the surface, a soft glow under it, darker below.
      let vlit = clamp(0.62 - vlean * 1.5, 0.15, 1.3);
      var vtone = it.q.rgb * (1.0 + it.h.z * (0.16 * exp(-max(vdepth, 0.0) / 7.0) - 0.12 * smoothstep(0.0, 90.0, p.y - it.p.z)));
      vtone = mix(vtone, vec3f(1.0), exp(-pow((vdepth - 1.3) / 1.1, 2.0)) * 0.6 * vlit * it.h.z);
      base = mix(base, vtone, clamp(vdepth * u.misc.z + 0.5, 0.0, 1.0) * vin);`,
  },
});

/**
 * A stream that falls into a vessel, sinks through what floats on its own layer, and splashes.
 * r: the box around it, inside the vessel; h: the surface it falls on (y), its own layer's (y),
 * the seconds since it landed (0: not yet); p: x, the y of its tail and of its head, half its
 * width (px); q: rgb, its time (s).
 */
export const POUR = definePrimitive({
  kind: 46,
  name: 'pour',
  functions: /* wgsl */ `
// The stream over the picture at q, a point of the vessel; rim: the y it falls from. drops: how fast
// they leap to the sides (px/s: at least, and by how much more at most), and their size.
fn pourOn(picture: vec3f, it: Item, q: vec2f, rim: f32, drops: vec3f) -> vec3f {
  var tone = picture;
  let tail = it.p.y;
  let head = it.p.z;
  let width = it.p.w;
  let surface = it.h.y;
  let time = it.q.w;
  let fall = q.y - rim;
  // In the air: it narrows as it speeds up, sways a little, and is round.
  let tip = clamp((q.y - head + width * 1.7) / (width * 1.7), 0.0, 1.0);
  let end = smoothstep(tail - 1.0, tail + 34.0, q.y + 34.0 * step(tail, 0.5 + rim));
  let w = width * (0.58 + 0.42 / sqrt(1.0 + fall / 22.0)) * sqrt(1.0 - tip * tip) * sqrt(end) * (1.0 + 0.07 * sin(fall * 0.16 - time * 31.0));
  let x = q.x - it.p.x - sin(fall * 0.045 - time * 8.0) * 0.9;
  let air = step(q.y, surface + 2.0) * clamp((w - abs(x)) * u.misc.z + 0.5, 0.0, 1.0) * step(0.4, w);
  let across = clamp(x / max(w, 0.5), -1.0, 1.0);
  let skin = it.q.rgb * (0.78 + 0.34 * sqrt(1.0 - across * across)) + vec3f(0.5) * exp(-pow((across + 0.42) / 0.2, 2.0));
  tone = mix(tone, skin, air);
  // Under the surface: a plume with soft, curling sides, down to its own layer.
  let sunk = q.y - surface;
  let deep = max(it.h.z - surface, 1.0);
  if (sunk > -2.0 && sunk < deep + 7.0 && head > surface && tail < it.h.z) {
    let curl = sin(sunk * 0.21 - time * 13.0 + sign(x) * 1.3) * 1.6 + sin(sunk * 0.37 - time * 19.0) * 0.9;
    let plume = width * (0.95 + 0.5 * sunk / deep) + curl * smoothstep(0.0, 10.0, sunk);
    // Once its own layer has come up to the surface there is nothing left to sink through.
    let through = smoothstep(3.0, 14.0, deep);
    // It melts into its own layer, which has the same colour: no edge where it ends.
    let melt = 1.0 - smoothstep(deep, deep + 7.0, sunk);
    let there = melt * smoothstep(tail - 4.0, tail + 12.0, q.y) * (1.0 - smoothstep(head - 8.0, head + 2.0, q.y));
    tone = mix(tone, it.q.rgb * (1.08 + 0.08 * exp(-sunk / 9.0)), clamp((plume - abs(x)) / 2.6 + 0.5, 0.0, 1.0) * there * through * 0.94);
  }
  // Where it lands, drops leap off the surface and fall back.
  if (it.h.w > 0.0 && abs(q.x - it.p.x) < 78.0 && q.y < surface + 5.0) {
    for (var k = 0u; k < 9u; k++) {
      let late = f32(k) * 0.37;
      let beat = it.h.w * 2.3 + late;
      let seed = k * 31u + u32(floor(beat)) * 7u;
      let age = fract(beat) / 2.3;
      // The first drops leap with the first blow, the last before the stream ends.
      if (floor(beat) < 1.0 && late > 1.0) { continue; }
      let side = select(-1.0, 1.0, (k & 1u) == 0u);
      let speed = vec2f(side * (drops.x + drops.y * hash01(seed)), -(120.0 + 150.0 * hash01(seed + 3u)));
      let at = vec2f(it.p.x + side * width, surface) + speed * age + vec2f(0.0, 520.0 * age * age);
      let size = drops.z * (1.5 + 2.1 * hash01(seed + 5u)) * (1.0 - age * 0.9);
      let shown = clamp(0.5 - (length(q - at) - size) * u.misc.z, 0.0, 1.0) * step(at.y, surface + 3.0) * step(tail, surface);
      tone = mix(tone, it.q.rgb * 1.08 + vec3f(0.35) * exp(-pow(length(q - at + vec2f(0.6, 0.7)) / max(size * 0.45, 0.3), 2.0)), shown);
    }
  }
  return tone;
}`,
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r) || u.wipe.x > 0.5) { continue; }
      base = pourOn(base, it, p, it.r.y, vec3f(40.0, 130.0, 1.0));`,
  },
});

/** Where a ring (r: the middle of it, its outer radius, how thick it is) can show. */
const around = (d, b) => {
  const [x, y, radius] = [d[b + 4], d[b + 5], d[b + 6] + 1];
  return [x - radius, y - radius, x + radius, y + radius];
};

/**
 * A layer of liquid in a vessel rolled up into a ring: its floor and its rim meet at twelve
 * o'clock, and it fills clockwise. r: the middle of the ring, its outer radius, how thick it is;
 * p and q as in VESSEL, with y the px under the rim, along the middle of the ring; h.z: how much
 * it moves. RING_GLASS goes over all of them.
 */
export const RING_VESSEL = definePrimitive({
  kind: 47,
  name: 'ringVessel',
  functions: /* wgsl */ `
// The point of the vessel at p: the px from the inner edge of the ring, the px under its rim. z: how
// much of the pixel is in the ring.
fn ringPoint(r: vec4f, p: vec2f) -> vec3f {
  // On whole pixels, where the browser paints the box of the ring: it does not shift as it comes to rest.
  let low = floor((r.xy - r.z) * u.misc.z + 0.5) / u.misc.z;
  let high = floor((r.xy + r.z) * u.misc.z + 0.5) / u.misc.z;
  let at = p - (low + high) * 0.5;
  let outer = min(high.x - low.x, high.y - low.y) * 0.5;
  let across = length(at) - outer + r.w;
  let inside = clamp(min(across, r.w - across) * u.misc.z + 0.5, 0.0, 1.0);
  if (inside <= 0.0) { return vec3f(0.0); }
  return vec3f(across, 6.2831853 * (r.z - r.w * 0.5) * (1.0 - fract(angleOf(vec2f(-at.y, at.x)) / 6.2831853 + 1.0)), inside);
}`,
  light: {
    reach: around,
    wgsl: /* wgsl */ `
      let rq = ringPoint(it.r, p);
      if (rq.z <= 0.0 || rq.y < it.p.z - 1.0 || u.wipe.x > 0.5) { continue; }
      var rdepth = rq.y - it.p.w;
      if (it.p.y > 0.5 && rdepth < 90.0) { rdepth = vesselDepth(it, rq.x, rq.y, it.r.w).x; }
      var rtone = it.q.rgb * (1.0 + it.h.z * 0.16 * exp(-max(rdepth, 0.0) / 7.0));
      rtone = mix(rtone, vec3f(1.0), exp(-pow((rdepth - 1.3) / 1.1, 2.0)) * 0.55 * it.h.z * step(0.5, it.p.y));
      base = mix(base, rtone, clamp(rdepth * u.misc.z + 0.5, 0.0, 1.0) * rq.z);`,
  },
});

/** A stream that falls along a ring from twelve o'clock, against the way it fills. r: the ring; the rest as in POUR. */
export const RING_POUR = definePrimitive({
  kind: 48,
  name: 'ringPour',
  light: {
    reach: around,
    wgsl: /* wgsl */ `
      let sq = ringPoint(it.r, p);
      if (sq.z <= 0.0 || u.wipe.x > 0.5) { continue; }
      base = mix(base, pourOn(base, it, sq.xy, 0.0, vec3f(6.0, 34.0, 0.7)), sq.z);`,
  },
});

/**
 * The glass of a ring, over all it holds: darker towards its edges, and lit from the upper left. r:
 * the ring, as in RING_VESSEL. The skin's CSS draws the same shade at rest (vessel.css): a change
 * here goes there too.
 */
export const RING_GLASS = definePrimitive({
  kind: 49,
  name: 'ringGlass',
  light: {
    reach: around,
    wgsl: /* wgsl */ `
      let gq = ringPoint(it.r, p);
      if (gq.z <= 0.0 || u.wipe.x > 0.5) { continue; }
      let gside = clamp(gq.x / it.r.w * 2.0 - 1.0, -1.0, 1.0);
      let glit = smoothstep(-0.3, 0.9, dot((p - it.r.xy) / max(length(p - it.r.xy), 1e-3), vec2f(-0.7071, -0.7071)));
      base *= 1.0 - 0.34 * (1.0 - sqrt(1.0 - gside * gside)) * gq.z;
      base = mix(base, vec3f(1.0), 0.52 * exp(-pow((gside - 0.45) / 0.17, 2.0)) * glit * gq.z);`,
  },
});
