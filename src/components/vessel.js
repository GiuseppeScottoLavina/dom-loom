// dom-loom/vessel: [vessel] elements: a stacked chart whose layers pour from one level to the next.
import '../core/index.js';
import { Vessels } from '../behaviors/vessels.js';
import { defineComponent } from '../core/behaviors.js';
import '../skins/holo/vessel.js';

defineComponent('vessels', Vessels, 32);
