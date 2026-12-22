import { definePrimitive } from '../core/primitives.js';
import { inside } from '../core/math.js';

// A single hop into a live rect in the same source. Sample the live picture
// directly, never recurse through the other portals on the page. h.y = 1: a zoomed portal.
export const PORTAL = definePrimitive({
  kind: 43, name: 'portal',
  picture: {
    order: 4, name: 'portalPicture',
    wgsl: /* wgsl */ `
fn portalPicture(p: vec2f, light: ptr<function, vec3f>) -> vec4f {
  for (var i = 0u; i < u32(u.misc.x); i++) {
    let it = items[i];
    if (u32(it.h.x + 0.5) != 43u || !insideR(p, it.r)) { continue; }
    let uv = (p - it.r.xy) / it.r.zw;
    let q = it.p.xy + it.p.zw * uv;
    *light += u.holo.rgb * (1.0 - edgeF(p, it.r, 3.0)) * 0.6;
    // A zoomed portal shows what happens to the target (a press, larger), not a loupe over it:
    // magnified once more, that is a blur.
    plainView = it.h.y > 0.5;
    let c = livePicture(q);
    plainView = false;
    return vec4f(c, 1.0);
  }
  return vec4f(0.0, 0.0, 0.0, -1.0);
}`,
    js(x, y, d, b) {
      const left = d[b + 4], top = d[b + 5], w = d[b + 6], h = d[b + 7];
      if (!inside(x, y, left, top, w, h)) return;
      return { x: d[b + 8] + (x - left) / w * d[b + 10], y: d[b + 9] + (y - top) / h * d[b + 11] };
    },
  },
});
