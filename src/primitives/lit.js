import { definePrimitive } from '../core/primitives.js';

/**
 * A point light over a surface. The shader reads the live picture as a height field
 * (the luminance, Sobel at two scales), derives normals and shades them: text, borders
 * and icons emboss: a thin bright edge on the side that faces the light, with a crisp
 * specular, a thin dark one on the far side, only on pixels that are themselves part of
 * the relief (nothing is shifted or redrawn). A holo-tinted pool brightens the surface
 * around the light. No pixel moves, so there is no input twin.
 * h.y: open (0..1, the light fading); r: the surface (the light stays inside it);
 * p: light x, y, reach (px), intensity; q: light height (px).
 * The colour is the skin's rim role (holo).
 */
export const LIT = definePrimitive({
  kind: 25,
  name: 'lit',
  functions: /* wgsl */ `
// The relief at p, with the live picture's luminance as the height. xy: its slope, a Sobel kernel
// over 1 px and a little of one over 2 px; z: the lowest of the eight neighbours; w: p itself.
// One loop over the 17 points: every call of livePicture is a copy of all that moves the picture,
// and with one for each point this light took a third of the whole program's compile.
fn litRelief(p: vec2f) -> vec4f {
  let shown = shownAlpha;
  var slope = vec2f(0.0);
  var low = 1e9;
  var own = 0.0;
  for (var i = 0; i < 18; i++) {
    let d = vec2f(f32(i % 3) - 1.0, f32((i / 3) % 3) - 1.0);
    let far = i > 8;
    if (far && i == 13) { continue; }
    let height = luma(livePicture(p + d * select(1.0, 2.0, far)));
    if (i == 4) { own = height; continue; }
    if (!far) { low = min(low, height); }
    slope += height * d * (2.0 - abs(d.yx)) * select(1.0 / 8.0, 0.3 / 16.0, far);
  }
  // The neighbours are measured, not shown.
  shownAlpha = shown;
  return vec4f(slope, low, own);
}`,
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      let lopen = it.h.y;
      let toLight = it.p.xy - p;
      let ldist = length(toLight);
      if (lopen > 0.001 && insideR(p, it.r) && ldist < it.p.z) {
        let reach = it.p.z;
        let gain = it.p.w * lopen;
        // Falls off smoothly to nothing at the reach.
        let fall = 1.0 - smoothstep(0.0, reach, ldist);
        let att = fall * fall;
        let relief = litRelief(p);
        // The relief only changes the brightness of pixels that are themselves part of it
        // (a glyph, a border): the weight is how far this pixel rises above its neighbours.
        let part = clamp((relief.w - relief.z) * 5.0, 0.0, 1.0);
        let nrm = normalize(vec3f(-relief.xy * 2.2, 1.0));
        let ldir = normalize(vec3f(toLight, it.q.x));
        let hlf = normalize(ldir + vec3f(0.0, 0.0, 1.0));
        let diffuse = dot(nrm, ldir) - ldir.z;
        let spec = max(pow(max(dot(nrm, hlf), 0.0), 70.0) - pow(hlf.z, 70.0), 0.0);
        let toward = max(diffuse, 0.0);
        let away = max(-diffuse, 0.0);
        let tint = mix(vec3f(1.0, 0.97, 0.98), u.holo.rgb, 0.45);
        // The pool: the surface brightens and takes the holo tint around the light.
        base *= 1.0 + 0.3 * att * gain;
        light += u.holo.rgb * att * gain * 0.2;
        light += tint * exp(-ldist * ldist / (reach * reach * 0.012)) * gain * 0.2;
        let pr = (ldist - reach * 0.9) / 1.4;
        light += u.holo.rgb * exp(-pr * pr) * gain * 0.07 * (1.0 - fall);
        // Edges that face the light catch it; edges that face away darken. Only existing pixels change.
        base *= 1.0 - clamp(away * 1.8, 0.0, 0.6) * att * gain * part;
        light += tint * toward * att * gain * part * 4.0;
        light += mix(vec3f(1.0), u.holo.rgb, 0.25) * spec * att * gain * part * 9.0;
      }`,
  },
});
