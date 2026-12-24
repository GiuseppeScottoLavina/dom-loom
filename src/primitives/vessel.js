import { definePrimitive } from '../core/primitives.js';

/**
 * A layer of liquid in a vessel: everything from its surface down, in one colour. Layers are
 * pushed from the top one down, so each covers what lies under the one above it.
 * r: the vessel's inside; h: corner radius, the layer's number; p: its surface (y, px), the height
 * of the waves (px), their phase, tilt (px, how much higher the left side stands); q: rgb.
 * It paints over the page's own layers and moves no content, so there is no input twin.
 */
export const VESSEL = definePrimitive({
  kind: 38,
  name: 'vessel',
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r) || u.wipe.x > 0.5) { continue; }
      let vhalf = it.r.zw * 0.5;
      let vin = clamp(0.5 - sdBox(p - it.r.xy - vhalf, vhalf, min(it.h.y, min(vhalf.x, vhalf.y))), 0.0, 1.0);
      let vx = p.x - it.r.x;
      // No two surfaces move alike: the waves of each layer are out of step with its neighbours'.
      let vn = it.h.z * 1.9;
      let wave = sin(vx * 0.061 + it.p.z + vn) * 0.6 + sin(vx * 0.113 - it.p.z * 1.4 + vn * 1.7) * 0.4;
      let top = it.p.x + wave * it.p.y - it.p.w * cos(vx / it.r.z * 3.14159265);
      let depth = p.y - top;
      base = mix(base, it.q.rgb, clamp(depth + 0.5, 0.0, 1.0) * vin);
      // The surface catches the light while it moves.
      let gleam = exp(-pow((depth - 1.4) / 1.2, 2.0)) * clamp(it.p.y * 0.35, 0.0, 1.0) * step(0.0, depth);
      base = mix(base, vec3f(1.0), gleam * 0.55 * vin);`,
  },
});
