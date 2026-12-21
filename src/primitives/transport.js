import { definePrimitive } from '../core/primitives.js';

// One inverse lookup per fragment instead of a scene item per particle.
// The travelling grid rotates around its centre. Each cell samples a fixed
// patch of the live source. The overlay never takes ownership of input.
export const TRANSPORT = definePrimitive({
  kind: 41, name: 'transport',
  post: {
    wgsl: /* wgsl */ `
      if (insideR(p, it.r)) {
        let t = it.h.y;
        let life = 4.0 * t * (1.0 - t);
        let turn = life * 0.9;
        let delta = p - it.q.xy;
        let local = vec2f(dot(delta, vec2f(cos(turn), sin(turn))),
                          dot(delta, vec2f(-sin(turn), cos(turn))));
        let uv = local / it.q.zw + 0.5;
        if (all(uv >= vec2f(0.0)) && all(uv < vec2f(1.0))) {
          let grid = uv * it.h.zw;
          let cell = floor(grid);
          let seed = u32(cell.x) + 128u * u32(cell.y);
          let jitter = vec2f(hash01(seed), hash01(seed + 17401u)) - 0.5;
          let distanceToDot = length(fract(grid) - 0.5 - jitter * (0.32 * life));
          let radius = mix(0.78, 0.22 + 0.13 * hash01(seed + 7u), life);
          let cover = (1.0 - smoothstep(radius - 0.08, radius, distanceToDot)) * min(1.0, life * 3.0);
          let sourceUV = mix(uv, (cell + 0.5) / it.h.zw, life);
          let texel = textureSampleLevel(src, samp, (it.p.xy + sourceUV * it.p.zw - vec2f(0.0, u.source.z)) / u.source.xy, 0.0);
          color = color * (1.0 - texel.a * cover) + texel.rgb * cover;
          alpha += (1.0 - alpha) * texel.a * cover;
        }
      }`,
    js() { return true; },
  },
});
