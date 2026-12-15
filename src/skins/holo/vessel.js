// Holo: vessel.
import { extendSkin } from '../../core/skin.js';
import { VESSEL } from '../../primitives/vessel.js';

extendSkin('holo', {
  vessel(scene, { rect, radius, background, layers, slosh, phase, lean }) {
    // The empty vessel first: the page's own layers are already at their new levels under it.
    scene.push(VESSEL, rect, [rect[1] - 2, 0, 0, 0], background, radius);
    const wave = slosh * Math.min(rect[3] * 0.05, 7);
    // The whole liquid leans to one side and back, less the deeper the layer.
    const tilt = slosh * lean * Math.min(rect[3] * 0.07, 10) * Math.sin(phase * 0.95);
    for (let i = layers.length - 1; i >= 0; i--) {
      const { surface, color } = layers[i];
      const deep = (i + 1) / layers.length;
      scene.push(VESSEL, rect, [surface, wave * (0.45 + 0.55 * deep), phase, tilt * deep], color, radius, i + 1);
    }
  },
});
