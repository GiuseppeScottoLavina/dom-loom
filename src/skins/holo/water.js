// Holo: water.
import { extendSkin } from '../../core/skin.js';
import { WATER } from '../../primitives/water.js';

const DAYLIGHT = [0.82, 0.95, 1];

extendSkin('holo', {
  water(scene, { rect, strength, amount, time }, { colors }) {
    // Daylight through water, with a little of the skin's own colour in it.
    const tint = DAYLIGHT.map((c, i) => c * 0.7 + colors.holo[i] * 0.3);
    scene.push(WATER, rect, [strength * amount * 2.2, time, Math.min(strength, 1.6) * amount, 1], tint);
  },
});
