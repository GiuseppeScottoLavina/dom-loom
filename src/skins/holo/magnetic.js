import { extendSkin } from '../../core/skin.js';
import { pull } from '../../primitives/pull.js';

// The control stays rigid and the space around it falls in: its neighbours lean
// toward it and the band along its edge is squeezed. strength 0..0.8 → pull 0..2.
extendSkin('holo', {
  magnetic(scene, { rect, strength }) {
    const reach = Math.min(160, Math.max(48, Math.hypot(rect[2], rect[3]) * .8));
    pull(scene, rect, reach, strength * 2.5);
  },
});
