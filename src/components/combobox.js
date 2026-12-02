// dom-loom/combobox: <input list> with its <datalist>: a listbox inside the stage, or over the
// page in a popover (dom-loom/popover) when the stage has no room under the field.
import '../core/index.js';
import './popover.js';
import { Combos } from '../behaviors/combos.js';
import { defineComponent } from '../core/behaviors.js';
import '../skins/holo/combobox.js';

defineComponent('combos', Combos, 28);
