import { extendSkin } from '../../core/skin.js';
import { GLASS } from '../../primitives/glass.js';

extendSkin('holo', {
  glass(scene, { rect, band, gain, radius }) {
    scene.push(GLASS, rect, [band, gain, radius, 0]);
  },
});
