import { definePrimitive } from '../core/primitives.js';

/**
 * A rect that shows the picture from before a change (core/shader.js ghostPicture);
 * never an input target. h.y: crumble zone above the bottom edge (px); h.z: crumble
 * progress; h.w: 1 = the live page shows through the gaps. p: dx, dy (the old picture shown comes from (x + dx, y + dy)).
 */
export const GHOST = definePrimitive({ kind: 6, name: 'ghost' });
