import { extendSkin } from '../../core/skin.js';
import { radial } from '../../primitives/radial.js';

extendSkin('holo', {
  magnetic(scene, { rect: [x, y, w, h], strength }) {
    radial(scene, x + w / 2, y + h / 2, Math.max(64, Math.hypot(w, h) * .95), strength);
  },
});
