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
        let vn = u32(it.p.y + 0.5);
        let vtop = vesselTop(u32(u.misc.w + 0.5) + u32(it.p.x + 0.5) / 64u, vn, (p.x - it.r.x) / it.r.z);
        vlean = vtop.y * it.p.y / it.r.z;
        vdepth = (p.y - vtop.x) / sqrt(1.0 + vlean * vlean);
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
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r) || u.wipe.x > 0.5) { continue; }
      let jt = it.q.w;
      let jdrop = p.y - it.r.y;
      // In the air: it narrows as it speeds up, sways a little, and is round.
      let jtip = clamp((p.y - it.p.z + it.p.w * 1.7) / (it.p.w * 1.7), 0.0, 1.0);
      let jround = 1.0 - jtip * jtip;
      let jtail = smoothstep(it.p.y - 1.0, it.p.y + 34.0, p.y + 34.0 * step(it.p.y, 0.5 + it.r.y));
      let jw = it.p.w * (0.58 + 0.42 / sqrt(1.0 + jdrop / 22.0)) * sqrt(jround) * sqrt(jtail) * (1.0 + 0.07 * sin(jdrop * 0.16 - jt * 31.0));
      let jx = p.x - it.p.x - sin(jdrop * 0.045 - jt * 8.0) * 0.9;
      let jair = step(p.y, it.h.y + 2.0) * clamp((jw - abs(jx)) * u.misc.z + 0.5, 0.0, 1.0) * step(0.4, jw);
      let jn = clamp(jx / max(jw, 0.5), -1.0, 1.0);
      let jskin = it.q.rgb * (0.78 + 0.34 * sqrt(1.0 - jn * jn)) + vec3f(0.5) * exp(-pow((jn + 0.42) / 0.2, 2.0));
      base = mix(base, jskin, jair);
      // Under the surface: a plume with soft, curling sides, down to its own layer.
      let jsunk = p.y - it.h.y;
      let jdeep = max(it.h.z - it.h.y, 1.0);
      if (jsunk > -2.0 && jsunk < jdeep + 7.0 && it.p.z > it.h.y && it.p.y < it.h.z) {
        let jcurl = sin(jsunk * 0.21 - jt * 13.0 + sign(jx) * 1.3) * 1.6 + sin(jsunk * 0.37 - jt * 19.0) * 0.9;
        let jpw = it.p.w * (0.95 + 0.5 * jsunk / jdeep) + jcurl * smoothstep(0.0, 10.0, jsunk);
        // Once its own layer has come up to the surface there is nothing left to sink through.
        let jthrough = smoothstep(3.0, 14.0, jdeep);
        // It melts into its own layer, which has the same colour: no edge where it ends.
        let jmelt = 1.0 - smoothstep(jdeep, jdeep + 7.0, jsunk);
        let jreach = jmelt * smoothstep(it.p.y - 4.0, it.p.y + 12.0, p.y) * (1.0 - smoothstep(it.p.z - 8.0, it.p.z + 2.0, p.y));
        base = mix(base, it.q.rgb * (1.08 + 0.08 * exp(-jsunk / 9.0)), clamp((jpw - abs(jx)) / 2.6 + 0.5, 0.0, 1.0) * jreach * jthrough * 0.94);
      }
      // Where it lands, drops leap off the surface and fall back.
      if (it.h.w > 0.0 && abs(p.x - it.p.x) < 78.0 && p.y < it.h.y + 5.0) {
        for (var k = 0u; k < 9u; k++) {
          let kf = f32(k);
          let jbeat = it.h.w * 2.3 + kf * 0.37;
          let jseed = k * 31u + u32(floor(jbeat)) * 7u;
          let ja = fract(jbeat) / 2.3;
          // The first drops leap with the first blow, the last before the stream ends.
          if (floor(jbeat) < 1.0 && kf * 0.37 > 1.0) { continue; }
          let jside = select(-1.0, 1.0, (k & 1u) == 0u);
          let jv = vec2f(jside * (40.0 + 130.0 * hash01(jseed)), -(120.0 + 150.0 * hash01(jseed + 3u)));
          let jp = vec2f(it.p.x + jside * it.p.w, it.h.y) + jv * ja + vec2f(0.0, 520.0 * ja * ja);
          let jr = (1.5 + 2.1 * hash01(jseed + 5u)) * (1.0 - ja * 0.9);
          let jd = length(p - jp) - jr;
          let jshow = clamp(0.5 - jd * u.misc.z, 0.0, 1.0) * step(jp.y, it.h.y + 3.0) * step(it.p.y, it.h.y);
          base = mix(base, it.q.rgb * 1.08 + vec3f(0.35) * exp(-pow(length(p - jp + vec2f(0.6, 0.7)) / max(jr * 0.45, 0.3), 2.0)), jshow);
        }
      }`,
  },
});
