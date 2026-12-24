// What each pixel has to look at. The shader's costly walks (the lights, what moves the picture,
// the flights of a transition) do not go over the whole scene: they go over a list of the items that do it, each with
// the box outside which it does nothing. A pixel reads the box and skips the rest of the item.
import { ITEM_FLOATS, U } from './scene.js';

export const REACH_FLOATS = 8; // x0, y0, x1, y1 (CSS px), the item's index, 3 free
const FAR = 1e9;
const GHOST = 6;
const MORPH = 4;
// The cut looks for flights up to 18 px beside the pixel (core/shader.js, the push of the old page).
const PUSH = 20;

/** Where a flight shows: the element, its streak, and its place in the old and the new picture. */
function flightBox(d, b) {
  const x = d[b + 4], y = d[b + 5], w = d[b + 6], h = d[b + 7];
  const box = [x, y, x + w, y + h];
  if (Math.round(d[b]) !== MORPH) return box;
  const vx = d[b + 2], vy = d[b + 3];
  box[0] -= Math.max(vx, 0) + 1;
  box[1] -= Math.max(vy, 0) + 1;
  box[2] -= Math.min(vx, 0) - 1;
  box[3] -= Math.min(vy, 0) - 1;
  for (const [k, slack] of [[8, PUSH], [12, 0]]) {
    box[0] = Math.min(box[0], d[b + k] - slack);
    box[1] = Math.min(box[1], d[b + k + 1]);
    box[2] = Math.max(box[2], d[b + k] + d[b + k + 2] + slack);
    box[3] = Math.max(box[3], d[b + k + 1] + d[b + k + 3]);
  }
  return box;
}

/**
 * Fills `out` with the lights of the scene, then what moves the picture, then the flights, each in
 * the scene's order, and their counts in the uniforms. An item takes two places at most (a flight
 * neither paints light nor moves the picture), so `out` is as large as the items.
 * `lights` and `moves` are of the shader that draws the frame, by kind (primitives.js).
 */
export function listReach({ data, count }, { lights, moves }, uniforms, out) {
  let n = 0;
  const add = (i, box) => {
    const b = n++ * REACH_FLOATS;
    if (box) out.set(box, b);
    else { out[b] = out[b + 1] = -FAR; out[b + 2] = out[b + 3] = FAR; }
    out[b + 4] = i;
  };
  const rect = (b) => [data[b + 4], data[b + 5], data[b + 4] + data[b + 6], data[b + 5] + data[b + 7]];
  for (let i = 0; i < count; i++) {
    const b = i * ITEM_FLOATS;
    const kind = Math.round(data[b]);
    const light = lights[kind];
    if (light) add(i, light.reach === 'rect' ? rect(b) : light.reach?.(data, b));
  }
  uniforms[U.lights] = n;
  for (let i = 0; i < count; i++) {
    const b = i * ITEM_FLOATS;
    if (moves[Math.round(data[b])]) add(i, rect(b));
  }
  uniforms[U.offsets] = n - uniforms[U.lights];
  const flights = n;
  for (let i = 0; i < count; i++) {
    const b = i * ITEM_FLOATS;
    const kind = Math.round(data[b]);
    if (kind === GHOST || kind === MORPH) add(i, flightBox(data, b));
  }
  uniforms[U.flights] = n - flights;
}
