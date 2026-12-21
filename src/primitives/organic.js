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

fn organicPair(uv: vec2f, it: Item, ordinal: u32) -> vec3f {
  let t = smoothstep(0.0, 1.0, it.h.y);
  if (t <= 0.0) { return sampleGhost(it.p.xy + uv * it.p.zw); }
  if (t >= 1.0) { return sampleSrc(it.q.xy + uv * it.q.zw); }
  let base = u32(u.misc.x) + ordinal * ${PROFILE_ITEMS}u;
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
  let oldUV = vec2f(x.x, y.x);
  let newUV = vec2f(x.y, y.y);
  // Fade coverage as well as colour on transparent stages.
  // Sample pixel centres inside the box. Bilinear taps on its exact
  // boundary can otherwise drag neighbouring colours across the frame.
  let insetA = min(it.p.zw * 0.5, 0.5 * u.ghost.xy / vec2f(textureDimensions(ghostTex)));
  let insetB = min(it.q.zw * 0.5, 0.5 * u.source.xy / vec2f(textureDimensions(src)));
  let old = sampleGhost(it.p.xy + clamp(oldUV * it.p.zw, insetA, it.p.zw - insetA));
  let coverage = shownAlpha;
  shownAlpha = 0.0;
  let next = sampleSrc(it.q.xy + clamp(newUV * it.q.zw, insetB, it.q.zw - insetB));
  shownAlpha = mix(coverage, shownAlpha, t);
  return mix(old, next, t);
}

fn organicCut(p: vec2f, sc: vec4f, s: f32, front: f32, dir: f32, light: ptr<function, vec3f>) -> vec3f {
  let t = clamp(front / (1.0 + u.wipe.z), 0.0, 1.0);
  if (t <= 0.0) { return sampleGhost(p); }
  if (t >= 1.0) { return livePicture(p); }
  let y = (p.y - sc.y) / sc.w;
  let swell = t * (1.0 - t);
  let edge = t + swell * (0.53 * sin(y * 10.0 + t * 5.0) + 0.19 * cos(y * 23.0 - t * 8.0));
  let d = (s - edge) * sc.z;
  let rim = exp(-abs(d) / 13.0) * swell;
  *light += u.holo.rgb * rim * 1.4;
  if (d < 0.0) { return livePicture(p); }
  if (d > 70.0) { return sampleGhost(p); }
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
  let flow = vec2f(-dir * 65.0, sin(y * 17.0 + t * 6.0) * 44.0);
  let q = clamp(p + rim * (flow + 4.0 * motion), sc.xy, sc.xy + sc.zw);
  return sampleGhost(q);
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
