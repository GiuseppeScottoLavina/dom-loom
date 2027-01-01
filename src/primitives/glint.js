import { definePrimitive } from '../core/primitives.js';

/**
 * A pass of light over what an element shows. It lights the picture's own pixels: what stands out
 * from the ground of the stage (letters, a bar, an edge) catches it and the ground hardly does, so
 * a text never goes under it. No pixel moves.
 * r: the element; p: where the front is (px from the side it enters), the length of the light
 * behind it (px), gain, corner radius; q: rgb; h.y, h.z: the way it goes, a unit vector.
 */
export const GLINT = definePrimitive({
  kind: 50,
  name: 'glint',
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      let ghalf = it.r.zw * 0.5;
      let gp = p - it.r.xy - ghalf;
      let inside = 1.0 - smoothstep(-0.7, 0.7, sdBox(gp, ghalf, min(it.p.w, min(ghalf.x, ghalf.y))));
      let way = it.h.yz;
      // How far along the way the pixel is, on a front that leans a little.
      let along = dot(gp, way) + dot(ghalf, abs(way)) + 0.28 * dot(gp, vec2f(way.y, -way.x));
      let behind = it.p.x - along;
      if (inside > 0.0 && behind > -9.0 && behind < it.p.y * 4.0) {
        let front = exp(-behind * behind / select(10.0, 30.0, behind > 0.0));
        let wake = select(0.0, exp(-behind / it.p.y), behind > 0.0) * (1.0 - smoothstep(it.p.y * 2.6, it.p.y * 4.0, behind));
        let haze = smoothstep(0.0, 34.0, behind) * wake; // no line of its own on the bare ground
        let gain = it.p.z * inside;
        // What stands out from the ground, by its light: letters, icons, edges, a bar.
        let ground = luma(u.bg.rgb);
        let mark = smoothstep(0.06, 0.4, abs(luma(base) - ground));
        // White letters have no light to gain: they take the colour, and a bar of a colour gets lighter.
        let pale = smoothstep(0.35, 0.8, min(base.r, min(base.g, base.b)));
        if (ground < 0.5) {
          base = mix(base, it.q.rgb * (0.35 + 0.75 * luma(base)), clamp(wake * 1.1, 0.0, 0.92) * (1.0 - front) * mark * pale * gain);
          light += mix(it.q.rgb, vec3f(1.0), 0.6) * front * mark * gain * 0.9;
          light += it.q.rgb * wake * mark * (1.0 - pale) * gain * 0.55;
          light += it.q.rgb * haze * (1.0 - mark) * gain * 0.1;
        } else {
          // Light does not show on white paper: the letters take the colour, the paper a breath of it.
          base = mix(base, it.q.rgb * 0.8, clamp(wake + front * 0.6, 0.0, 0.9) * mark * gain);
          base *= mix(vec3f(1.0), it.q.rgb, haze * (1.0 - mark) * gain * 0.28);
        }
      }`,
  },
});
