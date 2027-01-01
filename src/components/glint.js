import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { Glints } from '../behaviors/glints.js';

defineComponent('glints', Glints, 78);

/** One pass of light over what an element of a stage shows. Resolves when it is over. */
export function glint(el, options) {
  return el?.closest?.('loom-stage')?.behavior?.('glints')?.play(el, options) ?? Promise.resolve(false);
}
