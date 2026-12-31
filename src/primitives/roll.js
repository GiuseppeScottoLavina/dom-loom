import { definePrimitive } from '../core/primitives.js';
import { inside } from '../core/math.js';

/**
 * A wheel of a counter, seen from the front: a column of a field whose value turns over
 * (core/drum.js). r: the column; p: how far it has turned (px of its surface, up), where on it the
 * new face is (px, 0: none yet), how round it is (0: flat, as the page; 1: half a cylinder), how
 * far it turns while the shutter is open (px); q: the middle of the wheels (x), from a face to the
 * next (px), where the face before the old one is (px, 0: none), how far under the old picture it is
 * kept. Maps as itself.
 */
export const ROLL = definePrimitive({
  kind: 8,
  name: 'roll',
  picture: {
    name: 'rollPicture',
    order: 20,
    wgsl: /* wgsl */ `
// The surface of the wheel at y (px from the middle of the old face) and x of the page.
fn rollFace(it: Item, x: f32, y: f32) -> vec3f {
  let mid = it.r.y + it.r.w * 0.5;
  let edge = min(it.r.w * 0.5 - 2.0, it.q.y * 0.5);
  if (it.q.z != 0.0 && abs(y - it.q.z) < abs(y)) { return sampleGhost(vec2f(x, mid + it.q.w + clamp(y - it.q.z, -edge, edge))); }
  if (it.p.y != 0.0 && abs(y - it.p.y) < abs(y)) { return sampleSrc(vec2f(x, mid + clamp(y - it.p.y, -edge, edge))); }
  return sampleGhost(vec2f(x, mid + clamp(y, -edge, edge)));
}

fn rollPicture(p: vec2f, light: ptr<function, vec3f>) -> vec4f {
  let n = u32(u.misc.x);
  for (var i = 0u; i < n; i++) {
    let it = items[i];
    if (u32(it.h.x + 0.5) != 8u || p.y < it.r.y || p.y >= it.r.y + it.r.w) { continue; }
    let R = it.r.w * 0.5;
    let round = it.p.z;
    let v = p.y - it.r.y - R;
    // The normal of the wheel here: sn down, cs toward the eye.
    let sn = clamp(v / R * round, -1.0, 1.0);
    let cs = sqrt(max(1.0 - sn * sn, 0.0));
    // What turns away is farther, and smaller.
    let x = it.q.x + (p.x - it.q.x) * (1.0 + 0.24 * (1.0 - cs));
    if (x < it.r.x || x >= it.r.x + it.r.z) { continue; }
    var s = v;
    if (round > 0.001) { s = R * asin(sn) / round; }
    let y = s + it.p.x;
    // One pixel sees more of the surface where that turns away, and all that passes it.
    let span = abs(it.p.w) + 0.75 * (min(1.0 / max(cs, 0.12), 6.0) - 1.0);
    var c = vec3f(0.0);
    if (span < 0.05) {
      c = rollFace(it, x, y);
    } else {
      for (var k = 0u; k < 7u; k++) { c += rollFace(it, x, y + span * ((f32(k) + 0.5) / 7.0 - 0.5)); }
      c /= 7.0;
    }
    // Lit from above, as bright as the page where it faces the eye.
    let lit = clamp(cs - 0.42 * sn, 0.0, 1.12);
    c *= mix(1.0, 0.1 + 0.9 * lit, smoothstep(0.0, 0.35, round));
    // The groove between two faces, and the gap to the next wheel.
    let groove = abs(fract(y / it.q.y) - 0.5) * it.q.y;
    let side = min(x - it.r.x, it.r.x + it.r.z - x);
    c *= 1.0 - round * (0.5 * exp(-groove * groove / 1.2) + 0.45 * exp(-side * side / 0.5));
    let sheen = pow(max(0.975 * cs - 0.222 * sn, 0.0), 48.0);
    *light += u.holo.rgb * round * cs * (0.07 * sheen + 0.10 * exp(-pow(groove - 1.4, 2.0)));
    return vec4f(c, 1.0);
  }
  return vec4f(0.0, 0.0, 0.0, -1.0);
}`,
    js(x, y, d, b) {
      if (!inside(x, y, d[b + 4], d[b + 5], d[b + 6], d[b + 7])) return undefined;
      return { x, y, final: true };
    },
  },
});
