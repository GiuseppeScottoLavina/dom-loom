// Holo: vessel.
import { extendSkin } from '../../core/skin.js';
import { POUR, RING_GLASS, RING_POUR, RING_VESSEL, VESSEL } from '../../primitives/vessel.js';

/** The surface of a layer as the parts of its item: 16 columns each. */
function parts(surface) {
  const out = [];
  for (let k = 0; k < surface.length; k += 16) {
    const row = (from) => [0, 1, 2, 3].map((i) => surface[Math.min(k + from + i, surface.length - 1)]);
    out.push({ h: row(0), rect: row(4), p: row(8), q: row(12) });
  }
  return out;
}

extendSkin('holo', {
  vessel(scene, { rect, radius, background, ring, layers, alive, streams }) {
    // A ring is the same vessel, rolled up.
    const [LAYER, STREAM, place] = ring ? [RING_VESSEL, RING_POUR, [ring.x, ring.y, ring.radius, ring.thick]] : [VESSEL, POUR, rect];
    // The empty vessel first: the page's own layers are already at their new levels under it.
    scene.push(LAYER, place, [0, 0, rect[1] - 2, rect[1] - 2], background, radius);
    for (let i = layers.length - 1; i >= 0; i--) {
      const { surface, color } = layers[i];
      scene.push(LAYER, place, [scene.extend(parts(surface)), surface.length, Math.min(...surface), Math.max(...surface)], color, radius, alive);
    }
    for (const { x, width, color, head, tail, surface, bed, time, landed } of streams) {
      const left = Math.max(x - 80, rect[0]);
      const box = [left, rect[1], Math.min(x + 80, rect[0] + rect[2]) - left, Math.min(Math.max(bed, surface) + 8 - rect[1], rect[3])];
      scene.push(STREAM, ring ? place : box, [x, tail, head, width], [...color, time], surface, Math.max(bed, surface), landed);
    }
    if (ring) scene.push(RING_GLASS, place, [0, 0, 0, 0], background);
  },
});
