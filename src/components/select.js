// dom-loom/select: <select>, whose list opens for a pointer inside the stage, or over the
// page in a popover (dom-loom/popover) when the stage has no room under the select.
import '../core/index.js';
import './popover.js';
import { Selects } from '../behaviors/selects.js';
import { defineComponent } from '../core/behaviors.js';
import '../skins/holo/combobox.js';

defineComponent('selects', Selects, 28);
