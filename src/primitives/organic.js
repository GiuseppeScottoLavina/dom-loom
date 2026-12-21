import { prepareOrganic, PROFILE_ITEMS } from '../engines/organic.js';
import { definePrimitive } from '../core/primitives.js';
import { U } from '../core/scene.js';

// A rolling boundary with two scales of waves. Only the old image flows;
// the revealed side keeps the live page's normal displacement and input.
export const ORGANIC = definePrimitive({
  kind: 42, name: 'organic',
  cut: {
    pace: 1.7, fn: 'organicCut', matched: 'organicPair', prepare: prepareOrganic,
    wgsl: /* wgsl */ `
// Inverse warp from a blended profile to the two original pictures.
fn organicAxis(p: f32, profile: vec4f, t: f32) -> vec2f {
  if (min(profile.z, profile.w) <= 0.0) { return vec2f(p); }
  let rel = (p - mix(profile.x, profile.y, t)) / mix(profile.z, profile.w, t);
  return profile.xy + rel * profile.zw;
}

// Raw texels of the two pictures, in CSS px of each picture.
fn organicGhostAt(at: vec2f) -> vec4f {
  return textureSampleLevel(ghostTex, samp, at / u.ghost.xy, 0.0);
}
fn organicLiveAt(at: vec2f) -> vec4f {
  return textureSampleLevel(src, samp, (at - vec2f(0.0, u.source.z)) / u.source.xy, 0.0);
}
// How much a texel belongs to the shape rather than its box's background.
fn organicCover(c: vec4f, bg: vec4f) -> f32 {
  let d = c - bg;
  return smoothstep(0.01, 0.25, dot(d, d));
}

// A matched shape in its own box, with both pictures sampled at corresponding places.
// x: old box uv, y: new box uv (from the profiles), for one fragment of the pair rect.
fn organicAlign(uv: vec2f, base: u32, t: f32) -> vec4f {
  let global = items[base];
  var x = organicAxis(uv.x, global.h, t);
  var y = organicAxis(uv.y, global.r, t);
  // Locate the corresponding row and column in each endpoint, even
  // when the entire shape has travelled diagonally.
  let rows = vec2u(clamp(y * 32.0, vec2f(0.0), vec2f(31.0)));
  let cols = vec2u(clamp(x * 32.0, vec2f(0.0), vec2f(31.0)));
  let left = items[base + 1u + rows.x].h;
  let right = items[base + 1u + rows.y].h;
  let top = items[base + 1u + cols.x].r;
  let bottom = items[base + 1u + cols.y].r;
  if (min(left.z, right.w) > 0.0) {
    x = organicAxis(uv.x, vec4f(left.x, right.y, left.z, right.w), t);
  }
  if (min(top.z, bottom.w) > 0.0) {
    y = organicAxis(uv.y, vec4f(top.x, bottom.y, top.z, bottom.w), t);
  }
  return vec4f(x.x, y.x, x.y, y.y);
}

// The matched shapes, drawn over the cut. Each endpoint's coverage is blurred into a
// field; the fields blend and a threshold gives one liquid silhouette whose edge moves
// continuously from the old shape to the new one. At both ends it is the exact picture.
fn organicPair(p: vec2f, light: ptr<function, vec3f>) -> vec4f {
  if (!present(1u << 4u, 0u)) { return vec4f(0.0); }
  let n = u32(u.misc.x);
  var ordinal = 0u;
  for (var i = 0u; i < n; i++) {
    let it = items[i];
    if (u32(it.h.x + 0.5) != 4u) { continue; }
    if (!insideR(p, it.r)) { ordinal++; continue; }
    let uv = (p - it.r.xy) / it.r.zw;
    let base = n + ordinal * ${PROFILE_ITEMS}u;
    let bgA = items[base].p;
    let bgB = items[base].q;
    let t = smoothstep(0.0, 1.0, it.h.y);
    if (t <= 0.0) {
      let c = organicGhostAt(it.p.xy + uv * it.p.zw);
      return vec4f(sampleGhost(it.p.xy + uv * it.p.zw), organicCover(c, bgA));
    }
    if (t >= 1.0) {
      let c = organicLiveAt(it.q.xy + uv * it.q.zw);
      return vec4f(sampleSrc(it.q.xy + uv * it.q.zw), organicCover(c, bgB));
    }
    let w = sin(3.14159265 * t);
    // The silhouette sways a little as it flows.
    let sway = 0.022 * w * vec2f(sin(uv.y * 7.0 + t * 6.0), cos(uv.x * 6.0 - t * 5.0));
    let m = organicAlign(clamp(uv + sway, vec2f(0.0), vec2f(1.0)), base, t);
    let insetA = 0.5 / max(it.p.zw, vec2f(1.0));
    let insetB = 0.5 / max(it.q.zw, vec2f(1.0));
    let ua = clamp(m.xy, insetA, 1.0 - insetA);
    let ub = clamp(m.zw, insetB, 1.0 - insetB);
    let ea = organicGhostAt(it.p.xy + ua * it.p.zw);
    let eb = organicLiveAt(it.q.xy + ub * it.q.zw);
    let ca = organicCover(ea, bgA);
    let cb = organicCover(eb, bgB);
    var fa = ca;
    var fb = cb;
    var colA = overBg(ea) * ca;
    var colB = overBg(eb) * cb;
    // Twelve taps on a golden-angle disc, 7% of the box across.
    for (var k = 1u; k <= 12u; k++) {
      let r = 0.09 * sqrt(f32(k) / 12.0);
      let a = f32(k) * 2.39996323;
      let o = r * vec2f(cos(a), sin(a));
      let ta = organicGhostAt(it.p.xy + clamp(ua + o, insetA, 1.0 - insetA) * it.p.zw);
      let tb = organicLiveAt(it.q.xy + clamp(ub + o, insetB, 1.0 - insetB) * it.q.zw);
      let wa = organicCover(ta, bgA);
      let wb = organicCover(tb, bgB);
      fa += wa;
      fb += wb;
      colA += overBg(ta) * wa;
      colB += overBg(tb) * wb;
    }
    fa /= 13.0;
    fb /= 13.0;
    let field = mix(fa, fb, t);
    let liquid = smoothstep(0.32, 0.6, field);
    let alpha = mix(mix(ca, cb, t), liquid, w);
    // Where only one shape is, its colour fills the flow; where neither is yet,
    // the neighbourhood's colour does.
    // In the flow the colour is the neighbourhood's (no traces of either outline);
    // toward both ends it returns to the exact pictures.
    let avgA = colA / max(fa * 13.0, 1e-3);
    let avgB = colB / max(fb * 13.0, 1e-3);
    let flowA = select(avgB, avgA, fa > 1e-3);
    let flowB = select(avgA, avgB, fb > 1e-3);
    let exact = mix(overBg(ea), overBg(eb), t);
    let rgb = mix(exact, mix(flowA, flowB, t), w);
    let rim = 4.0 * alpha * (1.0 - alpha) * w;
    *light += u.holo.rgb * rim * 0.6;
    shownAlpha = max(shownAlpha, alpha);
    return vec4f(rgb, alpha);
  }
  return vec4f(0.0);
}

// While a pair is in flight its shapes leave both pictures: inside each endpoint's box
// the background is rebuilt row by row from just outside the box's sides.
fn organicClean(p: vec2f, ghostSide: bool) -> vec3f {
  var col: vec3f;
  if (ghostSide) { col = sampleGhost(p); } else { col = livePicture(p); }
  if (!present(1u << 4u, 0u)) { return col; }
  let n = u32(u.misc.x);
  var ordinal = 0u;
  for (var i = 0u; i < n; i++) {
    let it = items[i];
    if (u32(it.h.x + 0.5) != 4u) { continue; }
    let base = n + ordinal * ${PROFILE_ITEMS}u;
    ordinal++;
    if (it.h.y >= 0.999) { continue; }
    var box = it.q;
    if (ghostSide) { box = it.p; }
    if (!insideR(p, box)) { continue; }
    let k = (p.x - box.x) / box.z;
    // The shape's antialiased edge counts too: take the most covered of five taps.
    var cover = 0.0;
    var l: vec4f; var r: vec4f;
    for (var j = 0u; j < 5u; j++) {
      let o = select(vec2f(0.0), 1.5 * vec2f(cos(f32(j) * 1.5708), sin(f32(j) * 1.5708)), j > 0u);
      if (ghostSide) { cover = max(cover, organicCover(organicGhostAt(p + o), items[base].p)); }
      else { cover = max(cover, organicCover(organicLiveAt(p + o), items[base].q)); }
    }
    if (ghostSide) {
      l = organicGhostAt(vec2f(box.x - 3.0, p.y));
      r = organicGhostAt(vec2f(box.x + box.z + 3.0, p.y));
    } else {
      l = organicLiveAt(vec2f(box.x - 3.0, p.y));
      r = organicLiveAt(vec2f(box.x + box.z + 3.0, p.y));
    }
    return mix(col, overBg(mix(l, r, k)), smoothstep(0.0, 0.6, cover));
  }
  return col;
}

fn organicCut(p: vec2f, sc: vec4f, s: f32, front: f32, dir: f32, light: ptr<function, vec3f>) -> vec3f {
  let t = clamp(front / (1.0 + u.wipe.z), 0.0, 1.0);
  if (t <= 0.0) { return organicClean(p, true); }
  if (t >= 1.0) { return organicClean(p, false); }
  let y = (p.y - sc.y) / sc.w;
  let swell = t * (1.0 - t);
  let edge = t + swell * (0.53 * sin(y * 10.0 + t * 5.0) + 0.19 * cos(y * 23.0 - t * 8.0));
  let d = (s - edge) * sc.z;
  // Sized for a page: over a small region (one insignia) the flow and the rim are gentler.
  let reach = clamp(min(sc.z, sc.w) / 420.0, 0.12, 1.0);
  let rim = exp(-abs(d) / 13.0) * swell * reach;
  *light += u.holo.rgb * rim * 1.4;
  if (d < 0.0) { return organicClean(p, false); }
  if (d > 70.0) { return organicClean(p, true); }
  // Estimate local motion from the old luminance gradient and the change
  // in brightness. Bound the correction in low-contrast areas.
  let a = clamp(p, sc.xy, sc.xy + sc.zw);
  let uv = a / u.ghost.xy;
  let h = vec2f(2.0, 0.0) / u.ghost.xy;
  let v = vec2f(0.0, 2.0) / u.ghost.xy;
  let gx = luma(textureSampleLevel(ghostTex, samp, uv + h, 0.0).rgb -
                textureSampleLevel(ghostTex, samp, uv - h, 0.0).rgb);
  let gy = luma(textureSampleLevel(ghostTex, samp, uv + v, 0.0).rgb -
                textureSampleLevel(ghostTex, samp, uv - v, 0.0).rgb);
  let gradient = vec2f(gx, gy) * 0.25;
  let old = textureSampleLevel(ghostTex, samp, uv, 0.0);
  let next = textureSampleLevel(src, samp, (a - vec2f(0.0, u.source.z)) / u.source.xy, 0.0);
  let motion = gradient * luma(next.rgb - old.rgb) / (dot(gradient, gradient) + 0.003);
  let flow = vec2f(-dir * 65.0, sin(y * 17.0 + t * 6.0) * 44.0) * reach;
  let q = clamp(p + rim * (flow + 4.0 * motion), sc.xy, sc.xy + sc.zw);
  return organicClean(q, true);
}`,
    js(x, y, sc, s, front, dir, u) {
      if (front <= 0) return null;
      const t = front / (1 + u[U.wipeBand]);
      if (t >= 1) return;
      const v = (y - sc[1]) / sc[3];
      const edge = t + t * (1 - t) * (.53 * Math.sin(v * 10 + t * 5) + .19 * Math.cos(v * 23 - t * 8));
      if (s >= edge) return null;
    },
  },
});
