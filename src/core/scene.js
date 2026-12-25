// The scene the compositor draws, as plain numbers: items of 16 floats and a block of
// uniforms. Behaviours (through the skin) fill it every frame; the shader and the
// input mapper read the same numbers.

export const ITEM_FLOATS = 16; // header, rect, p, q: 4 x vec4f
export const INITIAL_ITEM_CAPACITY = 128;
export const UNIFORM_FLOATS = 68; // 17 x vec4f

// The displacement field: a grid of vec2 displacements (CSS px) over the whole canvas.
// Cell centres are spread over the canvas CSS width and height (core/math.js: fieldAt).
export const FIELD_COLS = 64;
export const FIELD_ROWS = 40;

// Blends of the paint primitives (PILL takes these and STENCIL; TONE BEHIND, OVER, INK, INVERT; FOCUS OVER, INK).
export const ADD = 0; // light added on top
export const BEHIND = 1; // paints the dark parts only: text and bright lines stay on top
export const OVER = 2; // ordinary alpha blend
export const INK = 3; // ink on paper: multiplies, so black stays black and white paper takes the colour
export const INVERT = 4; // reverses the picture (the colour is unused): ink turns paper-white, paper turns ink
export const STENCIL = 5; // paints all of the box and cuts text and bright lines out of it, dark; its glow is light

// Uniform slots (floats).
export const U = {
  viewport: 0, // backing w, h, css w, h
  count: 4, time: 5, dpr: 6, tail: 7, // tail: where the parts begin in the item buffer (Scene.extend)
  wipeActive: 8, wipeFront: 9, wipeBand: 10, wipeSlant: 11, // wipeActive: 1 with a cut, 2 without
  bg: 12, // rgb
  ghostCss: 16, // w, h, ready, lit (1: drawn as shown, with its lights; 0: the bare page)
  hot: 20, // rgb
  bootActive: 24, bootLine: 25,
  holo: 28, // rgb
  void: 32, // rgb: shown where no content is (beyond the edges)
  scope: 36, // x, y, w, h of a scoped transition (w = 0: the whole stage)
  wipeDir: 40, // 1: the blade runs left to right, -1: right to left
  wipeStyle: 41, // the kind of the primitive that styles the cut (0: the blade)
  lights: 42, // how many items paint light: the first entries of the reach buffer (core/reach.js)
  flights: 43, // how many items of a transition (GHOST, MORPH): the last entries of the reach buffer
  style: 44, // the skin's look: scan lines (0..1), chroma (0..1), crumble (0 | 1), hatch (0..1)
  present: 48, // the kinds in this frame's scene, as a bit mask: passes for absent kinds are skipped.
  // A float holds integers exactly only up to 2^24, so the mask takes the four slots 16 bits at a time:
  // kinds 0..15, 16..31, 32..47, 48..63.
  alpha: 52, // 1: the canvas is transparent (an overlay stage); the shader writes premultiplied alpha
  field: 56, // cols, rows, active (1: the displacement field is in use)
  offsets: 59, // how many items move the picture: the entries of the reach buffer after the lights
  source: 60, // css w, h of the live picture (a canvas that just changed size may still show an older one)
  glide: 64, // while the panel follows its content: its height now (0: at rest), its bottom edge, the live picture's height, the old one's
};

const ZERO = [0, 0, 0, 0];

/** Reusable scene buffer that grows as behaviours emit more primitives. */
export class Scene {
  constructor(capacity = INITIAL_ITEM_CAPACITY) {
    this.data = new Float32Array(capacity * ITEM_FLOATS);
    this.max = capacity;
    this.count = 0;
    this.mask = 0; // kinds 0..31
    this.maskHi = 0; // kinds 32..63
    this.tail = new Float32Array(0); // the parts, uploaded after the items
    this.tailCount = 0;
  }
  reset() {
    this.count = 0;
    this.mask = 0;
    this.maskHi = 0;
    this.tailCount = 0;
  }
  /**
   * Adds the parts of one item (63 at most, { rect, p, q, h } each): numbers of its own, past the
   * items, so that only the shader of its kind walks them and not every pass of every pixel.
   * Returns where they are, for a slot of the item: first * 64 + how many, from u.misc.w.
   */
  extend(parts) {
    const first = this.tailCount;
    const count = first + parts.length;
    if (count * ITEM_FLOATS > this.tail.length) {
      const grown = new Float32Array(Math.max(count, first * 2) * ITEM_FLOATS);
      grown.set(this.tail);
      this.tail = grown;
    }
    parts.forEach(({ rect, p, q, h }, i) => {
      const b = (first + i) * ITEM_FLOATS;
      this.tail.set(h, b);
      this.tail.set(rect, b + 4);
      this.tail.set(p, b + 8);
      this.tail.set(q, b + 12);
    });
    this.tailCount = count;
    return first * 64 + parts.length;
  }
  push(kind, rect, p = ZERO, q = ZERO, h1 = 0, h2 = 0, h3 = 0) {
    if (!kind) return;
    if (this.count === this.max) {
      const capacity = Math.max(1, this.max * 2);
      const grown = new Float32Array(capacity * ITEM_FLOATS);
      grown.set(this.data);
      this.data = grown;
      this.max = capacity;
    }
    const b = this.count++ * ITEM_FLOATS;
    const d = this.data;
    if (kind < 32) this.mask |= 1 << kind;
    else this.maskHi |= 1 << (kind - 32);
    d[b] = kind; d[b + 1] = h1; d[b + 2] = h2; d[b + 3] = h3;
    d[b + 4] = rect[0]; d[b + 5] = rect[1]; d[b + 6] = rect[2]; d[b + 7] = rect[3];
    d[b + 8] = p[0] ?? 0; d[b + 9] = p[1] ?? 0; d[b + 10] = p[2] ?? 0; d[b + 11] = p[3] ?? 0;
    d[b + 12] = q[0] ?? 0; d[b + 13] = q[1] ?? 0; d[b + 14] = q[2] ?? 0; d[b + 15] = q[3] ?? 0;
  }
}
