import { definePrimitive } from '../core/primitives.js';

/** Live content assembling block by block. r: rect; p.x: 1 = not there yet, 0 = whole. */
export const MATERIALIZE = definePrimitive({
  kind: 18,
  name: 'materialize',
  light: {
    reach: 'rect',
    wgsl: /* wgsl */ `
      if (!insideR(p, it.r)) { continue; }
      shownAlpha = 0.0;
      let c = crumbleFrom(p, it.p.x, vec2f(0.0, 22.0), true);
      shownAlpha *= c.w;
      base = mix(noPicture(), c.rgb, c.w);`,
  },
});
