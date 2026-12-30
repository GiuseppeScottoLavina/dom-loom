// The compositor's shader, built from the registered primitives (core/primitives.js).
// The fixed part draws transitions, ghosts and the boot sweep; each primitive adds its
// helpers and its branch. A pass runs only when this frame's scene holds a kind that
// needs it (the `present` mask), so a page at rest with a reticle pays for the reticle.

const HEAD = /* wgsl */ `
struct Uniforms {
  view: vec4f,  // backing w, h, css w, h
  misc: vec4f,  // count, time (s), dpr, where the parts of the items begin
  wipe: vec4f,  // active, front, band, slant
  bg: vec4f,    // rgb
  ghost: vec4f, // css w, h, ready, lit (it has the lights of the frame it was)
  hot: vec4f,   // rgb
  boot: vec4f,  // active (1: hides what is below the line, 2: light only), line y (css px)
  holo: vec4f,  // rgb
  voidc: vec4f, // rgb
  scope: vec4f, // x, y, w, h of a scoped transition (w = 0: the whole stage)
  wipe2: vec4f, // direction, the cut's style (a primitive kind; 0: the blade), how many lights, how many flights
  style: vec4f, // the skin's look: scan lines, chroma, crumble, hatch
  present: vec4f, // the kinds in the scene, as a bit mask, 16 bits a slot: kinds 0..15 in x, .. 48..63 in w
  alpha: vec4f,   // 1: a transparent canvas; the output is premultiplied
  field: vec4f,   // displacement field: cols, rows, active; how many items move the picture
  source: vec4f,  // css w, h of the live picture, and its top (see sampleSrc)
  glide: vec4f,   // the panel's height now (0: at rest), its bottom edge, the height of the live picture, of the old one
}
struct Item { h: vec4f, r: vec4f, p: vec4f, q: vec4f }

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> items: array<Item>;
@group(0) @binding(4) var ghostTex: texture_2d<f32>;
@group(0) @binding(5) var<storage, read> fieldBuf: array<vec2f>;
// The lights, what moves the picture, the flights (GHOST and MORPH items): each a box (x0, y0,
// x1, y1) and an item (core/reach.js).
@group(0) @binding(6) var<storage, read> reach: array<vec4f>;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(corners[i], 0.0, 1.0);
}

// A float holds integers exactly only up to 2^24: the mask comes 16 bits a slot. lo: kinds
// 0..31, hi: kinds 32..63.
fn present(lo: u32, hi: u32) -> bool {
  let a = u32(u.present.x) | (u32(u.present.y) << 16u);
  let b = u32(u.present.z) | (u32(u.present.w) << 16u);
  return ((a & lo) | (b & hi)) != 0u;
}

// Is this kind one of the kinds of a mask (lo: 0..31, hi: 32..63)?
fn isKind(kind: u32, lo: u32, hi: u32) -> bool {
  return ((select(lo, hi, kind > 31u) >> (kind & 31u)) & 1u) != 0u;
}

fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
fn hash01(v: u32) -> f32 { return f32(pcg(v)) / 4294967296.0; }

fn edgeF(p: vec2f, r: vec4f, soft: f32) -> f32 {
  let d = min(min(p.x - r.x, r.x + r.z - p.x), min(p.y - r.y, r.y + r.w - p.y));
  return clamp(d / soft, 0.0, 1.0);
}
fn outside(p: vec2f, box: vec4f) -> bool {
  return p.x < box.x || p.y < box.y || p.x >= box.z || p.y >= box.w;
}
fn insideR(p: vec2f, r: vec4f) -> bool {
  return p.x >= r.x && p.y >= r.y && p.x < r.x + r.z && p.y < r.y + r.w;
}
fn sdBox(p: vec2f, b: vec2f, radius: f32) -> f32 {
  let q = abs(p) - b + vec2f(radius);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}
// The angle of v, as atan2(v.y, v.x), and also where v.x is 0: there Chrome on a Mac gave any angle,
// and a ring whose middle is the middle of a pixel had a line across it.
fn angleOf(v: vec2f) -> f32 { return atan2(v.y, select(v.x, 1e-3, abs(v.x) < 1e-3)); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
// Paint on the picture with coverage a: INK (3) multiplies, so black stays black and paper
// takes the colour; INVERT (4) reverses the picture, ink to paper and paper to ink; any
// other mode lays the colour over.
fn paint(base: vec3f, rgb: vec3f, a: f32, mode: u32) -> vec3f {
  if (mode == 3u) { return base * mix(vec3f(1.0), rgb, a); }
  if (mode == 4u) { return mix(base, vec3f(1.0) - base, a); }
  return mix(base, rgb, a);
}

// The displacement field at the canvas css point p: a bilinear sample of the grid
// (cell centres spread over the canvas), clamped at its edges. Twin: fieldAt in core/math.js.
fn fieldAt(p: vec2f) -> vec2f {
  if (u.field.z < 0.5) { return vec2f(0.0); }
  let cols = u32(u.field.x + 0.5);
  let rows = u32(u.field.y + 0.5);
  let g = clamp(p / u.view.zw * u.field.xy - vec2f(0.5), vec2f(0.0), u.field.xy - vec2f(1.0));
  let c0 = vec2u(floor(g));
  let c1 = min(c0 + vec2u(1u), vec2u(cols - 1u, rows - 1u));
  let f = g - floor(g);
  let a = fieldBuf[c0.y * cols + c0.x];
  let b = fieldBuf[c0.y * cols + c1.x];
  let c = fieldBuf[c1.y * cols + c0.x];
  let d = fieldBuf[c1.y * cols + c1.x];
  let top = a + (b - a) * f.x;
  let bottom = c + (d - c) * f.x;
  return top + (bottom - top) * f.y;
}

// A pixel of a picture, premultiplied. The pictures of an opaque canvas come with their colours
// as they are, whatever their alpha (the host's alphaMode).
fn pixel(c: vec4f) -> vec4f {
  if (u.alpha.x > 0.5) { return c; }
  return vec4f(c.rgb * c.a, c.a);
}
// On an opaque canvas what the page leaves transparent shows the stage's background: a page whose
// own CSS paints no panel, or a stage in a page stage's view, whose picture has no background of
// its own in Chrome's HTML-in-Canvas while the view is in a canvas. A transparent canvas keeps it.
fn overBg(c: vec4f) -> vec3f {
  if (u.alpha.x > 0.5) { return c.rgb; }
  return c.rgb + u.bg.rgb * (1.0 - c.a);
}
// Where there is no picture: the panel, or nothing at all on a transparent canvas.
fn noPicture() -> vec3f { return overBg(vec4f(0.0)); }
// The live picture keeps its own size: just after the stage changes height it can be
// the older picture for a few frames, shown at its scale and empty past its edge.
// On a transparent canvas a pixel is as opaque as the pictures it shows: the live page, the
// old one (a transition, a ghost), or both. Each sample records its alpha here. What changes a
// colour by a share changes this by the same share, and what only looks at the picture (peekSrc)
// leaves it alone: a pixel with more alpha than colour is a black one.
var<private> shownAlpha: f32 = 0.0;
// During a transition, how much of the pixel is the old page (0..1). The lights are drawn
// for the new layout: where the old page still shows, they wait for the cut like the rest.
var<private> oldShare: f32 = 0.0;
// True while a view of the page drawn elsewhere (a zoomed portal) samples it: what happens to
// the page shows there (a press, a ripple), but not the lenses over it, which are the
// pointer's own and would magnify twice.
var<private> plainView: bool = false;
// source.z: where its top is drawn. Not 0 only for a page's toasts that lost one: they stand on
// the bottom of the viewport, so the older, taller picture stays at the bottom.
fn srcAt(at: vec2f) -> vec4f {
  let p = vec2f(at.x, at.y - u.source.z);
  if (p.x > u.source.x + 0.5 || p.y > u.source.y + 0.5) { return vec4f(0.0); }
  return pixel(textureSampleLevel(src, samp, p / u.source.xy, 0.0));
}
fn sampleSrc(at: vec2f) -> vec3f {
  let c = srcAt(at);
  shownAlpha = max(shownAlpha, c.a);
  return overBg(c);
}
// The live picture at a point near the one that is drawn, to measure it (a slope, an edge).
fn peekSrc(at: vec2f) -> vec3f { return overBg(srcAt(at)); }
// Red, green and blue taken apart, each at its own place.
fn splitSrc(red: vec2f, green: vec2f, blue: vec2f) -> vec3f {
  let r = srcAt(red);
  let g = srcAt(green);
  let b = srcAt(blue);
  shownAlpha = max(shownAlpha, max((r.a + g.a + b.a) / 3.0, max(max(r.r, g.g), b.b)));
  return vec3f(overBg(r).r, overBg(g).g, overBg(b).b);
}
fn ghostAt(p: vec2f) -> vec4f {
  if (u.ghost.z < 0.5 || p.x > u.ghost.x + 0.5 || p.y > u.ghost.y + 0.5) { return vec4f(0.0); }
  return pixel(textureSampleLevel(ghostTex, samp, p / u.ghost.xy, 0.0));
}
fn sampleGhost(p: vec2f) -> vec3f {
  let c = ghostAt(p);
  shownAlpha = max(shownAlpha, c.a);
  return overBg(c);
}
// While the panel follows its content (u.glide.x: how tall it is now) neither picture is that
// tall. The bottom edge of each is drawn where the panel ends now; above it a picture that is
// too tall is covered, and one that is too short goes on with its last row of empty panel.
fn glided(p: vec2f, height: f32) -> vec2f {
  let edge = u.glide.y;
  if (edge <= 0.0 || height <= 0.0) { return p; }
  if (p.y >= u.glide.x - edge) { return vec2f(p.x, p.y - u.glide.x + height); }
  return vec2f(p.x, min(p.y, height - edge - 0.5));
}
// The old page at p of the panel (sampleGhost: at p of its own picture).
fn oldPage(p: vec2f) -> vec3f { return sampleGhost(glided(p, u.glide.w)); }
fn oldAt(p: vec2f) -> vec4f { return ghostAt(glided(p, u.glide.w)); }
`;

const CORE = /* wgsl */ `
// The live picture at p, displaced, with a chromatic split along the deformation.
fn livePicture(p: vec2f) -> vec3f {
  // The bottom edge of a panel that changes height moves with it alone.
  if (!present(SPATIAL, SPATIAL_HI) || (u.glide.y > 0.0 && p.y >= u.glide.x - u.glide.y)) { return sampleSrc(glided(p, u.glide.z)); }
  let both = offsetsAt(p);
  let raw = p + both.xy;
  // Content moved in from beyond the edges is empty space (twin of mapThrough).
  if (raw.x < -0.5 || raw.y < -0.5 || raw.x > u.view.z + 0.5 || raw.y > u.view.w + 0.5) { return u.voidc.rgb; }
  var sp = clamp(raw, vec2f(0.0), u.view.zw);
  if (u.glide.y > 0.0) { sp.y = min(sp.y, u.glide.z - u.glide.y - 0.5); }
  let warp = both.zw;
  let mag = length(warp);
  if (mag < 0.05) { return sampleSrc(sp); }
  let dir = warp / mag;
  let k = min(mag * 0.16, 3.0) * u.style.y;
  return splitSrc(clamp(sp + dir * k, vec2f(0.0), u.view.zw), sp, clamp(sp - dir * k, vec2f(0.0), u.view.zw));
}

// How opaque the live picture is at p (a transparent canvas only).
fn liveAlpha(p: vec2f) -> f32 {
  var q = p;
  if (present(SPATIAL, SPATIAL_HI)) { q = p + offsetAt(p); }
  q.y -= u.source.z;
  if (q.x < -0.5 || q.y < -0.5 || q.x > u.source.x + 0.5 || q.y > u.source.y + 0.5) { return 0.0; }
  return textureSampleLevel(src, samp, clamp(q, vec2f(0.0), u.source.xy) / u.source.xy, 0.0).a;
}

// The old picture breaking into 4 px blocks: t = 0 whole, 1 gone. Each block leaves
// at its own moment and drifts along drift (px at the end). w: what is left.
fn crumble(p: vec2f, t: f32, drift: vec2f) -> vec4f {
  return crumbleFrom(p, t, drift, false);
}

fn crumbleFrom(p: vec2f, t: f32, drift: vec2f, live: bool) -> vec4f {
  let cell = vec2u(vec2i(floor(p / 4.0) + vec2f(4096.0)));
  let h = hash01((cell.x * 73856093u) ^ (cell.y * 19349663u));
  let h2 = hash01(cell.x * 2654435761u + cell.y * 83492791u);
  let tt = clamp(t * 1.5 - h * 0.5, 0.0, 1.0);
  if (tt >= 1.0) { return vec4f(0.0); }
  let q = p - drift * tt * tt * (0.4 + h2);
  var c: vec3f;
  if (live) { c = sampleSrc(clamp(q, vec2f(0.0), u.view.zw)); } else { c = oldPage(q); }
  return vec4f(mix(c, u.holo.rgb, tt * 0.55), 1.0 - tt * tt);
}

// The flights whose box holds this pixel are in reach[flyFrom..flyTo): the functions below walk
// those, up to five times a pixel, and a pixel far from all of them walks none.
var<private> flyFrom: u32;
var<private> flyTo: u32;
fn findFlights(p: vec2f) {
  let first = u32(u.wipe2.z) + u32(u.field.w);
  let n = first + u32(u.wipe2.w);
  for (var j = first; j < n; j++) {
    if (outside(p, reach[2u * j])) { continue; }
    if (flyTo == 0u) { flyFrom = j; }
    flyTo = j + 1u;
  }
}

// The picture from before a change where a GHOST item covers p: rgb and how much
// of it is left (w), or w = -1 where no item covers p. A ghost crumbles near its
// bottom edge (h.y: zone in px) and as a whole (h.z: 0..1). What shows through the
// gaps is the panel (h.w = 0) or the live page (h.w = 1: the caller blends).
fn ghostPicture(p: vec2f) -> vec4f {
  if (!present(1u << 6u, 0u)) { return vec4f(0.0, 0.0, 0.0, -1.0); }
  for (var j = flyFrom; j < flyTo; j++) {
    let it = items[u32(reach[2u * j + 1u].x)];
    if (u32(it.h.x + 0.5) != 6u || !insideR(p, it.r)) { continue; }
    let dist = it.r.y + it.r.w - p.y;
    var t = it.h.z;
    if (it.h.y > 0.0 && dist < it.h.y) { t = max(t, 1.0 - dist / it.h.y); }
    // p.xy: how far from here it was (what stands lower while something opens above it).
    let at = p + it.p.xy;
    var c: vec4f;
    if (t > 0.0) {
      c = crumble(at, t, select(vec2f(0.0, -26.0), vec2f(36.0, -18.0), it.h.w > 0.5));
    } else {
      c = vec4f(oldPage(at), 1.0);
    }
    if (it.h.w > 0.5) { return c; }
    shownAlpha *= c.w;
    return vec4f(mix(noPicture(), c.rgb, c.w), 1.0);
  }
  return vec4f(0.0, 0.0, 0.0, -1.0);
}

fn inMorphNow(p: vec2f) -> bool {
  if (!present(1u << 4u, 0u)) { return false; }
  for (var j = flyFrom; j < flyTo; j++) {
    let it = items[u32(reach[2u * j + 1u].x)];
    if (u32(it.h.x + 0.5) == 4u && insideR(p, it.r)) { return true; }
  }
  return false;
}

// An element between its two pictures, at uv of its box: ghost (k = 0) to live (k = 1). Its alpha
// goes from one to the other with it: with the larger of the two, on a transparent canvas, the
// text of the picture that is going showed on in black.
fn morphed(it: Item, uv: vec2f, k: f32) -> vec3f {
  let under = shownAlpha;
  shownAlpha = 0.0;
  let live = sampleSrc(it.q.xy + uv * it.q.zw);
  let liveA = shownAlpha;
  shownAlpha = 0.0;
  let ghost = sampleGhost(it.p.xy + uv * it.p.zw);
  shownAlpha = max(under, mix(shownAlpha, liveA, k));
  return mix(ghost, live, k);
}

// The holographic streak that a flying element leaves behind it (w: its weight).
fn morphTrail(p: vec2f) -> vec4f {
  if (!present(1u << 4u, 0u)) { return vec4f(0.0); }
  var acc = vec3f(0.0);
  var seen = 0.0;
  var weight = 0.0;
  for (var j = flyFrom; j < flyTo; j++) {
    let it = items[u32(reach[2u * j + 1u].x)];
    if (u32(it.h.x + 0.5) != 4u) { continue; }
    let v = it.h.zw;
    let speed = length(v);
    if (speed < 3.0) { continue; }
    // It comes and goes with the speed: at landing the element slows down and overshoots, and
    // a streak that is there or not would blink.
    let strength = smoothstep(3.0, 30.0, speed);
    // All samples p + v*f lie on the segment f ∈ [0, 1]. Keep one CSS pixel
    // of slack at the edges for floating-point rounding.
    let lo = it.r.xy - max(v, vec2f(0.0)) - 1.0;
    let hi = it.r.xy + it.r.zw - min(v, vec2f(0.0)) + 1.0;
    if (any(p < lo) || any(p > hi)) { continue; }
    // Dithered samples along the motion: a smooth smear, not a stack of copies.
    let jitter = hash01(u32(p.x) * 1973u + u32(p.y) * 9277u);
    // Only those that can fall on the element (the test below still decides).
    var enters = 0.0;
    var leaves = 1.0;
    for (var axis = 0; axis < 2; axis++) {
      if (abs(v[axis]) < 0.01) { continue; }
      let f0 = (it.r[axis] - p[axis]) / v[axis];
      let f1 = (it.r[axis] + it.r[axis + 2] - p[axis]) / v[axis];
      enters = max(enters, min(f0, f1));
      leaves = min(leaves, max(f0, f1));
    }
    let last = min(u32(max(leaves * 12.0 - jitter, 0.0)) + 2u, 12u);
    for (var k = u32(max(enters * 12.0 - jitter - 1.0, 0.0)); k < last; k++) {
      let f = (f32(k) + jitter) / 12.0;
      let q = p + v * f;
      if (!insideR(q, it.r)) { continue; }
      let uv = (q - it.r.xy) / it.r.zw;
      shownAlpha = 0.0;
      let c = morphed(it, uv, it.h.y);
      let w = (1.0 - f * 0.85) * strength;
      acc += c * w;
      seen += shownAlpha * w;
      weight += w;
    }
  }
  if (weight <= 0.0) { return vec4f(0.0); }
  shownAlpha = seen / weight;
  return vec4f(acc / weight, clamp(weight / 4.5, 0.0, 0.75));
}

fn inMorphDest(p: vec2f, ghostSide: bool) -> bool {
  if (!present(1u << 4u, 0u)) { return false; }
  for (var j = flyFrom; j < flyTo; j++) {
    let it = items[u32(reach[2u * j + 1u].x)];
    if (u32(it.h.x + 0.5) != 4u) { continue; }
    if (it.h.y >= 0.999) { continue; }
    if (ghostSide && insideR(p, it.p)) { return true; }
    if (!ghostSide && insideR(p, it.q)) { return true; }
  }
  return false;
}

fn composeTransition(p: vec2f, light: ptr<function, vec3f>) -> vec3f {
  var c = composeCut(p, light);
  // Elements that left: their old picture crumbles over the page (under the flights).
  // On a transparent canvas what fades lets the page through: its alpha fades with it.
  let under = shownAlpha;
  if (!inMorphNow(p)) {
    shownAlpha = 0.0;
    let g = ghostPicture(p);
    if (g.w >= 0.0) {
      c = mix(c, g.rgb, g.w);
      shownAlpha = mix(under, shownAlpha, g.w);
      oldShare = mix(oldShare, 1.0, g.w);
    } else {
      shownAlpha = under;
    }
  }
  let below = shownAlpha;
  shownAlpha = 0.0;
  let trail = morphTrail(p);
  shownAlpha = mix(below, shownAlpha, trail.w);
  if (trail.w > 0.0) {
    c = mix(c, trail.rgb * 0.8 + u.holo.rgb * 0.18, trail.w);
  }
/*TRANSITION*/
  return c;
}

// Each call of cutBody and of livePicture is a copy of all they call in what the driver compiles,
// and the compile takes seconds on a phone: as few places as can be call them.
fn composeCut(p: vec2f, light: ptr<function, vec3f>) -> vec3f {
  let base = cutBody(p, light, !(/*MATCHES*/));
/*MATCHED*/
  return base;
}

fn cutBody(p: vec2f, light: ptr<function, vec3f>, pairs: bool) -> vec3f {
  if (pairs && present(1u << 4u, 0u)) {
    for (var j = flyFrom; j < flyTo; j++) {
      let i = u32(reach[2u * j + 1u].x);
      let it = items[i];
      if (u32(it.h.x + 0.5) != 4u) { continue; }
      if (!insideR(p, it.r)) { continue; }
      let uv = (p - it.r.xy) / it.r.zw;
      // Reassemble in interlaced rows, left to right, each row a little early or late.
      let row = u32(floor(p.y / 2.0));
      let noise = hash01(row * 7919u + i * 13u) * 0.5 + uv.x * 0.5;
      let m = it.h.y * 1.3 - 0.15;
      let k = smoothstep(noise - 0.03, noise + 0.03, m);
      let rim = exp(-pow((m - noise) / 0.025, 2.0)) * step(0.001, it.h.y) * step(it.h.y, 0.999);
      *light += u.holo.rgb * rim * 0.8;
      oldShare = 1.0 - k;
      return morphed(it, uv, k);
    }
  }
  // The cut runs over the scope: the whole stage, or one region of it (twin of mapThrough).
  var sc = vec4f(0.0, 0.0, u.view.z, u.view.w);
  if (u.scope.z > 0.0) { sc = u.scope; }
  let cuts = insideR(p, sc);
  let w = sc.z;
  let h = sc.w;
  let slant = u.wipe.w;
  let dir = select(1.0, -1.0, u.wipe2.x < 0.0);
  var lx = p.x - sc.x;
  if (dir < 0.0) { lx = w - lx; }
  let s = (lx + (p.y - sc.y) * slant) / (w + h * slant);
  let front = u.wipe.y;
  let band = u.wipe.z;
  if (cuts) {
/*CUTS*/
  }
  if (cuts && s > front) {
    // Ahead of the cut the lights wait for it. Without a cut (u.wipe.x 2) the old picture shows
    // only while the new one is on its way, and what does not fly stands where it was: its
    // lights are those of the old picture when it has them, or else drawn now.
    oldShare = select(1.0, u.ghost.w, u.wipe.x > 1.5);
    // The old page, pushed along the cut as the blade arrives.
    let push = clamp(1.0 - (s - front) / 0.25, 0.0, 1.0) * step(1e-4, front);
    let gp = p + vec2f(push * push * 18.0 * dir, 0.0);
    if (inMorphDest(gp, true)) { return noPicture(); }
    // Just ahead of the blade the old page breaks up and is blown away.
    let ahead = (s - front) / 0.13;
    // (Not while the cut waits for the new picture: the blade has not left yet.)
    if (ahead < 1.0 && u.style.z > 0.5 && front > 0.0) {
      let c = crumble(gp, 1.0 - ahead, vec2f(80.0 * dir, -30.0));
      shownAlpha *= c.w;
      return mix(noPicture(), c.rgb, c.w) * (1.0 - push * 0.35);
    }
    return oldPage(gp) * (1.0 - push * 0.35);
  }
  var live = noPicture();
  if (!cuts || !inMorphDest(p, false)) { live = livePicture(p); }
  if (!cuts) { return live; }
  let behind = (front - s) / band;
  if (behind < 1.0) {
    // The blade: a hot band with a bright leading edge and a hatch, then the
    // revealed page with a chromatic tear that heals.
    let hatch = step(0.5, fract((p.x - p.y * dir) / 7.0));
    let blade = mix(u.hot.rgb, u.hot.rgb * 0.72, hatch * 0.5 * u.style.w);
    let lead = exp(-pow((front - s) * (w + h * slant) / 1.6, 2.0));
    let solid = 1.0 - smoothstep(0.55, 0.62, behind);
    oldShare = solid;
    *light += vec3f(1.0, 0.95, 0.97) * lead * 0.9;
    return mix(live, blade, solid);
  }
  return live;
}
`;

const TAIL = /* wgsl */ `
  // Light is projected: faint scan lines run through it.
  let scan = 1.0 - u.style.x + u.style.x * step(0.5, fract(p.y / 3.0));
  var color = base + light * scan;
  // On a transparent canvas the picture's own alpha holds, and light makes its own.
  let transparent = u.alpha.x > 0.5;
  var alpha = 1.0;
  if (transparent) {
    alpha = max(shownAlpha, clamp(max(max(light.r, light.g), light.b) * scan, 0.0, 1.0));
  }

  if (u.boot.x > 0.5) {
    let dy = p.y - u.boot.y;
    if (dy > 0.0 && u.boot.x < 1.5) {
      color = noPicture();
      if (transparent) { alpha = 0.0; }
    }
    color += u.holo.rgb * exp(-pow(dy / 1.3, 2.0)) * 0.9;
    color += u.holo.rgb * exp(-abs(min(dy, 0.0)) / 40.0) * 0.12 * scan;
  }
/*POST*/
  if (transparent) {
    let a = clamp(alpha, 0.0, 1.0);
    return vec4f(min(color, vec3f(a)), a);
  }
  return vec4f(min(color, vec3f(1.0)), 1.0);
}`;

// The kinds of these primitives as two 32-bit words: kinds 0..31, then 32..63.
const words = (defs) => {
  let lo = 0;
  let hi = 0;
  for (const d of defs) {
    if (d.kind < 32) lo |= 1 << d.kind;
    else hi |= 1 << (d.kind - 32);
  }
  return [lo >>> 0, hi >>> 0];
};
// The same, as the arguments of present(lo, hi) in WGSL.
const maskOf = (defs) => words(defs).map((w) => `${w}u`).join(', ');

const chain = (defs, body) =>
  defs.map((d, i) => `${i ? ' else ' : '    '}if (kind == ${d.kind}u) {${body(d)}\n    }`).join('');

/** The WGSL of the compositor for these primitives. */
export function buildShader(defs) {
  const offsets = defs.filter((d) => d.offset);
  const whole = offsets.filter((d) => d.offset.whole);
  const views = defs.filter((d) => d.view);
  const pictures = defs.filter((d) => d.picture).sort((a, b) => a.picture.order - b.picture.order);
  // Pictures that are also drawn over a transition, with their opacity (w).
  const overCut = pictures.filter((d) => d.picture.transition);
  const lights = defs.filter((d) => d.light);
  const posts = defs.filter((d) => d.post);
  const [spatial, spatialHi] = words(offsets);
  const cuts = defs.filter((d) => d.cut);

  const offsetAt = /* wgsl */ `
// The sum of what the primitives that move the picture do at p (twins in their JS).
fn offsetAt(p: vec2f) -> vec2f {
  var o = vec2f(0.0);
  let first = u32(u.wipe2.z);
  let n = first + u32(u.field.w);
  for (var j = first; j < n; j++) {
    if (outside(p, reach[2u * j])) { continue; }
    let i = u32(reach[2u * j + 1u].x);
    let it = items[i];
    let kind = u32(it.h.x + 0.5);
${chain(offsets, (d) => d.offset.wgsl)}
  }
  return o;
}

// The same in xy; in zw the part of it that tears the content and does not only move it whole:
// the light splits along that. One walk over the items for both.
fn offsetsAt(p: vec2f) -> vec4f {
  var o = vec2f(0.0);
  var moved = vec2f(0.0);
  let first = u32(u.wipe2.z);
  let n = first + u32(u.field.w);
  for (var j = first; j < n; j++) {
    if (outside(p, reach[2u * j])) { continue; }
    let i = u32(reach[2u * j + 1u].x);
    let it = items[i];
    let kind = u32(it.h.x + 0.5);
    let before = o;
${chain(offsets, (d) => d.offset.wgsl)}
    if (isKind(kind, ${maskOf(whole)})) { moved += o - before; }
  }
  return vec4f(o, o - moved);
}
`;

  const pictureCalls = pictures.filter((d) => !d.picture.transition).map((d) => /* wgsl */ `
    if (!done && present(${maskOf([d])})) {
      let r = ${d.picture.name}(p, &light);
      if (r.w >= 0.0) {
        base = r.rgb;
        done = true;
      }
    }`).join('');

  const fs = /* wgsl */ `
@fragment fn fs(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  ${views.length ? 'var' : 'let'} p = pixel.xy / u.view.xy * u.view.zw;${views.length ? /* wgsl */ `
  // A view (an overlay's zoom) moves the whole frame: the picture, its lights and its posts.
  if (present(${maskOf(views)})) {
    let n = u32(u.misc.x);
    for (var i = 0u; i < n; i++) {
      let it = items[i];
      let kind = u32(it.h.x + 0.5);
${chain(views, (d) => d.view.wgsl)}
    }
  }` : ''}
  var light = vec3f(0.0);
  var base = vec3f(0.0);
  findFlights(p);
  // Whether the page itself shows here, and what is left of an old picture over it.
  var live = false;
  var over = vec4f(0.0, 0.0, 0.0, -1.0);
  // Most of the stage is often far from what a transition draws, and shows just the page: past the
  // region of the cut, or all of it without a cut (u.wipe.x 2) once the new picture is in, where no
  // flight reaches and no picture is drawn over the transition.
  let calm = (u.scope.z > 0.0 && !insideR(p, u.scope)) || (u.wipe.x > 1.5 && u.wipe.y > 1.0 && u.wipe2.y < 0.5);
  if (u.wipe.x > 0.5 && calm && flyTo == 0u${overCut.length ? ` && !present(${maskOf(overCut)})` : ''}) {
    live = true;
  } else if (u.wipe.x > 0.5) {
    base = composeTransition(p, &light);
  } else {
    var done = false;${pictureCalls}
    if (!done) {
      over = ghostPicture(p);
      live = over.w < 1.0;
      if (!live) { base = over.rgb; }
    }
  }
  if (live) {
    let left = shownAlpha;
    if (over.w >= 0.0) { shownAlpha = 0.0; }
    base = livePicture(p);
    if (over.w >= 0.0) {
      base = mix(base, over.rgb, over.w);
      shownAlpha = mix(shownAlpha, left, over.w);
    }
  }

  if (present(${maskOf(lights)})) {
    let before = base;
    let beforeAlpha = shownAlpha;
    let lit = light;
    let n = u32(u.wipe2.z);
    for (var j = 0u; j < n; j++) {
      if (outside(p, reach[2u * j])) { continue; }
      let i = u32(reach[2u * j + 1u].x);
      let it = items[i];
      let kind = u32(it.h.x + 0.5);
${chain(lights, (d) => d.light.wgsl)}
    }
    // Where the cut still shows the old page, the lights of the new layout wait.
    if (oldShare > 0.0) {
      base = mix(base, before, oldShare);
      shownAlpha = mix(shownAlpha, beforeAlpha, oldShare);
      light = mix(light, lit, oldShare);
    }
  }
`;

  // The styles of the cut, in place of the blade; a style that is not registered falls through to it.
  const cutChain = cuts.length ? /* wgsl */ `
  let style = u32(u.wipe2.y + 0.5);
  if (style != 0u) {
${cuts.map((d) => `    if (style == ${d.kind}u) { return ${d.cut.fn}(p, sc, s, front, dir, light); }`).join('\n')}
  }` : '';
  const functions = defs.map((d) => [d.functions, d.cut?.wgsl]).flat().filter(Boolean).join('\n');
  const pictureFns = pictures.map((d) => d.picture.wgsl).join('\n');
  return [
    HEAD,
    `const SPATIAL: u32 = ${spatial}u;\nconst SPATIAL_HI: u32 = ${spatialHi}u;`,
    functions,
    offsetAt,
    // A style with its own matched elements draws them over its cut (see primitives.js).
    CORE.replace('/*MATCHES*/', cuts.filter((d) => d.cut.matched).map((d) => `u32(u.wipe2.y + 0.5) == ${d.kind}u`).join(' || ') || 'false').replace('/*MATCHED*/', cuts.filter(d => d.cut.matched).map(d => /* wgsl */ `
  if (u32(u.wipe2.y + 0.5) == ${d.kind}u) {
    let under = shownAlpha;
    shownAlpha = 0.0;
    let over = ${d.cut.matched}(p, light);
    shownAlpha = mix(under, shownAlpha, over.a);
    return mix(base, over.rgb, over.a);
  }`).join('\n')).replace('/*CUTS*/', cutChain).replace('/*TRANSITION*/', overCut.map((d) => /* wgsl */ `
  if (present(${maskOf([d])})) {
    let under = shownAlpha;
    shownAlpha = 0.0;
    let over = ${d.picture.name}(p, light);
    if (over.w >= 0.0) { c = mix(c, over.rgb, over.w); }
    shownAlpha = mix(under, shownAlpha, max(over.w, 0.0));
  }`).join('')),
    pictureFns,
    fs + TAIL.replace('/*POST*/', posts.length ? /* wgsl */ `
  if (present(${maskOf(posts)})) {
    let n = u32(u.misc.x);
    for (var i = 0u; i < n; i++) {
      let it = items[i];
      let kind = u32(it.h.x + 0.5);
${chain(posts, (d) => d.post.wgsl)}
    }
  }` : ''),
  ].join('\n');
}

// Copies a whole picture into a texture of any size: the source into the ghost before a transition
// changes the DOM, a frame into the pixels of a smaller copy.
export const BLIT_WGSL = /* wgsl */ `
@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var src: texture_2d<f32>;
struct Corner { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Corner {
  var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let c = corners[i];
  // The place in the target, not the pixel over the size of the source: the target may be smaller.
  return Corner(vec4f(c, 0.0, 1.0), vec2f(c.x + 1.0, 1.0 - c.y) * 0.5);
}
@fragment fn fs(corner: Corner) -> @location(0) vec4f {
  return textureSampleLevel(src, samp, corner.uv, 0.0);
}`;
