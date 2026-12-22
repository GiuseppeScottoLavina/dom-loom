import { definePrimitive } from '../core/primitives.js';

// The space around a box falls toward it; the box itself does not move. p: the box
// (x, y, w, h); q.x: reach in px; q.y: pull. At distance s outside the box, the pixel
// shows what lies at s + pull·s·(1 − s/reach)² along the outward normal, so the edge
// stays put, the band beside it is squeezed in and the field ends flat at the reach.
// Along the normal the slope is 1 + pull·(1 − s/reach)(1 − 3s/reach) ≥ 1 − pull/3:
// pull ≤ 2 keeps the inverse map in order (the twin clamps it).
export const PULL = definePrimitive({
  kind: 45,
  name: 'pull',
  offset: {
    whole: true,
    wgsl: /* wgsl */ `
      let away = p - clamp(p, it.p.xy, it.p.xy + it.p.zw);
      let k = 1.0 - length(away) / it.q.x;
      if (k > 0.0) { o += away * it.q.y * k * k; }`,
    js(x, y, d, b, out) {
      const bx = d[b + 8], by = d[b + 9];
      const dx = x - Math.min(Math.max(x, bx), bx + d[b + 10]);
      const dy = y - Math.min(Math.max(y, by), by + d[b + 11]);
      const k = 1 - Math.hypot(dx, dy) / d[b + 12];
      if (k <= 0) return;
      out.x += dx * d[b + 13] * k * k;
      out.y += dy * d[b + 13] * k * k;
    },
  },
});

export function pull(scene, [x, y, w, h], reach, strength) {
  if (![x, y, w, h, reach, strength].every(Number.isFinite) || reach < 1 || strength <= 0) return;
  scene.push(PULL, [x - reach, y - reach, w + 2 * reach, h + 2 * reach], [x, y, w, h], [reach, Math.min(2, strength)]);
}
