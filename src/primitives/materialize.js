import { definePrimitive } from '../core/primitives.js';

const ZONE = 56; // px behind the front in which the grains come to rest

/**
 * Live content assembling block by block. r: rect; p.x: 1 = not there yet, 0 = whole. With p.w it
 * spreads from a point instead: p.yz is the point, from the rect's corner, p.w how far its front
 * is (0: nothing shows yet); q.rgb is the front's light, the skin's own when it is 0.
 */
export const MATERIALIZE = definePrimitive({
  kind: 18,
  name: 'materialize',
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r)) { continue; }
      var t = it.p.x;
      var drift = vec2f(0.0, 22.0);
      var front = vec3f(0.0);
      if (it.p.w > 0.0) {
        // Thrown out from the point: each grain comes from its side, and the front lights it.
        let way = p - it.r.xy - it.p.yz;
        let far = length(way);
        let depth = it.p.w - far;
        t = clamp(1.0 - depth / ${ZONE}.0, 0.0, 1.0);
        drift = -way / max(far, 1.0) * 30.0;
        let cell = vec2u(vec2i(floor(p / 4.0) + vec2f(4096.0)));
        let h = hash01((cell.x * 73856093u) ^ (cell.y * 19349663u));
        let edge = depth - ${ZONE / 2}.0 * h;
        let spark = (1.0 - smoothstep(0.0, 11.0, abs(edge))) * h * h;
        let glow = (1.0 - smoothstep(0.0, 30.0, abs(depth - 8.0))) * 0.18;
        front = select(u.holo.rgb, it.q.rgb, it.q.r + it.q.g + it.q.b > 0.0) * (spark * 0.9 + glow) * edgeF(p, it.r, 9.0);
      }
      // What the effects have painted here so far belongs to the element: it comes with the grains.
      let under = shownAlpha;
      shownAlpha = 0.0;
      let c = crumbleFrom(p, t, drift, true);
      let settled = 1.0 - sqrt(max(1.0 - c.w, 0.0));
      shownAlpha = mix(shownAlpha, under, settled) * c.w;
      base = mix(noPicture(), mix(c.rgb, base, settled), c.w);
      light = light * c.w + front;`,
  },
});

/** Where the front of an arrival from a point is, k = 0..1 of its way: at 1 everything has come to rest. */
export function arrivalFront([, , w, h], [x, y], k) {
  // From a point outside the element it starts at the nearest edge.
  const near = Math.hypot(Math.max(-x, 0, x - w), Math.max(-y, 0, y - h));
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + ZONE;
  return Math.max(0.01, near + (far - near) * (1 - (1 - k) ** 2));
}
