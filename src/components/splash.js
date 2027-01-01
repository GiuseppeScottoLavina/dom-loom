// dom-loom/splash: a drop falls on what an element shows, and rings run out from it.
import '../core/index.js';
import { Splashes } from '../behaviors/splashes.js';
import { defineComponent } from '../core/behaviors.js';
import { placeOf } from '../engines/place.js';

defineComponent('splashes', Splashes, 64);

/** A drop on an element of a stage, where `at` says: an element, or [x, y] in the window. Resolves when it is calm. */
export function splash(el, { at, strength, color } = {}) {
  const stage = el?.closest?.('loom-stage');
  const splashes = stage?.behavior?.('splashes');
  if (!splashes) return Promise.resolve(false);
  let place = at;
  if (at && !Array.isArray(at)) {
    const box = placeOf(at);
    if (!box) return Promise.resolve(false);
    place = [box[0] + box[2] / 2, box[1] + box[3] / 2];
  }
  return splashes.play(el, { strength, color, point: place && stage.pointOf({ clientX: place[0], clientY: place[1] }) });
}
