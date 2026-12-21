import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { Magnets } from '../behaviors/magnets.js';
import '../skins/holo/magnetic.js';

defineComponent('magnets', Magnets, 65);
