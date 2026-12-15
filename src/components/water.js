// dom-loom/water: [water] elements lie under moving water: a slow swell and caustics, at rest when nobody is there.
import '../core/index.js';
import { Waters } from '../behaviors/waters.js';
import { defineComponent } from '../core/behaviors.js';
import '../skins/holo/water.js';

defineComponent('waters', Waters, 63);
