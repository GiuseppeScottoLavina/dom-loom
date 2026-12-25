// Holo: vessel.
import { extendSkin } from '../../core/skin.js';
import { POUR, VESSEL } from '../../primitives/vessel.js';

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
  vessel(scene, { rect, radius, background, layers, alive, streams }) {
    // The empty vessel first: the page's own layers are already at their new levels under it.
    scene.push(VESSEL, rect, [0, 0, rect[1] - 2, rect[1] - 2], background, radius);
    for (let i = layers.length - 1; i >= 0; i--) {
      const { surface, color } = layers[i];
      scene.push(VESSEL, rect, [scene.extend(parts(surface)), surface.length, Math.min(...surface), Math.max(...surface)], color, radius, alive);
    }
    for (const { x, width, color, head, tail, surface, bed, time, landed } of streams) {
      const left = Math.max(x - 80, rect[0]);
      const box = [left, rect[1], Math.min(x + 80, rect[0] + rect[2]) - left, Math.min(Math.max(bed, surface) + 8 - rect[1], rect[3])];
      scene.push(POUR, box, [x, tail, head, width], [...color, time], surface, Math.max(bed, surface), landed);
    }
  },
});
