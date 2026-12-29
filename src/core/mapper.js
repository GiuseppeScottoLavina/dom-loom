// The input mapper: the JavaScript twin of the shader. For a point of the presented
// picture it answers which point of the live content is shown there (or null where
// no element is), with the numbers of the frame that was presented. Each primitive
// brings its own twin (src/primitives/*); this file runs them in the shader's order.
import { fieldAt, inside } from './math.js';
import { mapperTables } from './primitives.js';
import { ITEM_FLOATS, U } from './scene.js';

const MORPH = 4;
const GHOST = 6;

export { fieldAt };

const NO_CTX = { uniforms: null, field: null };

/**
 * Total displacement at (x, y): the source point shown there is (x + ox, y + oy).
 * ctx = { uniforms, field } is handed to every twin (the numbers of the presented frame).
 */
export function offsetAt(x, y, items, count, out = { x: 0, y: 0 }, ctx = NO_CTX, tables = mapperTables()) {
  const { offsets } = tables;
  const acc = { x: 0, y: 0 };
  for (let i = 0; i < count; i++) {
    const b = i * ITEM_FLOATS;
    const js = offsets[Math.round(items[b])];
    if (!js || !inside(x, y, items[b + 4], items[b + 5], items[b + 6], items[b + 7])) continue;
    js(x, y, items, b, acc, ctx);
  }
  out.x = acc.x;
  out.y = acc.y;
  return out;
}

function coveredBy(kind, x, y, items, count) {
  for (let i = 0; i < count; i++) {
    const b = i * ITEM_FLOATS;
    if (Math.round(items[b]) === kind && inside(x, y, items[b + 4], items[b + 5], items[b + 6], items[b + 7])) return true;
  }
  return false;
}

/**
 * While something opens, its elements are in the page before the picture shows them: the point
 * a press means there, null where the picture shows what is gone, or undefined where the
 * presented picture decides (mapThrough).
 * `opening` is what the stage was opening or shutting in that frame:
 * - rects: where a list unfolds or folds, a value rolls: what lands there is already there;
 * - slide: a <details>. Below its summary (`line`) the picture still shows what comes after it,
 *   `by` px away from where it is now. Over the body that is not uncovered yet (`shown`: how much
 *   of it is), a press on one of those controls (`rest`: their rects now) goes to that control,
 *   any other to the body. `pending`: the picture is from before the change.
 *   With `moves` ([from, by], down the column) only the wait for the new picture is mapped: what
 *   the old one shows from `from` down is now `by` px lower (null: it is gone).
 */
export function mapOpening(x, y, uniforms, opening) {
  if (!opening) return undefined;
  for (const [rx, ry, rw, rh] of opening.rects) if (inside(x, y, rx, ry, rw, rh)) return { x, y };
  const s = opening.slide;
  if (!s || x < s.column[0] || x > s.column[0] + s.column[1] || y < s.line) return undefined;
  if (s.moves) {
    const move = s.pending ? s.moves.findLast(([from]) => y >= from) : null;
    if (!move) return undefined;
    return move[1] === null ? null : { x, y: y + move[1] };
  }
  const past = y >= s.line + s.by;
  if (past && !s.pending) return undefined;
  const to = s.open ? y + s.by - s.shown : y - s.by;
  if (past) return to <= uniforms[U.viewport + 3] ? { x, y: to } : undefined;
  if (!s.open) return s.pending ? null : undefined;
  // (Turned back on its way: the picture from before shows some of it already.)
  if (y < s.line + s.shown) return s.pending ? { x, y } : undefined;
  return s.rest.some(([rx, ry, rw, rh]) => inside(x, to, rx, ry, rw, rh)) ? { x, y: to } : { x, y };
}

/**
 * The source point that the presented pixel (x, y) shows, in canvas CSS px, or null
 * where it shows no live element (the old page of a transition). The boot sweep is
 * only seen: below its line the page is where it was before the stage started, and a
 * press there reaches it.
 * `field` is the displacement field of that frame (a copy), or null where it is off.
 */
export function mapThrough(x, y, uniforms, items, count, field = null, tables = mapperTables()) {
  // A view (an overlay's zoom) moves the whole frame: the point the pixel shows, first.
  for (const def of tables.views ?? []) {
    for (let i = 0; i < count; i++) {
      const b = i * ITEM_FLOATS;
      if (Math.round(items[b]) === def.kind) ({ x, y } = def.view.js(x, y, items, b));
    }
  }
  // What a post primitive hides (an overlay that is still opening) takes no input.
  for (const def of tables.posts) {
    for (let i = 0; i < count; i++) {
      const b = i * ITEM_FLOATS;
      if (Math.round(items[b]) === def.kind && def.post.js(x, y, items, b) === false) return null;
    }
  }
  const w = uniforms[U.viewport + 2];
  const h = uniforms[U.viewport + 3];
  if (uniforms[U.wipeActive] > 0.5) {
    // Pictures drawn over the cut (shards) are on top of everything and take no input.
    for (const def of tables.pictures) {
      if (!def.picture.transition) continue;
      for (let i = 0; i < count; i++) {
        const b = i * ITEM_FLOATS;
        if (Math.round(items[b]) === def.kind && def.picture.js(x, y, items, b) === null) return null;
      }
    }
    for (let i = 0; i < count; i++) {
      const b = i * ITEM_FLOATS;
      if (Math.round(items[b]) !== MORPH) continue;
      const rx = items[b + 4], ry = items[b + 5], rw = items[b + 6], rh = items[b + 7];
      if (!inside(x, y, rx, ry, rw, rh)) continue;
      const u = (x - rx) / rw;
      const v = (y - ry) / rh;
      return { x: items[b + 12] + u * items[b + 14], y: items[b + 13] + v * items[b + 15] };
    }
    // Under the flights, what has left the page (still crumbling) takes no input.
    if (coveredBy(GHOST, x, y, items, count)) return null;
    const scoped = uniforms[U.scope + 2] > 0;
    const sx = scoped ? uniforms[U.scope] : 0;
    const sy = scoped ? uniforms[U.scope + 1] : 0;
    const sw = scoped ? uniforms[U.scope + 2] : w;
    const sh = scoped ? uniforms[U.scope + 3] : h;
    if (inside(x, y, sx, sy, sw, sh)) {
      const slant = uniforms[U.wipeSlant];
      const lx = uniforms[U.wipeDir] < 0 ? sw - (x - sx) : x - sx;
      const s = (lx + (y - sy) * slant) / (sw + sh * slant);
      const front = uniforms[U.wipeFront];
      const style = tables.cuts[Math.round(uniforms[U.wipeStyle])];
      if (style) {
        // A registered style decides: null shows the old page, anything else the live one.
        if (style(x, y, [sx, sy, sw, sh], s, front, uniforms[U.wipeDir] < 0 ? -1 : 1, uniforms) === null) return null;
      } else if (s > front) return null;
    }
  } else {
    // Pictures that replace the live one, in the shader's order, then ghosts.
    let moved = false;
    for (const def of tables.pictures) {
      for (let i = 0; i < count && !moved; i++) {
        const b = i * ITEM_FLOATS;
        if (Math.round(items[b]) !== def.kind) continue;
        const r = def.picture.js(x, y, items, b);
        if (r === undefined) continue;
        if (r === null) return null;
        if (r.final) return { x: r.x, y: r.y };
        x = r.x;
        y = r.y;
        moved = true;
      }
      if (moved) break;
    }
    if (!moved && coveredBy(GHOST, x, y, items, count)) return null;
  }
  const o = offsetAt(x, y, items, count, undefined, { uniforms, field }, tables);
  const sx = x + o.x;
  const sy = y + o.y;
  // Content moved in from beyond the edges is empty space.
  if (sx < -0.5 || sy < -0.5 || sx > w + 0.5 || sy > h + 0.5) return null;
  return { x: Math.min(Math.max(sx, 0), w), y: Math.min(Math.max(sy, 0), h) };
}
