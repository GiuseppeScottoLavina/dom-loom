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

// One endpoint at a point of its box (uv): the texel (rgba) and how much it is the shape
// (returned in place of the alpha, which overBg does not use past a box). Past the box:
// the background, not the shape.
struct OrganicTap { rgba: vec4f, a: f32 }
fn organicTap(box: vec4f, uv: vec2f, ghostSide: bool, bg: vec4f) -> OrganicTap {
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return OrganicTap(bg, 0.0); }
  let inset = 0.5 / max(box.zw, vec2f(1.0));
  let at = box.xy + clamp(uv, inset, 1.0 - inset) * box.zw;
  var c: vec4f;
  if (ghostSide) { c = organicGhostAt(at); } else { c = organicLiveAt(at); }
  return OrganicTap(c, organicCover(c, bg));
}

// A matched shape in its own box, with both pictures sampled at corresponding places:
// the whole shapes' centres and spreads align them. x: old box uv, y: new box uv, for one
// fragment of the pair rect. (Refining that row by row stepped the silhouette and pushed
// bars out of it wherever one shape had a row the other had not.)
fn organicAlign(uv: vec2f, base: u32, t: f32) -> vec4f {
  let global = items[base];
  let x = organicAxis(uv.x, global.h, t);
  let y = organicAxis(uv.y, global.r, t);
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
    // Past its box an endpoint shows only background: a clamped coordinate would repeat the
    // box's edge outward as a bar.
    let ea = organicTap(it.p, m.xy, true, bgA);
    let eb = organicTap(it.q, m.zw, false, bgB);
    let ca = ea.a;
    let cb = eb.a;
    var fa = ca;
    var fb = cb;
    // The flow takes the colour of the fullest tap of each shape: its fill, not an average
    // of fill and edge, which would show rings.
    var colA = vec4f(overBg(ea.rgba), ca);
    var colB = vec4f(overBg(eb.rgba), cb);
    var opaqueA = ea.rgba.a;
    var opaqueB = eb.rgba.a;
    // Twelve taps on a golden-angle disc, 9% of the box out.
    for (var k = 1u; k <= 12u; k++) {
      let r = 0.09 * sqrt(f32(k) / 12.0);
      let a = f32(k) * 2.39996323;
      let o = r * vec2f(cos(a), sin(a));
      let ta = organicTap(it.p, m.xy + o, true, bgA);
      let tb = organicTap(it.q, m.zw + o, false, bgB);
      fa += ta.a;
      fb += tb.a;
      if (ta.a > colA.a) { colA = vec4f(overBg(ta.rgba), ta.a); opaqueA = ta.rgba.a; }
      if (tb.a > colB.a) { colB = vec4f(overBg(tb.rgba), tb.a); opaqueB = tb.rgba.a; }
    }
    fa /= 13.0;
    fb /= 13.0;
    let field = mix(fa, fb, t);
    let liquid = smoothstep(0.32, 0.6, field);
    // The exact pictures only near both ends: halfway a faint copy of the new shape would show
    // its straight edges through the flow.
    let liquidShare = 1.0 - (1.0 - w) * (1.0 - w) * (1.0 - w);
    let alpha = mix(mix(ca, cb, t), liquid, liquidShare);
    // Where only one shape is, its colour fills the flow.
    let flowA = select(colB.rgb, colA.rgb, colA.a > 1e-3);
    let flowB = select(colA.rgb, colB.rgb, colB.a > 1e-3);
    let exact = mix(overBg(ea.rgba), overBg(eb.rgba), t);
    let rgb = mix(exact, mix(flowA, flowB, t), liquidShare);
    let rim = 4.0 * alpha * (1.0 - alpha) * w;
    *light += u.holo.rgb * rim * 0.6;
    // As opaque as the colours it is made of; how much of the pixel it covers is in w.
    let flowing = mix(select(opaqueB, opaqueA, colA.a > 1e-3), select(opaqueA, opaqueB, colB.a > 1e-3), t);
    shownAlpha = mix(mix(ea.rgba.a, eb.rgba.a, t), flowing, liquidShare);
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
    // Near the shape's edge its place takes the background just around it, the least covered
    // of eight taps 4 and 7 px out: the shape's glow is there, and the box's sides are darker,
    // which would leave a dark outline. Deep inside, the taps are on the shape too: there
    // the rows rebuilt from the box's sides fill it.
    var ring = vec4f(0.0);
    var least = 2.0;
    for (var j = 0u; j < 8u; j++) {
      let angle = f32(j) * 0.78539816;
      let q = p + select(4.0, 7.0, (j & 1u) == 1u) * vec2f(cos(angle), sin(angle));
      var c: vec4f;
      var cv: f32;
      if (ghostSide) { c = organicGhostAt(q); cv = organicCover(c, items[base].p); }
      else { c = organicLiveAt(q); cv = organicCover(c, items[base].q); }
      if (cv < least) { least = cv; ring = c; }
    }
    let fill = mix(ring, mix(l, r, k), smoothstep(0.1, 0.5, least));
    let filled = smoothstep(0.0, 0.6, cover);
    shownAlpha = mix(shownAlpha, fill.a, filled);
    return mix(col, overBg(fill), filled);
  }
  return col;
}

fn organicCut(p: vec2f, sc: vec4f, s: f32, front: f32, dir: f32, light: ptr<function, vec3f>) -> vec3f {
  let t = clamp(front / (1.0 + u.wipe.z), 0.0, 1.0);
  // Which picture is here, and from where: organicClean is called in one place, at the end. Each
  // call is a copy of all that moves the picture, and the program took twice as long to compile.
  var old = t < 1.0;
  var at = p;
  if (t > 0.0 && t < 1.0) {
    let y = (p.y - sc.y) / sc.w;
    let swell = t * (1.0 - t);
    let edge = t + swell * (0.53 * sin(y * 10.0 + t * 5.0) + 0.19 * cos(y * 23.0 - t * 8.0));
    let d = (s - edge) * sc.z;
    // Sized for a page: over a small region (one insignia) the flow and the rim are gentler.
    let reach = clamp(min(sc.z, sc.w) / 420.0, 0.12, 1.0);
    let rim = exp(-abs(d) / 13.0) * swell * reach;
    // Over a small region (one insignia) the band only swaps the pictures, which are the same
    // around the matched shapes: its rim would cross the box as a band of scanlines and its
    // flow smear the old shape's glow into streaks.
    let flows = smoothstep(0.3, 0.6, reach);
    *light += u.holo.rgb * rim * 1.4 * flows;
    old = d >= 0.0;
    if (old && d <= 70.0) {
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
      let was = textureSampleLevel(ghostTex, samp, uv, 0.0);
      let next = textureSampleLevel(src, samp, (a - vec2f(0.0, u.source.z)) / u.source.xy, 0.0);
      let motion = gradient * luma(next.rgb - was.rgb) / (dot(gradient, gradient) + 0.003);
      let flow = vec2f(-dir * 65.0, sin(y * 17.0 + t * 6.0) * 44.0) * reach;
      at = clamp(p + rim * flows * (flow + 4.0 * motion), sc.xy, sc.xy + sc.zw);
    }
  }
  return organicClean(at, old);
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
