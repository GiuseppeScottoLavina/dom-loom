import { isListMutation } from './list-elements.js';
import { noteStart, scheduleLazyStage, putOffStarts } from './lazy-stage.js';
import { behaviorList } from './behaviors.js';
import { createCompositor, warmCompositor } from './compositor.js';
import { wordFor } from './strings.js';
import { GHOST } from '../primitives/ghost.js';
import { MATERIALIZE, arrivalFront } from '../primitives/materialize.js';
import { MORPH } from '../primitives/morph.js';
import { SHIFT } from '../primitives/shift.js';
import { primitives } from './primitives.js';
import { FIELD_COLS, FIELD_ROWS, Scene, U, UNIFORM_FLOATS } from './scene.js';
import { canvasOf, encode } from './pixels.js';
import { loadRuntime, onRefused, runtimeMode, sharedDevice } from './runtime.js';
import { audio } from './audio.js';
import { clipsIn } from './clips.js';
import { Drum } from './drum.js';
import { CONTROLS, TAP_PX, keepPresses, pageMoved } from './moved-press.js';
import { getSkin, hexColour } from './skin.js';
import { clamp01, easeInOutCubic, easeOutBack, easeOutCubic } from './spring.js';

const ElementBase = globalThis.HTMLElement ?? class {};
const BELOW = 1e5;
const VALUE_ATTRIBUTES = new Set(['value', 'max', 'min', 'low', 'high', 'optimum']);
const ZERO4 = [0, 0, 0, 0];

function changesControls(record) {
  if (record.type === 'attributes') return !VALUE_ATTRIBUTES.has(record.attributeName);
  if (record.type !== 'childList') return false;
  for (const node of record.addedNodes) if (node.nodeType === 1) return true;
  for (const node of record.removedNodes) if (node.nodeType === 1) return true;
  return false;
}

function union(rects) {
  if (!rects.length) return null;
  const l = Math.min(...rects.map((r) => r[0]));
  const t = Math.min(...rects.map((r) => r[1]));
  const r = Math.max(...rects.map((r) => r[0] + r[2]));
  const b = Math.max(...rects.map((r) => r[1] + r[3]));
  return [l, t, r - l, b - t];
}

const FLIGHT_MS = 720;
const MAX_KEYED = 12;
const MAX_MOVERS = 48;
const EXIT_MS = 420;
// A stage in a page stage's view, in Safari on the polyfill, has its copy for the page's
// transition made once it has drawn nothing new for this long (see _copy).
const COPY_QUIET_MS = 500;
// A page stage over the polyfill keeps its canvas and its effect host this long after a transition:
// at rest they hold some 20 MB of GPU memory (80 more at density 2), and a transition that makes
// them again costs about 50 ms more before it starts.
const KEEP_MS = 30000;
// A press on the old view while its picture is made holds the change of view this long at most;
// one elsewhere in the page, this long from its start.
const PRESS_MS = 1200;
// The longest side of the picture Chrome takes of an element for its view transition.
const PICTURE_MAX = 16384;
// Room under a stage in that picture, px: more than any address bar (see #activatePage).
const PICTURE_ROOM = 120;
const PAGE_START_MS = 1000; // a page stage's change of view waits this long for the GPU
// Safari sends the click of a tap 100 to 160 ms after the finger has left (measured on iPadOS
// 27.2), to what is under the point by then. A tap with no click (on plain text) ends after this.
const CLICK_MS = 300;
const ARM_MS = 4000;
const ARRIVE_MS = 520;
const UNFOLD_MS = 240;
// A stage in view this long before it could start gets no line of light: it would come late.
const LATE_SWEEP_MS = 500;
// Over the polyfill, how long a stage that gets shorter waits for its next picture (see #followHeight).
const SHORTER_MS = 500;
/** How long atRest waits for a stage that never rests. */
const REST_MS = 4000;
// Over the polyfill, how long a starting stage waits for its first picture, and then for the one
// in the WebGPU look (see #enhance), before it goes on without it.
const FIRST_PICTURE_MS = 3000;
const SWITCH_PICTURE_MS = 3000;
// The most canvas pixels per CSS pixel of a stage at rest. On Chrome's own HTML-in-Canvas the GPU draws
// the content; the polyfill draws it on the main thread, and no sharper than 3.
const DENSITY = { native: 4, polyfill: 3 };

/** Whether the page runs on the browser's own HTML-in-Canvas. */
const isNative = () => String(runtimeMode() ?? '').startsWith('native');

/**
 * So many pixels of the screen, in CSS pixels. A layout rounds down to 1/64 of one: 704 / 2.625 px were
 * 703.98 of them, and could take 703 on the screen. So a length that is no whole 1/64 gets a hair more.
 */
const screenPixels = (count) => {
  const px = count / devicePixelRatio;
  return Number.isInteger(px * 64) ? px : px + 0.005 / devicePixelRatio;
};

/**
 * A length in CSS pixels, rounded up to whole pixels of the screen. Chrome's own HTML-in-Canvas
 * scales the content to the canvas, which has whole pixels: 703.5 px of content drawn 704 px tall had
 * every line of text blurred.
 */
const wholePixels = (px) => screenPixels(Math.ceil(px * devicePixelRatio - 0.02));

/**
 * offsetHeight, clientWidth or clientHeight of a box with its fraction (they are rounded), whatever
 * its transform.
 */
function exact(el, name) {
  const style = getComputedStyle(el);
  const side = name.endsWith('Width') ? 'width' : 'height';
  const ends = side === 'width' ? ['Left', 'Right'] : ['Top', 'Bottom'];
  const px = (property) => parseFloat(style[property]) || 0;
  const border = ends.reduce((sum, end) => sum + px(`border${end}Width`), 0);
  let size = px(side);
  if (style.boxSizing !== 'border-box') size += ends.reduce((sum, end) => sum + px(`padding${end}`), border);
  if (name.startsWith('client')) size -= border;
  return Math.abs(size - el[name]) < 1 ? size : el[name];
}

/**
 * A shape that was already flowing keeps its pace and slows down to the end, instead of starting
 * from rest: how far to tell a style whose shader eases in and out (smoothstep) for that.
 */
function flowsOn(k) {
  const eased = 1 - (1 - k) * (1 - k);
  return 0.5 - Math.sin(Math.asin(1 - 2 * eased) / 3);
}

/** Where a keyed element is, `ms` into its flight from a to b: an arc, not a line. */
function flight(a, b, index, ms) {
  const k = clamp01(ms / FLIGHT_MS);
  const m = easeOutBack(k, 1.1);
  const r = [0, 1, 2, 3].map((j) => a[j] + (b[j] - a[j]) * m);
  const dx = b[0] + b[2] / 2 - a[0] - a[2] / 2;
  const dy = b[1] + b[3] / 2 - a[1] - a[3] / 2;
  const dist = Math.hypot(dx, dy);
  if (dist > 1) {
    // Alternate sides, so that several flights fan out instead of stacking.
    const lift = Math.sin(Math.PI * clamp01(m)) * Math.min(dist * 0.22, 90) * (index % 2 ? -1 : 1);
    r[0] += (-dy / dist) * lift;
    r[1] += (dx / dist) * lift;
  }
  return r;
}

/** How far what the old picture shows has gone in the new layout, down a column of <details> (see mapOpening). */
function movesOf(parts) {
  const moves = [];
  for (const { was, from, line, height, open } of parts) {
    // The body, as far as it is shown, then what is under it.
    moves.push([was, open ? line - was : null], [was + from, line + (open ? height : 0) - was - from]);
  }
  return moves;
}

/** Whether an element's box holds an event's point. */
function isAt(el, { clientX: x, clientY: y }) {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return x >= left && x < right && y >= top && y < bottom;
}

async function painted(compositor, version, signal, height) {
  if (!(await compositor.waitForSource(version, 600, signal, height)) || signal.aborted) return false;
  // Give the polyfill one more frame to present the new picture.
  return new Promise((resolve) => {
    const id = requestAnimationFrame(() => {
      signal.removeEventListener('abort', abort);
      resolve(true);
    });
    const abort = () => {
      cancelAnimationFrame(id);
      resolve(false);
    };
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** The last frame drawn by a stage that is not a page stage: when, and whether it is in motion. */
const live = { at: 0, moving: false };

/**
 * Resolves in a task of its own after the next frame; while another stage is in motion, after a
 * frame that stage drew in (one more, at 30 frames a second). What a page stage does between two
 * pictures takes a frame or two of the main thread: right after a draw of a nav's press it is
 * hidden in the pause before the next one, anywhere else it adds to it. In a page that draws no
 * frames it resolves soon all the same.
 */
async function afterLiveFrame() {
  const since = performance.now();
  for (let i = 0; i < 2; i++) {
    const shown = await new Promise((resolve) => {
      const timer = setTimeout(resolve, 100, false);
      requestAnimationFrame(() => {
        clearTimeout(timer);
        setTimeout(resolve, 0, true);
      });
    });
    if (!shown || !live.moving || live.at > since) return;
  }
}

function parseRgb(value) {
  const m = value.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map((n) => Number(n) / 255) : [1, 1, 1];
}

/**
 * Stylesheets that arrive after a stage has started (a bundler's dev server injects them as
 * its modules run, a theme loaded later, a stylesheet edited in place), or that the page has and
 * are still on their way (Safari runs a module without waiting for them), may set the skin's
 * tokens: the stages read their colours again ('loom-styles' on the document), once a frame.
 */
let styleWatch = null;
function watchStyles() {
  if (styleWatch || typeof MutationObserver === 'undefined' || !document.head) return;
  let frame = 0;
  const changed = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      document.dispatchEvent(new Event('loom-styles'));
    });
  };
  const follow = (link) => {
    if (/\bstylesheet\b/i.test(link.rel)) link.addEventListener('load', changed, { once: true });
  };
  styleWatch = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData' || record.target.localName === 'style') changed();
      for (const node of record.addedNodes) {
        if (node.localName === 'style') changed();
        else if (node.localName === 'link') follow(node);
      }
    }
  });
  for (const link of document.querySelectorAll('link')) if (!link.sheet) follow(link);
  styleWatch.observe(document.head, { childList: true, subtree: true, characterData: true });
}

function moveSource(parent, source, before = null) {
  const root = source.getRootNode();
  if (parent.moveBefore && source.isConnected && parent.isConnected && root === parent.getRootNode()) {
    parent.moveBefore(source, before);
    return;
  }
  let active = root.activeElement;
  if (!active || !source.contains(active)) active = null;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  parent.insertBefore(source, before);
  const doc = source.ownerDocument;
  if (active?.isConnected && (!doc.activeElement || doc.activeElement === doc.body)) active.focus({ preventScroll: true });
}

/**
 * The stages that have started, for a window that gets wider or narrower: their widths are asked
 * again all together, a layout a step however many they are. The canvases have widths in pixels, and
 * a grid column or a flex row with one in it cannot get narrower than that by itself.
 */
const started = new Set();
let windowWidth = 0;
let sameDensity = null;
function followWindow() {
  const turned = innerWidth !== windowWidth;
  windowWidth = innerWidth;
  followDensity();
  LoomStage._follow([...started], turned);
}
/** A window dragged to a screen of another density has the same size: no resize event tells. */
function followDensity(on = true) {
  sameDensity?.removeEventListener('change', followWindow);
  sameDensity = on ? matchMedia(`(resolution: ${devicePixelRatio}dppx)`) : null;
  sameDensity?.addEventListener('change', followWindow);
}
function follow(stage, signal) {
  if (!started.size) {
    windowWidth = innerWidth;
    globalThis.addEventListener('resize', followWindow, { passive: true });
    followDensity();
  }
  started.add(stage);
  signal.addEventListener('abort', () => {
    started.delete(stage);
    if (started.size) return;
    globalThis.removeEventListener('resize', followWindow);
    followDensity(false);
  }, { once: true });
}

onRefused((error) => LoomStage._refused([...started], error));

/** The holds of the regions below: the last one lets go. */
const toastHolds = new WeakMap();

/**
 * The page's toasts stand on the bottom of the viewport: a region that loses one would get
 * shorter from the top at once, and those that stay, which do not move on the screen, would
 * seem to have moved in it (they would fly, covered by what crumbles, and take no clicks).
 * The region keeps its height until the motion ends. Returns what lets it go: at the start of
 * a frame, because the motion can end while sizes are being observed (a ResizeObserver loop).
 */
function holdToasts(region) {
  if (region?.getAttribute('toasts') !== 'viewport') return () => {};
  const hold = {};
  toastHolds.set(region, hold);
  region.style.minHeight = `${region.offsetHeight}px`;
  return () => requestAnimationFrame(() => {
    if (toastHolds.get(region) === hold) region.style.minHeight = '';
  });
}

/** The next frame; a moment later in a tab that is not shown, which has none. */
const nextFrame = () => new Promise((resolve) => {
  const late = setTimeout(resolve, 250);
  requestAnimationFrame(() => {
    clearTimeout(late);
    resolve();
  });
});

/**
 * <loom-stage>: a region of ordinary HTML drawn through one WebGPU compositor.
 * The children stay the real, accessible, focusable elements; the stage adds motion
 * and light on top and maps the pointer through whatever the picture does.
 */
export class LoomStage extends ElementBase {
  #source = null;
  /** The density of the screen that the size of the content is made for (see #onPixels). */
  #density = 0;
  /** The width of the stage that the canvas was given (see #setWidth). */
  #given = 0;
  #canvas = null;
  #host = null;
  #compositor = null;
  #behaviors = [];
  #instances = new Map();
  #listeners = null;
  #scene = new Scene();
  #uniforms = new Float32Array(UNIFORM_FLOATS);
  #animating = false;
  #domFrame = 0;
  #lastDomFrame = null;
  #transition = null;
  #visual = null;
  #queuedUpdates = 0;
  #reflow = null;
  #glide = null; // the stage's height on its way to its content's (see #holdHeight)
  #uncovered = null; // { el, shown }: what the panel makes room for, and how much of it shows (see #makeRoom)
  #starting = null; // what a page stage's transition waits for before its first picture
  #slides = []; // what the frame draws away from its place: [x, y, width, height, by], y and height in the layout, `by` px lower
  #shortens = false; // the content is shorter than its picture, and the canvas waits for the next one
  #hugs = null; // whether the stage is as wide as its content (a flex item, an inline block); null: not asked yet
  #widthLate = false; // its content changed while it was hidden or in motion: its width follows after that
  #unasked = false; // the window got wider or narrower while it was hidden, or it started there: its width is not known
  #settling = false; // that is over, and the canvas has not been drawn at its own height yet
  #armed = null;
  #changes = []; // rolls and overlay unfolds: pictures from before a change, animated
  #arrivals = []; // elements assembling block by block
  #arrivalHolds = new Set(); // where something is on its way to: arrivals waiting for something to land on them
  #flights = [];
  #plain = null; // { after }: over the polyfill, a starting stage draws its picture alone until one newer than version `after` (see #enhance)
  #boot = null; // { start, over, wait, parked, due }: over, the line of light passes over content that stays on screen;
  // wait: it starts only once the stage is in view (parked meanwhile, drawing no frames);
  // due: it was in time when the stage's first picture was asked for, and runs however long that takes
  #viewWait = null; // stops listening for the scroll that brings a parked line into view
  #seenAt = null; // since when the stage has been in view (#inView), before it started
  #seen = null; // the observer that notes it
  #allowed = null;
  #colors = null;
  #ctx = null;
  #sourceRect = null;
  #scale = { rect: null, x: 1, y: 1 };
  /** Pointers pressed on the stage and not released yet: its content does not move into the canvas under one. */
  #pressing = new Map(); // pointer id -> { at, own, timer }: see #trackPresses
  #pressEnded = null;
  /** A press that began on the bare canvas before the first frame: its pointer, and where it ended. */
  #split = null;
  #swapPress = null; // a press while the browser holds the picture of the view: see #trackSwapPresses
  /** Disconnected in a move that may connect it again in the same task (no moveBefore). */
  #parked = false;
  /** A page stage: a transition under way, and what to put back after it. */
  #paging = false;
  #turn = null; // a page stage's change of view under way, and the views asked for meanwhile: see #pageTransition
  #frozen = false; // in the view of a page stage that shows it as a picture: draws no frame of its own
  #frozenStages = []; // the stages a page stage froze for its transition, and the hosts it paused
  #turning = false; // a page stage with its view in its canvas, in Chrome's own HTML-in-Canvas: the stages in it rest
  #leaving = null; // the paused hosts of the view that leaves, until the update
  #clips = []; // what gives the clipped elements of a view their own opacity again (see clips.js)
  #showStages = null; // lets the stages of the view that leaves take new pictures again (see #keepStages)
  #shadow = null; // the inline box-shadow of a page stage, while a transparent one is under it (see #activatePage)
  #short = null; // { above, full, inline }: a tall page stage, no taller than the screen for a moment (see #shorten)
  #swap = null; // the view transition that holds the screen while the view goes into its canvas
  #kept = null; // a page stage over the polyfill: its canvas, its effect host and its compositor, paused between transitions
  #keepTimer = 0;
  #updated = null; // resolves when the update of the transition under way starts
  #news = 0; // frames that drew something new: motion, or a new picture of the content
  #copy = null; // the copy of _copy, while it is what the stage shows
  #copyTimer = 0;
  #pageInner = false;
  #pageRestore = null;
  #observers = [];
  #generation = 0;
  #audio = false;
  #syncFrame = 0;
  #fullSync = false;
  #registryWake = null;
  #customSync = [];
  #contentSync = [];
  #dirtyControls = new Map();
  #ready = Promise.resolve('dom');
  #startEnhancement = null;
  // Ends with the canvas: what follows its size, and a lazy start still to come.
  #run = null;
  #press = null; // the last pointer press: where an exit bursts from
  #motion = null;

  /**
   * A displacement field for behaviours to write: a grid of cols x rows vec2 in CSS px
   * (row by row, x then y) over the whole canvas. While `active` is false the shader
   * ignores it. Call changed() after writing: it uploads the grid and wakes the stage.
   */
  field = {
    cols: FIELD_COLS,
    rows: FIELD_ROWS,
    data: new Float32Array(FIELD_COLS * FIELD_ROWS * 2),
    active: false,
    dirty: true, // @internal: the compositor uploads the grid when this is set
    changed: () => {
      this.field.dirty = true;
      this.wake();
    },
  };

  static get observedAttributes() {
    return ['skin', 'loading', 'fps', 'static'];
  }

  attributeChangedCallback(name, before, now) {
    if (name === 'static' && (before === null) !== (now === null)) this.#switchRenderer();
    if (name === 'skin' && this.#source) this.#restyle();
    if (name === 'loading' && this.getAttribute('loading') !== 'lazy') this.#startEnhancement?.();
    if (name === 'fps') this.#capFrames();
  }

  /**
   * A page stage (the `page` attribute): around an app's main view. At rest it is plain HTML:
   * no canvas, no compositor, no skin. A transition draws the visible part of the view, and
   * gives the page back when it ends.
   */
  get page() {
    return this.getAttribute('page') !== null;
  }

  /**
   * How many canvas pixels per CSS pixel a page stage draws its view with while it changes
   * view: the `transition-dpr` attribute (a number above 0), capped at the display's and at 2. Without
   * it: 1 on the polyfill, where the pictures of the old and the new view are made on the main
   * thread (a quarter of the pixels of a DPR-2 screen, measured on an iPad: from 22 frames lost
   * to 9 while the old view's picture was made), and the display's own density over a
   * browser's own HTML-in-Canvas, which draws them on the GPU. Every other stage keeps the
   * display's density (see DENSITY), and a page stage at rest is plain HTML.
   */
  get transitionDpr() {
    return this.#turnDpr(String(runtimeMode() ?? this.dataset.mode ?? '').startsWith('native'));
  }

  #turnDpr(native) {
    const value = parseFloat(this.getAttribute('transition-dpr') ?? '');
    // In motion, more than 2 pixels per CSS pixel cost more than they show.
    const full = Math.min(devicePixelRatio || 1, 2);
    if (value > 0) return Math.min(value, full);
    return native ? full : Math.min(1, full);
  }

  /** Sets the `transition-dpr` attribute; null, 0 or false removes it (the default). */
  set transitionDpr(value) {
    if (!(value > 0)) this.removeAttribute('transition-dpr');
    else this.setAttribute('transition-dpr', String(value));
  }

  /**
   * The most frames a second the stage draws: the `fps` attribute on it, or on the nearest
   * element around it (an app sets it once, on <html>). 0 without one: the display's rate.
   */
  get fps() {
    const cap = parseInt(this.closest('[fps]')?.getAttribute('fps') ?? '', 10);
    return cap > 0 ? Math.min(cap, 240) : 0;
  }

  /** Sets the `fps` attribute; 0, false or null removes it. */
  set fps(value) {
    if (!(value > 0)) this.removeAttribute('fps');
    else this.setAttribute('fps', String(Math.round(value)));
  }

  /** A stage in a dialog or a popover, and a bare one, show the page around their panel. */
  #alphaMode() {
    return this.overlay || this.hasAttribute('bare') ? 'premultiplied' : 'opaque';
  }

  /** The cap goes on the canvas, where the renderer paces the frames. */
  #capFrames(canvas = this.#canvas) {
    const cap = canvas ? this.fps : 0;
    if (cap) canvas.setAttribute('framecap', String(cap));
    else canvas?.removeAttribute('framecap');
  }

  /** A stage in a dialog or a popover: transparent around its panel (the `overlay` attribute). */
  get overlay() {
    return this.hasAttribute('overlay');
  }

  /**
   * Sets the `overlay` attribute: true or '' for a line of light, 'left', 'right', 'top' or
   * 'bottom' for an edge; false or null removes it. Frameworks that set properties (React 19,
   * Vue) go through here.
   */
  set overlay(value) {
    if (value === false || value == null) this.removeAttribute('overlay');
    else this.setAttribute('overlay', value === true ? '' : String(value));
  }

  /** Adds a listener on another element that is removed with the stage. */
  listenOn(target, type, listener, options = {}) {
    target.addEventListener(type, listener, { ...options, signal: this.#listeners.signal });
  }

  /** @internal Observe a component's host for the lifetime of this connection. */
  observe(target, options, callback) {
    const observer = new MutationObserver(callback);
    observer.observe(target, options);
    this.#observers.push(observer);
  }

  /** The skin that draws this stage: its `skin` attribute, or the default one. */
  get skin() {
    return getSkin(this.getAttribute('skin'));
  }

  /** Sets the `skin` attribute to a skin's name (null removes it: the default skin). */
  set skin(name) {
    if (name == null || name === false || name === '') this.removeAttribute('skin');
    else this.setAttribute('skin', typeof name === 'object' ? name.name : String(name));
  }

  /** The element that holds the stage's content (it moves into the canvas on the GPU path). */
  get source() {
    return this.#source;
  }
  /** Resolves with 'webgpu' once the compositor draws the stage, or 'dom'. */
  get ready() {
    this.#startEnhancement?.();
    return this.#ready;
  }
  get gpu() {
    return Boolean(this.#compositor);
  }
  get reduced() {
    return Boolean(this.#motion?.matches);
  }

  connectedCallback() {
    // Moved and put back in the same task, where moveBefore is missing: it never left.
    if (this.#parked) {
      this.#parked = false;
      return;
    }
    if (!this.#source) {
      const existing = this.querySelector(':scope > .loom-source, :scope > canvas > .loom-source');
      this.#source = existing ?? document.createElement('div');
      if (!existing) {
        this.#source.className = 'loom-source';
        this.#source.append(...this.childNodes);
        this.append(this.#source);
      }
    }
    this.dataset.renderer = 'dom';
    this.#motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.#listeners = new AbortController();
    keepPresses(this.#listeners.signal);
    this.#readColors();
    this.listenOn(this.#motion, 'change', () => this.wake());
    watchStyles();
    this.listenOn(document, 'loom-styles', () => {
      this.#readColors();
      this.wake();
    });
    if (this.page) {
      this.#connectPage();
      return;
    }

    // A skin registered later, or redefined, applies at once.
    document.addEventListener('loom-skin', (e) => {
      if (e.detail?.name !== this.skin?.name) return;
      if (e.detail.hooksOnly) this.#wakeAfterRegistration();
      else this.#restyle();
    }, { signal: this.#listeners.signal });
    this.listen('pointerdown', (e) => {
      this.#unlockAudio();
      this.#press = { point: this.pointOf(e), at: performance.now() };
      this.#split = e.target === this.#canvas && this.#undrawn() ? { id: e.pointerId, end: null } : null;
    }, { capture: true });
    this.#trackPresses();
    this.#trackPressesPastEdge();
    this.listenGlobal('pointerup', (e) => {
      if (this.#split?.id === e.pointerId) this.#split.end = e.target;
    }, { capture: true });
    this.listenGlobal('pointercancel', () => (this.#split = null), { capture: true });
    this.listen('keydown', () => this.#unlockAudio(), { capture: true });
    this.listen('click', this.#forwardSplit, { capture: true });
    this.listen('click', (e) => this.#guardHold(e), { capture: true });
    const connection = this.#listeners.signal;
    this.listen('reset', () => setTimeout(() => {
      if (!connection.aborted) this.#sync();
    }), { capture: true });

    this.#instances = new Map();
    this.#behaviors = [];
    this.#customSync = [];
    this.#contentSync = [];
    for (const [name, definition] of behaviorList()) this.#installBehavior(name, definition, this.#behaviors.length);
    // A component imported later (a lazy chunk) joins the stages already running.
    document.addEventListener('loom-behaviors', ({ detail }) => {
      this.#installBehavior(detail.name, detail.definition, detail.index, true);
      this.#wakeAfterRegistration();
    }, { signal: this.#listeners.signal });

    for (const button of this.#source.querySelectorAll('button[hold]')) this.#describeHold(button);
    this.#observe();
    this.#begin();
  }

  /** Starts the compositor, or waits for the time to (a lazy stage). */
  #begin() {
    const generation = ++this.#generation;
    const { signal } = this.#run = new AbortController();
    this.#noteSeen();
    if ((this.getAttribute('loading') === 'lazy' || this._held) && typeof this.ownerDocument?.defaultView?.IntersectionObserver === 'function') {
      this.#startEnhancement = scheduleLazyStage(this, () => {
        this.#startEnhancement = null;
        this.#ready = this.#enhance(generation);
        noteStart(this, this.#ready);
      }, signal);
    } else {
      this.#ready = this.#enhance(generation);
      noteStart(this, this.#ready);
    }
  }

  /**
   * `static` put on or taken off a running stage: its content goes back to the page as the HTML
   * it is, or into the canvas again, with its values, its focus and its listeners. A page
   * stage is HTML at rest and reads the attribute at each transition.
   */
  #switchRenderer() {
    if (!this.#source || !this.isConnected || this.page) return;
    if (!this.hasAttribute('static')) {
      this.#begin();
      return;
    }
    ++this.#generation;
    this.#plain = null;
    this.#viewWait?.abort();
    this.#viewWait = null;
    this.#startEnhancement = null;
    this.#release();
    this.#ready = Promise.resolve('dom');
    // The HTML look has values of its own to be told (a range's fill, a ring's arc).
    this.#sync();
  }

  /** Moved with moveBefore (a page stage taking its view into its canvas): it keeps running. */
  connectedMoveCallback() {}

  disconnectedCallback() {
    // Without moveBefore a move disconnects and connects again in one task: the stage waits for
    // the end of it before it lets go of its canvas, so a move does not restart it.
    if (typeof Element !== 'undefined' && !('moveBefore' in Element.prototype)) {
      this.#parked = true;
      queueMicrotask(() => {
        if (!this.#parked) return;
        this.#parked = false;
        this.#teardown();
      });
      return;
    }
    this.#teardown();
  }

  #teardown() {
    ++this.#generation;
    this.#plain = null;
    this.#viewWait?.abort();
    this.#viewWait = null;
    this.#seen?.disconnect();
    this.#seen = null;
    clearTimeout(this.#copyTimer);
    this.#copy = null;
    this.#startEnhancement = null;
    this.#listeners?.abort();
    for (const behavior of this.#behaviors) behavior.dispose?.();
    // Nobody hears the end of a press any more.
    for (const { timer } of this.#pressing.values()) clearTimeout(timer);
    this.#pressing.clear();
    this.#pressEnded?.resolve();
    this.#pressEnded = null;
    for (const o of this.#observers) o.disconnect();
    this.#observers = [];
    cancelAnimationFrame(this.#syncFrame);
    this.#syncFrame = 0;
    this.#fullSync = false;
    this.#dirtyControls.clear();
    cancelAnimationFrame(this.#domFrame);
    this.#domFrame = 0;
    this.#lastDomFrame = null;
    this.#release();
  }

  /** Adds a listener on the stage that is removed with it. */
  listen(type, listener, options = {}) {
    this.addEventListener(type, listener, { ...options, signal: this.#listeners.signal });
  }

  /**
   * Adds a listener on the window that is removed with the stage: for the end of a
   * gesture, which may happen outside the stage.
   */
  listenGlobal(type, listener, options = {}) {
    globalThis.addEventListener(type, listener, { ...options, signal: this.#listeners.signal });
  }

  /**
   * Where an element is shown inside the stage, in the canvas's CSS pixels: its
   * layout rect, carried along while it (or an ancestor) flies in a transition.
   */
  rectOf(el) {
    const rect = this._placeOf(el);
    // What the panel is still making room for shows only as much as there is of it.
    if (this.#uncovered?.el === el) rect[3] = Math.min(rect[3], this.#uncovered.shown);
    return rect;
  }

  /** @internal rectOf, whole also while the panel makes room for the element: where what flies to it lands. */
  _placeOf(el) {
    const rect = this.#layoutRect(el);
    for (const f of this.#flights) {
      if (f.el !== el && !f.el.contains(el)) continue;
      const sx = f.now[2] / f.to[2];
      const sy = f.now[3] / f.to[3];
      return [f.now[0] + (rect[0] - f.to[0]) * sx, f.now[1] + (rect[1] - f.to[1]) * sy, rect[2] * sx, rect[3] * sy];
    }
    // The light of a control goes with it while it slides.
    const slide = this.#slides.find(([x, y, w, h]) => rect[1] >= y - 0.5 && rect[1] < y + h && rect[0] >= x - 0.5 && rect[0] < x + w);
    if (slide) rect[1] += slide[4];
    return rect;
  }

  /** Whether an element of the stage is drawn: connected, rendered, not visibility:hidden. */
  visible(el) {
    if (!el?.isConnected) return false;
    return el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : true;
  }

  /**
   * A click on the bare canvas before the stage has drawn the page (the content has moved
   * in, milliseconds after warmCompositor, and the renderer does not route input until its
   * first frame): it goes to the element under it, as it would have before the move. Once
   * the page is drawn, a click the renderer leaves on the canvas is one that has no target
   * (the old page of a transition) and stays there.
   */
  #forwardClick = (event) => {
    if (event.target !== this.#canvas || !this.#undrawn()) return;
    const hit = this.#under(event);
    if (hit) this.#clickOn(hit, event);
  };

  /**
   * The element at an event's point, by its box, while the browser hits none of the content: the
   * last one in document order, the innermost or the one laid out later (on top).
   */
  #under(event) {
    const clipped = (el) => {
      for (let up = el.parentElement; up && up !== this.#source; up = up.parentElement) {
        if (!isAt(up, event) && getComputedStyle(up).overflow !== 'visible') return true;
      }
      return false;
    };
    return [...this.#source.querySelectorAll('*')].findLast((el) => isAt(el, event) && this.visible(el)
      && getComputedStyle(el).pointerEvents !== 'none' && !clipped(el)) ?? null;
  }

  /** Gives an element the click that the browser gave to something else, and its focus. */
  #clickOn(el, event) {
    event.stopImmediatePropagation();
    this.#click(el);
  }

  #click(el) {
    el.closest(CONTROLS)?.focus({ preventScroll: true });
    // The shapes of an icon have no click() of their own.
    while (!el.click) el = el.parentElement;
    el.click();
  }

  /**
   * While the browser holds the picture of a page stage's view (see #swap) it hits none of it: a
   * press goes to the stage. It is for what the picture shows there, and the view does not change
   * before it ends (see #released): its click goes to the element it began on. So does that of a
   * press on an element just before the browser took the picture.
   */
  #trackSwapPresses() {
    this.listen('pointerdown', (e) => {
      const el = !this.#swap || !e.isPrimary || e.button !== 0 ? null : e.target === this ? this.#under(e) : this.#source.contains(e.target) ? e.target : null;
      this.#swapPress = el && { id: e.pointerId, el };
    }, { capture: true });
    this.listen('click', (e) => {
      const press = this.#swapPress;
      this.#swapPress = null;
      // Released elsewhere than where it began, the click comes to what holds both.
      if (press?.el.isConnected && (e.target === this || e.target === this.#canvas) && e.pointerId === press.id && isAt(press.el, e)) this.#clickOn(press.el, e);
    }, { capture: true });
  }

  /**
   * What the picture leads down (see #makeRoom) is in the page already where it is going. There a
   * card around the stage that cuts what goes past it, or the bottom of the window, can keep the
   * polyfill from finding it: a press on it reached nothing. Its click goes to it all the same,
   * unless the pointer travels. (Chrome's own HTML-in-Canvas brings the content under the pointer.)
   */
  #trackPressesPastEdge() {
    let press = null;
    this.listen('pointerdown', (e) => {
      const el = e.isPrimary && e.button === 0 && !isNative() ? this.#pastEdge(e) : null;
      press = el && { id: e.pointerId, el, x: e.clientX, y: e.clientY };
    }, { capture: true });
    this.listenGlobal('pointerup', (e) => {
      if (press?.id !== e.pointerId) return;
      const { el, x, y } = press;
      press = null;
      if (Math.hypot(e.clientX - x, e.clientY - y) > TAP_PX) return;
      // As a click of the browser's: after all that hears the pointer lift.
      setTimeout(() => {
        if (this.#source?.contains(el)) this.#click(el);
      });
    }, { capture: true });
    this.listenGlobal('pointercancel', () => (press = null), { capture: true });
  }

  /** The element the picture shows at an event's point, if the page has it where the browser finds none of the content. */
  #pastEdge(event) {
    const canvas = this.#canvas;
    if (!canvas || !this.#compositor?.drawn || event.target.closest('loom-stage') !== this) return null;
    const [x, y] = this.pointOf(event);
    const at = this.mapPoint({ x, y });
    if (!at || (Math.abs(at.x - x) < 1 && Math.abs(at.y - y) < 1)) return null;
    const box = canvas.getBoundingClientRect();
    const point = { clientX: box.left + at.x, clientY: box.top + at.y * (this.#compositor.fill ?? 1) };
    if (this.getRootNode().elementsFromPoint(point.clientX, point.clientY).some((el) => this.#source.contains(el))) return null;
    const el = this.#under(point);
    return el?.closest('[inert], :disabled') ? null : el;
  }

  /** Started, with its content in the canvas, and not drawn yet: the renderer routes no input. */
  #undrawn() {
    const state = this.dataset.renderer;
    return state === 'loading' || (state === 'webgpu' && !this.#compositor?.drawn);
  }

  /**
   * A press that began on the bare canvas before the first frame and ended on an element of
   * the content, once the renderer routes input: the browser gives its click to the nearest
   * element that holds both, the stage. It goes to the element the press ended on.
   */
  #forwardSplit = (event) => {
    const end = this.#split?.end;
    this.#split = null;
    if (!end || end === this.#canvas || !this.#source?.contains(end)) return;
    if (this.#source.contains(event.target) || !event.target.contains(end)) return;
    this.#clickOn(end, event);
  };

  /** A pointer event's point as the user sees it, in the canvas's CSS pixels. */
  pointOf(event) {
    const box = (this.#canvas ?? this.#source).getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  /** Whether a point (the canvas's CSS pixels) is over where an element is drawn. */
  shows(el, [x, y]) {
    const [left, top, w, h] = this.rectOf(el);
    return x >= left && y >= top && x < left + w && y < top + h;
  }

  /**
   * A pointer event's point on the element it reached, in the canvas's CSS pixels. An event
   * can reach an element away from where the element is drawn: a portal shows it elsewhere,
   * a loupe larger. Then the point is where it lands on the element, not where the user sees it.
   */
  pointOn(event, el) {
    const point = this.pointOf(event);
    if (!el || this.shows(el, point)) return point;
    const at = this.mapPoint({ x: point[0], y: point[1] });
    return at ? [at.x, at.y] : point;
  }

  /** Where a visible point of the stage is in the live content; null over no element. */
  mapPoint(point) {
    if (!this.#host) return { ...point };
    const mapped = this.#host.mapPoint(point);
    // In the content's own px, as rectOf: not those it has while the host stretches it.
    return mapped && { ...mapped, y: mapped.y / (this.#compositor?.fill ?? 1) };
  }

  play(name, ...args) {
    if (this.#audio && this.hasAttribute('sound')) this.skin?.sounds[name]?.(...args);
  }

  /** Has the skin draw one state of a control into the scene (behaviours call this). */
  draw(name, scene, state) {
    // While a transition waits for the new picture, the old one is shown. An element with a
    // flight is drawn where its flight shows it (rectOf): where it was. One that moves without
    // a flight would sit at its new place over the old picture: its lights wait.
    const t = this.#transition;
    const moves = (m) => m === state.el || m.contains(state.el);
    if (t?.ghosted && t.pending && t.movers && state.el && t.movers.some(moves)
      && !this.#flights.some((f) => moves(f.el))) return;
    this.skin?.draw[name]?.(scene, state, this.#ctx);
  }

  buzz(ms) {
    if (this.hasAttribute('haptics')) navigator.vibrate?.(ms);
  }

  /** Clicks a control as the user would, past the hold guard. */
  activate(el) {
    this.#allowed = el;
    try {
      el.click();
    } finally {
      this.#allowed = null;
    }
  }

  /** Asks for frames until every behaviour rests. */
  wake() {
    this.#animating = true;
    if (this.#frozen) return;
    if (this.#compositor) {
      this.#compositor.requestRender();
    } else if (!this.#domFrame) {
      this.#domFrame = requestAnimationFrame(this.#domTick);
    }
  }

  /**
   * Changes the content with a cut: like document.startViewTransition(update), but
   * drawn by the compositor, with the content live and clickable while it plays.
   * Elements with the same view-transition-name (or data-morph) before and after
   * fly from the old place to the new one.
   *
   * Options:
   * - scope: an element or a list of them; only that region is cut. Only the data-morph
   *   elements inside it fly (not view-transition-names).
   * - direction: 1 (the blade runs left to right) or -1.
   * - morph: a list of elements that fly from where they were to where they are
   *   (a reorder, a move); with it, the names of the rest of the stage are ignored.
   *   Those the update removes crumble, those it adds assemble block by block. A
   *   function that returns the list is read before and after the update.
   * - stay: on a page stage, the page stays where it is scrolled (a change within the
   *   view). Without it the new view shows from its top.
   * - view: on a page stage, the name of the view asked for. Of the views asked for by name
   *   while the page turns only the last one is built, and the one that turns stays as it is
   *   until the end. The promise resolves with whether this view is the one that shows.
   * - cut: false to have no blade: only the elements fly.
   * - style: the name of a registered primitive with a `cut` capability, drawn in place
   *   of the blade (an unknown name keeps the blade).
   * - exit: the name of a registered exit style (a primitive with an `exit` capability:
   *   'shatter') for the elements of `morph` that the update removes; they crumble by default.
   * - sound: the skin's sound to play.
   */
  async transition(update, options = {}) {
    if (this.page && !this.#pageInner) return this.#pageTransition(update, options);
    this.#pageInner = false;
    return this.#runTransition(update, options);
  }

  async #runTransition(update, { scope = null, direction = 1, morph = null, cut = true, sound = null, style = null, exit = null } = {}) {
    const compositor = this.#compositor;
    // Shapes that flow and elements in flight go on from where they are: the old picture is the
    // frame on the screen. (Not under a cut, which would leave its blade standing in it.)
    const last = this.#transition?.ghosted && (this.#transition.morphMs || !this.#transition.cut) ? this.#transition : null;
    const flying = new Map(this.#flights.map((f) => [f.el, f.now]));
    this.#finishVisual();
    if (!this.#canPresent()) {
      await this.#withoutVisual(update);
      return;
    }
    const scopes = scope ? [scope].flat().filter(Boolean) : null;
    const listed = () => [...(typeof morph === 'function' ? morph() : morph)];
    const movers = morph ? listed() : null;
    const measure = () => (movers ? this.#measured(typeof morph === 'function' ? listed() : movers) : this.#keyed(scopes));
    const before = measure();
    // Without a cut, what is not listed and does not move is the same in the two pictures.
    const stood = movers && cut === false ? this.#controlsBut(movers) : null;
    const scopeBefore = scopes ? this.#rectsOf(scopes) : [];
    const cutStyle = style ? primitives.all().find((d) => d.name === style && d.cut) : null;
    const transition = {
      start: NaN, pending: true, ghosted: false, pairs: [], exits: [], arrives: false, movers, stands: [], resolve: null, cut: cut !== false,
      exit: exit ? primitives.all().find((d) => d.exit?.name === exit) ?? null : null, exitFx: [],
      scope: null, direction: direction < 0 ? -1 : 1,
      style: cutStyle?.kind ?? 0,
      // A style that draws its matched elements itself (organic) morphs them over its whole pace.
      morphMs: cutStyle?.cut.matched ? 480 * (cutStyle.cut.pace ?? 1) : 0,
      // A style may run slower than the blade (a page turn needs time to be seen): its pace scales the skin's time.
      ms: (scopes ? this.skin.transition.scopedMs : this.skin.transition.ms) * (cutStyle?.cut.pace ?? 1),
      band: this.skin.transition.band, slant: this.skin.transition.slant,
    };
    const done = new Promise((resolve) => (transition.resolve = resolve));
    const signal = this.#watchVisual();
    this.#transition = transition;
    try {
      const captured = await compositor.captureGhost(signal, Boolean(last));
      transition.ghosted = captured && !signal.aborted;
      const goesOn = transition.ghosted && compositor.cutShort;
      if (goesOn) {
        for (const entry of before.values()) {
          const now = flying.get(entry.el);
          if (now) Object.assign(entry, { rect: now, flying: true });
        }
      }
      const version = compositor.sourceVersion;
      if (!transition.ghosted) this.#finishVisual(signal);
      else this.#holdHeight(signal);
      const tall = this.#contentHeight();
      await update?.();
      if (signal.aborted) return;
      this.#aimHeight(signal, transition.cut ? transition.ms : FLIGHT_MS);
      if (scopes) {
        const r = union([...scopeBefore, ...this.#rectsOf(scopes)]);
        transition.scope = r ? [r[0] - 2, r[1] - 2, r[2] + 4, r[3] + 4] : null;
        // What is under the region goes with its bottom edge, when nothing stands beside it.
        const bottom = (rects) => Math.max(...rects.map((rect) => rect[1] + rect[3]));
        const now = this.#rectsOf(scopes);
        if (r && this.#glide?.owner === signal && scopeBefore.length && now.length && scopes.every((el) => this.#columnOf(el)[1] >= this.#source.clientWidth - 1)) {
          const [from, to] = [bottom(scopeBefore), bottom(now)];
          if (Math.abs(to - from) > 0.5 && Math.abs(to - from - (this.#contentHeight() - tall)) < 1) transition.slide = { from, to };
        }
      }
      // Map presses to where the moving elements are shown, even while the new
      // picture is in flight.
      const after = measure();
      const most = movers ? MAX_MOVERS : MAX_KEYED;
      // A page stage draws a window of the view: what stays outside it does not count, and an
      // element cut by its edge in one picture flies with the other one.
      const view = this.page ? [this.#source.clientWidth, this.#source.clientHeight] : null;
      const shows = (rect) => !view || (rect[1] + rect[3] > 0 && rect[1] < view[1] && rect[0] + rect[2] > 0 && rect[0] < view[0]);
      const whole = (rect) => !view || (rect[1] >= -1 && rect[1] + rect[3] <= view[1] + 1);
      for (const [key, a] of before) {
        const b = after.get(key);
        if (!shows(a.rect) && (!b || !shows(b.rect))) continue;
        if (b && transition.pairs.length < most) {
          // A listed element that stays where it is does not change picture: it is drawn still,
          // and it takes the clicks even before the new picture is there.
          const still = movers && a.rect.every((side, i) => Math.abs(side - b.rect[i]) < 1);
          // Half out of the panel in its flight before this one, it is not whole in the old picture.
          const cropped = a.flying && (a.rect[0] < 0 || a.rect[1] < 0 || a.rect[0] + a.rect[2] > this.#source.clientWidth || a.rect[1] + a.rect[3] > tall);
          const picture = still || cropped ? 0.998 : whole(a.rect) === whole(b.rect) ? null : whole(b.rect) ? 0.998 : 0;
          transition.pairs.push({ a: a.rect, b: b.rect, el: b.el, picture, flying: a.flying });
        } else if (!b && movers) {
          transition.exits.push(a.rect);
          // An exit with its own picture breaks from where the pointer pressed, if it did just now.
          const press = this.#press && performance.now() - this.#press.at < 3000 ? this.#press.point : null;
          transition.exitFx.push({ seed: (Math.random() * 65536) | 0, origin: press });
        }
      }
      if (stood) transition.stands = this.#stillThere(stood, [...transition.exits, ...transition.pairs.map(({ a }) => a)]);
      // What was about to leave, and had not started to, leaves now.
      if (goesOn && last.pending && !transition.cut) {
        transition.exits.push(...last.exits);
        transition.exitFx.push(...last.exitFx);
      }
      if (movers) {
        for (const [key, b] of after) {
          if (before.has(key) || !shows(b.rect)) continue;
          transition.arrives = true;
          this.#arrivals.push({ el: b.el, start: NaN });
        }
      }
      this.play(sound ?? (!transition.cut ? 'shuffle' : scopes ? 'swipe' : 'whoosh'));
      if (!(await painted(compositor, version, signal, this.#contentHeight())) || signal.aborted) return;
      transition.pending = false;
      this.#letHeightGo(signal);
      if (this.page) this.#capFrames();
      this.#sync();
      this.wake();
      if (this.#turning) void this.#startInside(signal);
      await done;
    } finally {
      this.#finishVisual(signal);
      if (this.#glide?.owner === signal && this.#glide.held) this.#endHeight();
    }
  }

  /**
   * Changes the value of a field with its digits turning like the wheels of a counter, as a step of
   * an <input type="number"> does: for a field that the page itself sets or steps. `update` sets the
   * value; where it leaves it as it was, the last digit gives a little and comes back. `direction`:
   * above 0 the new number comes from below, under 0 from above. Resolves with whether the value has
   * changed, once it is drawn. Where the stage does not draw, the value simply changes.
   */
  async roll(el, update, direction = 1) {
    const change = () => {
      const before = el.value;
      return update() !== false && el.value !== before;
    };
    const changed = await (this.contains(el) ? this._change(el, change, 'roll', direction < 0 ? -1 : 1) : change());
    this.play(changed ? 'tick' : 'error');
    return changed;
  }

  /**
   * On a stage in a dialog or a popover (`overlay`) that is shutting: it opens back from where it
   * is, and does not close. A dialog is still `open` until it has shut, so showModal() does nothing
   * then, and what the page has just put in it would go with it. Returns whether it was shutting:
   * false for one that is open and stays so, or closed already.
   */
  reopen() {
    return this.#instances.get('overlays')?.reopen() ?? false;
  }

  /**
   * Removes an element with motion (named discard, not remove: an element's own
   * remove() takes the stage itself out): it crumbles where it was, and what comes
   * after it flies into the space it leaves. Resolves once it is gone. A framework that
   * owns the element passes its own `update` (which removes it from its state). On a
   * page stage the page stays where it is scrolled.
   * `exit` names another way out ('shatter': it breaks into shards).
   * Several elements (a list) go in one motion: they crumble together, and the rest moves once.
   */
  async discard(target, update, { exit = null } = {}) {
    const els = [target].flat().filter((el) => el?.isConnected);
    if (!els.length) return;
    update ??= () => els.forEach((el) => el.remove());
    // A page stage at rest has no compositor: the transition starts it, for the visible part.
    const page = this.page && !this.#paging;
    if ((!page && !this.#canPresent()) || !els.some((el) => this.visible(el))) {
      await this.#withoutVisual(update);
      return;
    }
    // What can move: their siblings, and what follows each of their ancestors.
    const parents = [...new Set(els.map((el) => el.parentElement))];
    const movers = [...new Set(parents.flatMap((parent) => [...parent.children].concat(this.#after(parent))))]
      .filter((c) => !els.includes(c));
    const releases = parents.map(holdToasts);
    try {
      const room = Math.max(MAX_MOVERS - els.length, 0);
      await this.transition(update, { morph: movers.slice(0, room).concat(els), cut: false, sound: 'remove', exit, stay: page });
    } finally {
      releases.forEach((release) => release());
    }
  }

  /** What comes after an element in the content: its next siblings, and those of each of its ancestors. */
  #after(el) {
    const list = [];
    for (let node = el; node && node !== this.#source; node = node.parentElement) {
      for (let next = node.nextElementSibling; next; next = next.nextElementSibling) list.push(next);
    }
    return list;
  }

  /**
   * Has an element (just added) assemble block by block. from: the point of the window (as an
   * event's clientX and clientY) where something lands on it: the grains spread from there, with
   * a front of light. after: a promise; the element has its place and stays out of sight until it
   * settles. Returns whether the stage draws it: where it does not, the element is simply there.
   */
  reveal(el, { from, after, color } = {}) {
    if (!el?.isConnected || !this.#canPresent()) return false;
    const arrival = { el, start: NaN, held: Boolean(after), from: null, rgb: from && hexColour(color) };
    if (from) {
      // From here on it is a point of the element, whatever scrolls or slides in the meantime.
      const box = el.getBoundingClientRect();
      arrival.from = [from[0] - box.left, from[1] - box.top];
    }
    // Asked again (what was to land has landed elsewhere): the last word counts.
    this.#arrivals = this.#arrivals.filter((a) => a.el !== el);
    this.#arrivals.push(arrival);
    this.#makeRoom(el);
    if (after) {
      const land = () => this.#land(arrival);
      Promise.resolve(after).then(land, land);
    } else this.play('appear');
    this.wake();
    return true;
  }

  /** Whether an arrival still waits for what flies to it. */
  #awaited(arrival) {
    const holds = this.#arrivalHolds.size ? [...this.#arrivalHolds].filter((el) => arrival.el.contains(el)) : [];
    if (!arrival.held && !holds.length) return false;
    if (!arrival.el.matches(':focus-within')) return true;
    // The focus does not wait: nobody types in what cannot be seen.
    for (const el of holds) this.#arrivalHolds.delete(el);
    this.#land(arrival);
    return false;
  }

  #land(arrival) {
    if (!arrival.held) return;
    arrival.held = false;
    if (!this.#arrivals.includes(arrival)) return;
    this.play('appear');
    this.wake();
  }

  /**
   * @internal Keeps an element that is assembling hidden until `held` is false again:
   * a flight of particles lands on it first (dom-loom/transport).
   */
  _holdArrival(el, held) {
    if (held) this.#arrivalHolds.add(el);
    else if (this.#arrivalHolds.delete(el)) this.wake();
  }

  /**
   * @internal Changes the DOM with a picture of the old state kept for an animation
   * over `rect`: 'roll' (a value rolling over, direction 1 up or -1 down), 'unfold'
   * (an overlay appearing top-down), 'fold' (an overlay closing upward).
   */
  async _change(el, update, kind, direction = 1) {
    const compositor = this.#compositor;
    if (this.#transition || this.#reflow) return update() !== false;
    // A number stepped again while it turns goes on from there.
    let drum = kind === 'roll' && el ? this.#changes.find((c) => c.drum && c.el === el)?.drum : null;
    // One picture of the past at a time: earlier changes end now.
    this.#finishVisual();
    if (!this.#canPresent()) {
      return (await this.#withoutVisual(update)) !== false;
    }
    const signal = this.#watchVisual();
    if (kind === 'roll' && el) {
      drum ??= new Drum(el);
      drum.place(this.#layoutRect(el));
    }
    const change = { el, kind, direction, drum, rect: null, pending: true, ghosted: false, start: NaN };
    this.#changes.push(change);
    try {
      if (!(await compositor.captureGhost(signal, false, drum)) || signal.aborted) return update() !== false;
      const version = compositor.sourceVersion;
      const before = kind === 'fold' ? this.#layoutRect(el) : null;
      if (update() === false) {
        if (!drum || signal.aborted) return false;
        drum.bump(this.#layoutRect(el), direction);
        // The picture of the step before this one may still be on its way.
        if (drum.version !== null && (!(await painted(compositor, drum.version, signal, this.#contentHeight())) || signal.aborted)) return false;
        drum.arrived();
        change.pending = false;
        this.wake();
        return false;
      }
      if (signal.aborted) return true;
      change.rect = before ?? this.#layoutRect(el);
      change.ghosted = true;
      drum?.turn(change.rect, direction, version);
      this.wake();
      if (!(await painted(compositor, version, signal, this.#contentHeight())) || signal.aborted) return true;
      change.pending = false;
      drum?.arrived();
      this.wake();
      return true;
    } finally {
      if (change.pending) this.#finishVisual(signal);
    }
  }

  /**
   * @internal Opens or closes a <details> with motion: the content below the summary
   * slides while the body is uncovered (opening) or shut (closing).
   */
  async _disclose(details) {
    const compositor = this.#compositor;
    const toggle = () => (details.open = !details.open);
    if (this.#transition) {
      toggle();
      return;
    }
    const last = this.#reflow;
    const open = !(last?.details === details && !last.ghosted ? last.open : details.open);
    // Those on their way in the same column go on from where they are, with this one. (Not if the
    // page itself has opened or shut one meanwhile: it is not on that way any more.)
    let going = last?.ghosted ? last.parts : [];
    if (!going.every(({ el, open: opens }) => el.isConnected && el.open === opens && (el === details || this.#stacked(el, details)))) going = [];
    this.#finishVisual();
    if (!this.#canPresent()) {
      await this.#withoutVisual(toggle);
      return;
    }
    // An exclusive accordion closes another one at the same time: both move, or, side by side, are cut.
    const group = details.name && open
      ? [...this.#source.querySelectorAll('details[open]')].find((d) => d !== details && d.name === details.name)
      : null;
    const together = group && this.#stacked(details, group);
    if (group && !together) {
      this.play('open');
      await this.transition(toggle, { scope: [details, group], sound: 'swipe' });
      return;
    }
    const reflow = { details, open, pending: true, ghosted: false, start: NaN, line: 0, column: null, height: 0, rest: [], shown: 0, from: 0 };
    const signal = this.#watchVisual();
    this.#reflow = reflow;
    try {
      if (!(await compositor.captureGhost(signal, going.length > 0)) || signal.aborted) {
        toggle();
        return;
      }
      if (!compositor.cutShort) going = [];
      if (!details.querySelector(':scope > summary')) {
        toggle();
        return;
      }
      reflow.column = this.#columnOf(details);
      reflow.ghosted = true;
      const version = compositor.sourceVersion;
      // In the content's own px: a panel on its way to a height can show it stretched.
      const lineOf = (el) => {
        const [, top, , height] = this.#layoutRect(el.querySelector(':scope > summary'), this.#source.getBoundingClientRect());
        return top + height;
      };
      const heightOf = (el) => this.#layoutRect(el, this.#source.getBoundingClientRect())[3];
      // Where the old picture shows a summary: under a body on its way there is not all of it yet.
      const shownAt = (y) => going.reduce((at, { line, shown, open: opens, height }) => (y > line + 0.5 ? at + shown - (opens ? height : 0) : at), y);
      const parts = [...new Set([details, ...(together ? [group] : []), ...going.map(({ el }) => el)])]
        .map((el) => ({ el, was: shownAt(lineOf(el)), height: heightOf(el) }));
      this.#holdHeight(signal);
      reflow.open = toggle();
      for (const part of parts) {
        const before = going.find(({ el }) => el === part.el);
        const opens = part.el === details ? reflow.open : part.el === group ? false : before.open;
        const by = Math.abs(heightOf(part.el) - part.height);
        const height = by < 1 && before ? before.height : by;
        // from: how much of the body the old picture shows; shown: how much this frame does.
        const from = before?.shown ?? (opens ? 0 : height);
        Object.assign(part, { open: opens, line: lineOf(part.el), height, from, shown: from });
      }
      parts.sort((a, b) => a.was - b.was);
      reflow.parts = parts;
      const { reveal, shut } = this.skin.durations;
      this.#aimHeight(signal, reflow.open ? reveal : shut, reflow.open ? easeOutCubic : easeInOutCubic);
      const own = parts.find((part) => part.el === details);
      reflow.line = parts[0].was;
      if (parts.length > 1) reflow.moves = movesOf(parts);
      // How much what is under the body has to move, and how much of the body the old picture has.
      reflow.height = own.open ? own.height : own.from;
      reflow.from = reflow.shown = own.open ? own.from : 0;
      // Where the controls after it are now, as far down as the picture still shows them over the
      // body that opens: a press there is for them (see mapOpening).
      if (reflow.open) {
        const now = this.#source.getBoundingClientRect();
        reflow.rest = this.#after(details)
          .flatMap((el) => [el, ...el.querySelectorAll(CONTROLS)].filter((c) => c.matches(CONTROLS)))
          .map((el) => this.#layoutRect(el, now))
          .filter((r) => r[2] > 0 && r[3] > 0 && r[1] < reflow.line + 2 * reflow.height);
      }
      this.play(reflow.open ? 'open' : 'close');
      if (!(await painted(compositor, version, signal, this.#contentHeight())) || signal.aborted) return;
      reflow.pending = false;
      this.#letHeightGo(signal);
      this.wake();
    } finally {
      if (reflow.pending) this.#finishVisual(signal);
      if (this.#glide?.owner === signal && this.#glide.held) this.#endHeight();
    }
  }

  /** Whether two <details> stand one under the other: what is between and below them can slide. */
  #stacked(a, b) {
    if (a.contains(b) || b.contains(a) || ![a, b].every((el) => el.querySelector(':scope > summary'))) return false;
    const [x, w] = this.#columnOf(a);
    const [x2, w2] = this.#columnOf(b);
    const [r, s] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
    return Math.abs(x - x2) < 1 && Math.abs(w - w2) < 1 && (r.bottom <= s.top + 1 || s.bottom <= r.top + 1);
  }

  /**
   * The stage's height follows its content's. A change with motion lays the new content out at
   * once: without this the panel had its new size before anything moved, with the edge of the old
   * one across it or cut away, and the page under the stage jumped.
   *
   * Before the change the stage is held at the height it has (#holdHeight). Then the height to
   * reach is measured (#aimHeight), and once the new picture is there (#letHeightGo) the stage goes
   * to it with the motion (#stepHeight). The canvas is as tall as the taller of the two meanwhile,
   * and the stage clips it: a canvas that changed size at each frame would be made again each time.
   */
  #holdHeight(owner, tall = null) {
    const canvas = this.#canvas;
    // A stage as tall as its parent wants keeps that; a page's toasts stand on the bottom.
    if (!canvas || this.#frozen || this.hasAttribute('fill') || this.#onBottom()) return;
    if (this.#glide) {
      this.#glide.room = null;
      // Still on its way from the change before: from where it is, in the canvas it has.
      Object.assign(this.#glide, { owner, held: true, start: NaN, cover: parseFloat(canvas.style.height) });
      clearTimeout(this.#glide.timer);
      return;
    }
    const { height, overflow } = this.style;
    const now = parseFloat(getComputedStyle(this).height);
    const panel = this.page ? now : tall ?? this.#contentHeight();
    this.#glide = { owner, held: true, start: NaN, ms: 0, ease: null, inline: { height, overflow }, cover: parseFloat(canvas.style.height), now, from: now, to: now, panel, panelFrom: panel, panelTo: panel, edge: this.#edge(), timer: 0 };
    this.style.height = `${now}px`;
    if (!this.page) this.style.overflow = isNative() ? 'clip' : 'visible clip';
  }

  /**
   * An element has just come into the content, and takes its own rows: what is under it goes down
   * and uncovers it, and the panel goes with it. Called before the canvas is fitted to the content.
   */
  #makeRoom(el) {
    const source = this.#source;
    if (this.page || this.#reflow || this.#changes.length || !this.#canPresent() || !this.visible(el)) return;
    const glide = this.#glide;
    if (glide) {
      // Already on its way: to the new height, from where it is.
      if (glide.room && this.#contentHeight() === glide.room.height) return;
      const { held, room, ms } = glide;
      const owner = held && !room ? glide.owner : {};
      if (owner !== glide.owner) this.#holdHeight(owner);
      this.#aimHeight(owner, held && ms ? ms : this.skin.durations.reveal, easeOutCubic);
      if (!held || room) this.#letHeightGo(owner);
      return;
    }
    const was = parseFloat(this.#canvas.style.height);
    const by = this.#contentHeight() - was;
    const [, top, , height] = this.#layoutRect(el, source.getBoundingClientRect());
    if (by < 2 || by > height + 48 || this.#columnOf(el)[1] < source.clientWidth - 1) return;
    const owner = {};
    this.#holdHeight(owner, was);
    if (this.#glide?.owner !== owner) return;
    this.#aimHeight(owner, this.skin.durations.reveal, easeOutCubic);
    // Something is moving across the panel: what is under the element is not led down as well.
    if (this.#transition) this.#letHeightGo(owner);
    else if (this.#glide) this.#glide.room = { el, top, by, was, height: this.#contentHeight(), version: this.#compositor.sourceVersion, until: performance.now() + 600 };
    // Until the first frame tells: what is under the element is still shown where it was.
    if (this.#glide?.room) this.#slides.push([0, top + by, source.offsetWidth, BELOW, -by]);
  }

  /** The content has changed its height again on the way to the one before: on to the new one, from where it is. */
  #followContent() {
    const glide = this.#glide;
    if (!glide || glide.held || this.page || this.#reflow || this.#changes.length || this.#transition) return;
    if (Math.abs(this.#contentHeight() - glide.panelTo) < 0.5) return;
    const owner = {};
    this.#holdHeight(owner);
    this.#aimHeight(owner, this.skin.durations.reveal, easeOutCubic);
    this.#letHeightGo(owner);
  }

  /** How much of the bottom of the panel is only its frame: the cut or rounded corners, in its padding, clear of what stands in it. */
  #edge() {
    if (this.page || this.hasAttribute('bare')) return 0;
    const style = getComputedStyle(this.#source);
    const px = (name) => parseFloat(style.getPropertyValue(name)) || 0;
    const corners = Math.ceil(Math.max(px('--loom-cut'), px('--loom-radius'), 1)) + 1;
    return Math.max(0, Math.min(corners, Math.floor(px('padding-bottom')) - 2, this.#source.querySelector('[toasts] > *') ? 17 : Infinity));
  }

  #aimHeight(owner, ms, ease = null) {
    const glide = this.#glide;
    if (glide?.owner !== owner) return;
    if (this.page) {
      // Its new height was measured as the new view was placed (#pageTo).
      if (Math.abs(glide.to - glide.now) < 0.5) this.#endHeight();
      else Object.assign(glide, { from: glide.now, ms, ease: ease ?? (glide.to > glide.now ? easeOutCubic : easeInOutCubic) });
      return;
    }
    const { cover } = glide;
    glide.cover = 0;
    this.#fitCanvas();
    this.style.height = glide.inline.height;
    const to = parseFloat(getComputedStyle(this).height);
    this.style.height = `${glide.now}px`;
    glide.cover = cover;
    this.#fitCanvas();
    const panelTo = this.#contentHeight();
    if (Math.abs(to - glide.now) < 0.5 && Math.abs(panelTo - glide.panel) < 0.5) {
      this.#endHeight();
      return;
    }
    // Room for what comes first; less of it only once what leaves has gone.
    ease ??= panelTo > glide.panel ? easeOutCubic : easeInOutCubic;
    Object.assign(glide, { from: glide.now, to, panelFrom: glide.panel, panelTo, ms, ease, opens: panelTo > glide.panel });
    // What is to come is in the page already, and takes a press where it will be: a mask hides it
    // and leaves it that; a clip would give the press to what is under the stage.
    this.style.overflow = glide.opens ? glide.inline.overflow : 'visible clip';
    this.#maskCanvas();
  }

  #letHeightGo(owner) {
    const glide = this.#glide;
    if (glide?.owner !== owner) return;
    glide.held = false;
    // A stage that stops drawing half way (scrolled off, hidden) gets its height all the same.
    glide.timer = setTimeout(() => this.#endHeight(), glide.ms + 1000);
  }

  /** @internal The height of the content while the canvas is taller than it; 0 when it fills the canvas. */
  get _tall() {
    return (this.#glide || this.#settling) && !this.page ? this.#contentHeight() : 0;
  }

  /** A frame of it: true until it ends. The page is laid out after what the frame reads. */
  #stepHeight(now) {
    const glide = this.#glide;
    if (!glide) return false;
    let k = 0;
    // The new picture is in this frame: what it has under the element that came goes down from where it was.
    if (glide.room && glide.held && (this.#compositor?.shows(glide.room.version, glide.room.height) || performance.now() > glide.room.until)) this.#letHeightGo(glide.owner);
    if (!glide.held) {
      if (Number.isNaN(glide.start)) glide.start = now;
      k = glide.ms > 0 ? clamp01((now - glide.start) / glide.ms) : 1;
      const e = glide.ease(k);
      glide.now = glide.from + (glide.to - glide.from) * e;
      glide.panel = glide.panelFrom + (glide.panelTo - glide.panelFrom) * e;
    }
    if (!this.page) this.#uniforms.set([glide.panel, glide.edge], U.glide);
    if (k >= 1) this.#endHeight();
    else if (!glide.held) this.#showHeight();
    return !glide.held && k < 1;
  }

  #showHeight() {
    const { now } = this.#glide;
    if (this.page && this.#pageRestore) {
      // The canvas of a page stage lies over the page to the bottom of the screen: it ends with the stage.
      const under = parseFloat(this.#canvas.style.top) + parseFloat(this.#canvas.style.height) - this.getBoundingClientRect().top - now;
      this.#canvas.style.clipPath = under > 0 ? `inset(0 0 ${under}px)` : '';
    }
    this.style.height = `${now}px`;
    pageMoved();
    this.#maskCanvas();
  }

  #maskCanvas() {
    const { opens, panel } = this.#glide;
    this.#canvas.style.mask = opens && !this.page ? `linear-gradient(#000 0 0) top / 100% ${panel}px no-repeat` : '';
  }

  #endHeight() {
    const glide = this.#glide;
    if (!glide) return;
    clearTimeout(glide.timer);
    this.#glide = null;
    pageMoved();
    if (this.page) {
      if (this.#canvas) this.#canvas.style.clipPath = '';
      if (this.#pageRestore) this.style.height = `${glide.to}px`;
      return;
    }
    Object.assign(this.style, glide.inline);
    if (this.#canvas) this.#canvas.style.mask = '';
    this.#settling = true;
    this.#fitCanvas();
    if (this.#widthLate || this.#unasked) this.#followWidth();
  }

  // ---------------------------------------------------------------- internals

  #describeHold(button) {
    if (!button.hasAttribute('aria-description')) {
      button.setAttribute('aria-description', wordFor(button, 'holdHint'));
    }
  }

  #guardHold(event) {
    const button = event.target.closest?.('button[hold]');
    if (!button || !this.#source.contains(button) || button.disabled) return;
    if (button === this.#allowed) return;
    const presses = this.#instances.get('presses');
    // A click that nobody pressed (a screen reader's activation, Enter in a field) cannot
    // hold: the first one arms the button, a second one soon after confirms. Pointer and
    // key presses on the button keep needing the hold.
    const pressed = presses?.list.some((p) => p.el === button);
    if (event.detail === 0 && !pressed) {
      if (this.#armed?.el === button && performance.now() - this.#armed.at < ARM_MS) {
        this.#armed = null;
        this.#announce('');
        return;
      }
      this.#armed = { el: button, at: performance.now() };
      this.#announce(wordFor(button, 'holdArmed', button.textContent.trim()));
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (presses && !presses.holding(button)) presses.nudge(button, performance.now());
  }

  /** Says something to screen readers, from a live region of the stage. */
  #announce(text) {
    let live = this.#source.querySelector(':scope > .loom-live');
    if (!live) {
      live = document.createElement('div');
      live.className = 'loom-live';
      live.setAttribute('aria-live', 'assertive');
      this.#source.append(live);
    }
    live.textContent = text;
  }

  #unlockAudio() {
    if (this.#audio || !this.hasAttribute('sound')) return;
    audio();
    this.#audio = true;
  }

  /**
   * The colours of the skin's tokens, read when the stage is about to draw (`now`) or while it does.
   * Each read has the browser work out the style of the page: read as they connect, the stages of a
   * view that comes in did it one after another, for a third of the time the view takes to go in.
   */
  #readColors(now = Boolean(this.#canvas)) {
    // The native parts this skin paints itself (base.css hides them on the GPU path).
    // Written only when it changes: a write of the same value rebuilt the pictures of the
    // polyfill before 1.0.7.
    // A page stage draws no control: the view keeps its native parts, in the page and in its picture.
    const draws = this.page ? '' : (this.skin?.draws ?? ['focus', 'thumbs', 'gauges']).join(' ');
    if (this.dataset.draws !== draws) this.dataset.draws = draws;
    if (!now) {
      this.#colors = null;
      return;
    }
    const probes = Object.entries(this.skin?.tokens ?? {}).map(([name, [property, fallback]]) => {
      const probe = document.createElement('span');
      probe.className = 'loom-probe';
      probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;';
      // A function fallback reads the page around the stage (its background, its accent colour).
      const value = typeof fallback === 'function' ? fallback(this) : fallback;
      probe.style.color = `var(${property}, ${value})`;
      return [name, probe];
    });
    // Resolve every token against the same stage, with no style writes between reads.
    this.#source.append(...probes.map(([, probe]) => probe));
    const colors = {};
    for (const [name, probe] of probes) colors[name] = parseRgb(getComputedStyle(probe).color);
    for (const [, probe] of probes) probe.remove();
    this.#colors = colors;
  }

  #restyle() {
    this.#readColors();
    this.wake();
  }


  #observe() {
    // Children that a framework or a script adds to the stage join the content.
    const adopt = new MutationObserver(() => {
      for (const node of [...this.childNodes]) {
        if (node === this.#source || node === this.#canvas) continue;
        if (node.nodeType === 1 && node.localName === 'hic-layer') continue;
        // A list's popover in the top layer (see selects): next to the canvas, not in it.
        if (node.nodeType === 1 && node.hasAttribute('data-loom-float')) continue;
        // A picture over the view (see #cover): not content.
        if (node.nodeType === 1 && node.className === 'loom-cover') continue;
        this.#source.append(node);
      }
    });
    adopt.observe(this, { childList: true });
    const content = new MutationObserver((records) => {
      // The probes of #readColors come and go: nothing has changed.
      records = records.filter(({ type, addedNodes, removedNodes }) => type !== 'childList' || [...addedNodes, ...removedNodes].some((node) => node.className !== 'loom-probe'));
      if (!records.length) return;
      // Chips (and anything marked removable) that arrive assemble block by block.
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1 && node.matches('[removable], [toasts] > *') && this.#source.contains(node)) {
            requestAnimationFrame(() => {
              // (Unless it was told how: from a point, or once something lands on it.)
              if (!this.#arrivals.some((a) => a.el === node)) this.reveal(node);
            });
          }
        }
      }
      for (const behavior of this.#behaviors) behavior.mutated?.(records);
      this.#queueSync(records);
      // An alert that comes up, an item with motion of its own that is added: the panel makes room for it.
      for (const { type, target, addedNodes } of records) {
        const came = type === 'attributes' ? [target].filter((el) => el.matches('[role=alert]')) : [...addedNodes].filter((node) => node.nodeType === 1 && node.matches('[role=alert], [removable]'));
        for (const el of came) {
          // With its remove button, which makes it larger: a tag with the button may start a new row.
          for (const behavior of this.#contentSync) if (behavior.constructor.textSelector && el.matches(behavior.constructor.textSelector)) behavior.syncControl(el);
          this.#makeRoom(el);
        }
      }
      this.#followContent();
      // Before the frame: the renderer learns a canvas size in the frame it changes.
      this.#followWidth();
      this.#followHeight();
    });
    content.observe(this.#source, {
      childList: true, subtree: true, attributes: true, characterData: true,
      attributeFilter: ['hidden', 'class', 'hold', 'open', 'value', 'max', 'min', 'low', 'high', 'optimum', 'aria-selected', 'aria-current', 'segments', 'sortable', 'removable', 'list', 'aria-busy', 'ring', 'role', 'type', 'checked', 'name', 'rating', 'badge', 'toasts', 'split', 'multiple', 'size', 'nosort'],
    });
    this.#observers.push(adopt, content);
  }

  /** Not laid out (it is in a hidden view): it has no size to follow, and keeps the one it had. */
  #hidden() {
    return !this.overlay && !this.clientWidth && !this.getClientRects().length;
  }

  /** The content may have another width: a stage as wide as its content takes it, once nothing moves. */
  #followWidth() {
    const canvas = this.#canvas;
    if (!canvas || this.overlay || this.page) return;
    // (Nor while it starts: over the polyfill the content is on its way into the canvas, and measured
    // there a stage with `bleed` lost its padding. #followHeight asks again when it has started.)
    this.#widthLate = !this.#host || Boolean(this.#transition || this.#reflow || this.#changes.length || this.#glide) || this.#hidden();
    if (this.#widthLate) return;
    if (!this.#unasked) this.#hugs ??= this.#asContent();
    if (this.#unasked || this.#hugs) LoomStage.#askWidths([this]);
  }

  /** Whether the stage gets narrower without its canvas: it is as wide as its content. */
  #asContent() {
    const { clientWidth } = this;
    const own = this.#without((stage) => stage.clientWidth);
    return own < clientWidth;
  }

  /** @internal The page's policy refuses their pictures. */
  static _refused(stages, error) {
    for (const stage of stages) stage.#fallback(stage.#generation, error);
  }

  /** @internal The window has another size; `turned`: another width. */
  static _follow(stages, turned) {
    stages = stages.filter((stage) => stage.#canvas && !stage.overlay);
    if (turned) LoomStage.#askWidths(stages.filter((stage) => !stage.page));
    for (const stage of stages) {
      // Before the ResizeObservers are told, so that no stage changes its size during their round
      // (WebKit, when the screen is turned).
      if (stage.#hidden()) continue;
      // Its canvas needs other pixels, whether its size changes or not.
      if (isNative() && stage.#density !== devicePixelRatio) stage.wake();
      else if (Math.abs(stage.#ownWidth() - stage.#given) < 0.1) continue;
      stage.#fitCanvas();
    }
  }

  /**
   * Gives stages the width they would have if their content were in them, not in a canvas. For a
   * moment the canvas is as wide as the content on one line, no narrower than its longest word, and
   * no wider than the stage: a canvas counts for its least width where its box is a percentage (CSS
   * Sizing 3, "compressible replaced elements"), so a grid or a flex row lays it out like the content.
   */
  static #askWidths(stages) {
    stages = stages.filter((stage) => {
      stage.#hugs = null;
      stage.#unasked = stage.#hidden();
      return !stage.#unasked;
    });
    const fit = (width) => (isNative() ? width : Math.ceil(width - 0.01));
    const [most, least] = ['max-content', 'min-content'].map((width) => {
      for (const stage of stages) stage.#source.style.width = width;
      return stages.map((stage) => `${fit(parseFloat(getComputedStyle(stage.#source).width))}px`);
    });
    stages.forEach((stage, i) => Object.assign(stage.#canvas.style, { width: most[i], minWidth: least[i], maxWidth: '100%', marginRight: '' }));
    const widths = stages.map((stage) => stage.#ownWidth());
    stages.forEach((stage, i) => {
      Object.assign(stage.#canvas.style, { minWidth: '', maxWidth: '' });
      stage.#setWidth(widths[i]);
    });
    for (const stage of stages) stage.#fitCanvas();
  }

  /**
   * The content may have another height. Over the polyfill its picture comes some frames later: a
   * stage that gets shorter stays as tall as the picture it shows, and gets shorter with the next.
   * Cut at once, what stood at its bottom was gone until then, and came back further up.
   */
  #followHeight() {
    const canvas = this.#canvas;
    if (!canvas || this.#hidden()) return;
    if (this.#widthLate || this.#unasked) this.#followWidth();
    const compositor = this.#compositor;
    const height = this.#contentHeight();
    const box = parseFloat(canvas.style.height);
    const tall = Math.min(compositor?.height ?? 0, box);
    // A motion has the height in its own hands; and far out of view no picture comes. Just out of
    // view one does: the stage above may get shorter too, and bring this one into it.
    if (!(tall > height + 2) || this.page || this.#glide || this.#settling || this.#transition || this.#reflow || this.#changes.length
      || this.#frozen || this.hasAttribute('fill') || this.#onBottom() || this.ownerDocument.hidden || this.#host?.stats().paused) {
      this.#fitCanvas();
      return;
    }
    this.#fitCanvas(tall);
    if (this.#shortens) return;
    this.#shortens = true;
    compositor.waitForSource(compositor.sourceVersion, SHORTER_MS).then((came) => {
      this.#shortens = false;
      if (this.#canvas !== canvas) return;
      if (came) this.#followHeight();
      else this.#fitCanvas();
    });
  }

  /**
   * Sizes the canvas to its content, or to `tall` if that is more. Run from a mutation, before
   * the frame, it lets the renderer's own ResizeObserver see the new size in that frame; run
   * from a ResizeObserver, only in the next one.
   */
  #fitCanvas(tall = 0) {
    const canvas = this.#canvas;
    if (!canvas) return;
    const again = this.#onPixels();
    const width = this.#contentWidth();
    // (A page stage has both from #placeCanvas and #enterPage.)
    if (this.page ? Math.abs(width - parseFloat(this.#source.style.width)) >= 1 : again || Math.abs(width - this.#given) >= 0.1) this.#setWidth(width);
    // fill: the parent sets the stage's height, and the content takes all of it. In the parent's
    // layout the canvas counts for what the content needs and no more (the rest is a negative
    // margin): as tall as the parent once was, it would not let it get shorter.
    const fill = this.hasAttribute('fill');
    let needs = 0;
    if (fill) {
      this.#source.style.minHeight = '';
      needs = this.#contentHeight();
      canvas.style.marginBottom = `${needs - parseFloat(canvas.style.height)}px`;
      this.#source.style.minHeight = `${isNative() ? wholePixels(exact(this, 'clientHeight')) : this.clientHeight}px`;
    } else if (canvas.style.marginBottom) canvas.style.marginBottom = '';
    const height = Math.max(this.#contentHeight(), this.#glide?.cover ?? 0, tall);
    if (fill) canvas.style.marginBottom = `${needs - height}px`;
    if (Math.abs(parseFloat(canvas.style.height) - height) < 0.1) return;
    // The frame being drawn still has the old size. Until one of the new size is drawn,
    // the old picture keeps its scale, pinned to the top (base.css): cut when the stage
    // shrinks, short when it grows, never squashed.
    const shrinks = height < parseFloat(canvas.style.height);
    canvas.style.objectFit = shrinks ? 'cover' : 'contain';
    canvas.style.objectPosition = shrinks && this.#onBottom() ? 'bottom' : '';
    canvas.style.height = `${height}px`;
    pageMoved();
  }

  /** A page's toasts stand on the bottom of the viewport: when they get shorter, it is from the top. */
  #onBottom() {
    return !!this.#source?.querySelector('[toasts=viewport]');
  }

  /** @internal Where the top of a picture `height` px tall is drawn in a canvas `box` px tall. */
  _pictureTop(box, height) {
    return height > box + 0.5 && this.#onBottom() ? box - height : 0;
  }

  /**
   * The width of the stage's content. A stage takes its own width, except an overlay with no
   * width of its own: its dialog or popover is as wide as its content, and the content,
   * inside the canvas, no longer gives the stage a width. So it is measured, at its natural
   * width, no wider than the viewport (where a dialog would wrap it).
   */
  #contentWidth() {
    const canvas = this.#canvas;
    if (!this.overlay || !canvas) return this.#ownWidth();
    // A width of its own (a drawer's, set by the page) is what is left without the canvas. A margin
    // takes the canvas out, not a width of 0: the polyfill's layer is as wide as the canvas, and
    // Firefox does not lay it out again when only the canvas gets its width back. The layer stayed
    // 0 px wide, and no press reached the content.
    const own = this.#without((stage) => stage.#ownWidth());
    if (own > 0) return own;
    const source = this.#source;
    const was = source.style.width;
    source.style.width = 'max-content';
    const width = isNative() ? exact(source, 'offsetWidth') : source.offsetWidth;
    source.style.width = was;
    // Clear of the sides of the screen, as anchor() places it; a drawer stands against one.
    const sides = /^(left|right)$/.test(this.getAttribute('overlay')) ? 0 : 16;
    return Math.min(width, document.documentElement.clientWidth - sides);
  }

  /** The width the stage gives its content. */
  #ownWidth() {
    return isNative() ? exact(this, 'clientWidth') : this.clientWidth;
  }

  /** What a stage is like without its canvas: a margin takes it out (see #contentWidth). */
  #without(read) {
    const { style } = this.#canvas;
    const { marginRight } = style;
    style.marginRight = '-100000px';
    const value = read(this);
    style.marginRight = marginRight;
    return value;
  }

  /**
   * Gives the canvas and the content a width: on Chrome's own HTML-in-Canvas, rounded up to whole
   * pixels of the screen. In the layout the canvas counts for the width it was asked: a column as wide
   * as what is in it would get wider with it, and the canvas again, without end. What sticks out, less
   * than a pixel, is cut (base.css).
   */
  #setWidth(width, { style } = this.#canvas) {
    const whole = isNative() ? wholePixels(width) : width;
    const { style: content } = this.#source;
    this.#given = width;
    style.width = `${whole}px`;
    // A closed overlay has no width, but its content keeps the last one: the browser lays it out as
    // the dialog opens, before the stage hears of it. In no width, a letter to a line, Safari on the
    // iPad left the rows of a grid as tall as that.
    if (whole || !this.overlay) content.width = style.width;
    else if (!parseFloat(content.width)) content.width = 'max-content';
    style.marginRight = whole > width ? `${width - whole}px` : '';
  }

  /** The height of the content. A page stage gives its own a height (a window of the view). */
  #contentHeight() {
    const source = this.#source;
    if (!source || this.page || !isNative()) return source?.offsetHeight;
    // Whole pixels already (#onPixels), but a computed style has six digits.
    return screenPixels(Math.round(exact(source, 'offsetHeight') * devicePixelRatio));
  }

  /**
   * On Chrome's own HTML-in-Canvas, the content is as many whole pixels of the screen tall as it
   * needs (see wholePixels): the canvas has its size, and shows it as sharp as the page would.
   * Returns whether the density has changed.
   */
  #onPixels() {
    if (this.#density === devicePixelRatio || this.page || !isNative()) return false;
    this.#density = devicePixelRatio;
    this.#source.style.height = `calc-size(auto, round(up, size - ${0.02 / devicePixelRatio}px, ${1 / devicePixelRatio}px) + ${screenPixels(1) - 1 / devicePixelRatio}px)`;
    return true;
  }

  /**
   * @internal Whether the stage waits to start: it is in the view of a page stage that is
   * changing view. The page stage shows the view as a picture, with what a canvas in it shows at
   * that moment: a stage that starts then has drawn nothing yet, and over the polyfill it stayed
   * empty until the end of the transition. As plain HTML its content is in the picture. (Chrome's
   * own HTML-in-Canvas starts those on screen once it has that picture: see #startInside.)
   */
  get _held() {
    const outer = this.parentElement?.closest('loom-stage[page]');
    return Boolean(outer?.dataset.mode && (outer.#turning || !outer.dataset.mode.startsWith('native')));
  }

  /** @internal Whether a transition is under way: what it brings in is not settled yet. */
  get _transitioning() {
    return Boolean(this.#transition);
  }

  /** @internal Draws a frame now (a stage at rest that a page stage has just moved into its canvas). */
  _repaint() {
    this.#compositor?.requestRender();
  }

  /** @internal A copy of what the stage shows, a 2D canvas, or null. A frame is drawn for it (see drawStill in the compositor). */
  async _still() {
    const canvas = this.#canvas;
    if (!canvas || !this.#compositor?.drawn) return null;
    const { width, height } = canvas;
    const pixels = await (await this.#compositor.pixels(width, height))?.();
    return pixels && canvas === this.#canvas ? canvasOf(pixels, width, height) : null;
  }

  /** @internal The live content at its own scale, in a canvas whose size its last picture does not have. */
  _unstretch() {
    this.#canvas?.updateElementGeometry?.(this.#source, { canvasTransform: { a: 1, d: 1 } });
  }

  /** @internal Sizes the canvas to its content now (an overlay whose dialog has just opened). */
  _refit() {
    this.#fitCanvas();
    this.wake();
  }

  /**
   * @internal Resolves after a frame with a new picture of the content at its present size
   * has been drawn (or after `ms`): an overlay that has just been sized starts to open then,
   * never on a picture of its old size. That size is read again `every` so many ms: with an image
   * that comes meanwhile the content gets taller.
   */
  async _settled(ms = 500, every = ms) {
    const compositor = this.#compositor;
    if (!compositor) return;
    const version = compositor.sourceVersion;
    const end = performance.now() + ms;
    let came;
    do came = await compositor.waitForSource(version, Math.min(every, end - performance.now()), undefined, this.#contentHeight());
    while (!came && every < ms && performance.now() < end && compositor === this.#compositor);
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }

  /**
   * Resolves with true once the stage is at rest: no change, fold, transition or overlay under way,
   * its own lists over the page included, and its content at its own size. What is measured there
   * then stays. What does not move the content does not count: a light, a current, moving water.
   * After a frame or two when it is at rest already; with false after REST_MS, if it never is.
   */
  async atRest() {
    const end = performance.now() + REST_MS;
    // A change made in the same task is not known before the next frame, and one frame can fall
    // between two motions.
    for (let still = 0; still < 2;) {
      await nextFrame();
      still = this._moving ? 0 : still + 1;
      if (!still && performance.now() > end) return false;
    }
    return true;
  }

  /** @internal Whether something still moves what stands in the stage (see atRest). */
  get _moving() {
    if (this.#paging || this.parentElement?.closest('loom-stage[page]')?.#paging) return true;
    if (!this.#compositor) return false;
    if (this.#transition || this.#reflow || this.#glide || this.#settling || this.#shortens || this.#changes.length || this.#arrivals.length) return true;
    if (this.#behaviors.some((behavior) => behavior.moving)) return true;
    const [canvas, source] = [this.#canvas, this.#source];
    if (this.page || !canvas?.offsetHeight || !source.offsetHeight) return false;
    // Until the next picture the content is stretched to the canvas (whatever scales the stage itself aside).
    const scale = canvas.getBoundingClientRect().height / canvas.offsetHeight;
    return Math.abs(source.getBoundingClientRect().height / scale - source.offsetHeight) > 1;
  }

  /** @internal Resolves once the stage has drawn a frame (or after a moment): the first one of an overlay that has just started. */
  async _drawn() {
    if (!this.#compositor?.drawn) await this.#compositor?.shown();
  }

  // Text and reflected values can change every frame. Only structural changes
  // need discovery. Custom behaviours retain their full sync() notification.
  #queueSync(records) {
    for (const record of records) {
      if (this.#fullSync) break;
      if (isListMutation(record)) continue;
      if (changesControls(record)) {
        this.#fullSync = true;
        break;
      }
      const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const kind = record.type === 'attributes' ? 'valueSelector' : 'textSelector';
      for (const behavior of this.#contentSync) {
        const selector = behavior.constructor[kind];
        const control = selector && node?.closest(selector);
        if (!control) continue;
        let dirty = this.#dirtyControls.get(behavior);
        if (!dirty) this.#dirtyControls.set(behavior, dirty = new Set());
        dirty.add(control);
      }
    }
    if (this.#syncFrame || !(this.#fullSync || this.#dirtyControls.size || this.#customSync.length)) return;
    this.#syncFrame = requestAnimationFrame(() => {
      this.#syncFrame = 0;
      if (this.#fullSync) this.#sync();
      else {
        for (const [behavior, controls] of this.#dirtyControls) {
          for (const el of controls) if (this.#source.contains(el)) behavior.syncControl(el);
        }
        for (const behavior of this.#customSync) behavior.sync();
        this.wake();
      }
      this.#fullSync = false;
      this.#dirtyControls.clear();
    });
  }

  #sync() {
    if (!this.#source) return;
    for (const button of this.#source.querySelectorAll('button[hold]')) this.#describeHold(button);
    for (const behavior of this.#behaviors) behavior.sync?.();
    this.wake();
  }

  #wakeAfterRegistration() {
    const signal = this.#listeners.signal;
    if (this.#registryWake === signal) return;
    this.#registryWake = signal;
    queueMicrotask(() => {
      if (this.#registryWake !== signal) return;
      this.#registryWake = null;
      if (!signal.aborted) this.wake();
    });
  }

  #installBehavior(name, { Class, component }, index, late = false) {
    let behavior = this.#instances.get(name);
    if (behavior) {
      this.#behaviors.splice(this.#behaviors.indexOf(behavior), 1);
    } else {
      behavior = new Class(this);
      this.#instances.set(name, behavior);
      if (component && behavior.syncControl) this.#contentSync.push(behavior);
      if (!component && behavior.sync) {
        this.#customSync.push(behavior);
        if (late) behavior.sync();
      }
    }
    this.#behaviors.splice(index, 0, behavior);
  }

  /** The instance of a registered behaviour (for tests and tools). */
  behavior(name) {
    return this.#instances.get(name) ?? null;
  }

  #rectsOf(elements) {
    return elements.filter((el) => this.visible(el)).map((el) => this.rectOf(el)).filter((r) => r[2] > 0 && r[3] > 0);
  }

  /** The horizontal band that moves with an element: its column, or the whole stage. */
  #columnOf(el) {
    let node = el;
    while (node.parentElement && node.parentElement !== this.#source) {
      const r = node.getBoundingClientRect();
      const beside = [...node.parentElement.children].some((other) => {
        if (other === node) return false;
        const o = other.getBoundingClientRect();
        if (o.width < 1 || o.height < 1) return false;
        const apart = o.right <= r.left + 1 || o.left >= r.right - 1;
        return apart && o.top < r.bottom && o.bottom > r.top;
      });
      if (beside) {
        const [x, , w] = this.rectOf(node);
        return [x, w];
      }
      node = node.parentElement;
    }
    return [0, this.#source.getBoundingClientRect().width];
  }

  #canPresent() {
    const target = this.#canvas ?? this;
    // (In a view that turns, a motion would wait for the end of the turn, and what awaits it too.)
    if (!this.#compositor || this.reduced || this.#resting || !this.isConnected || this.ownerDocument.hidden || !this.visible(target)) return false;
    const box = target.getBoundingClientRect();
    const view = this.ownerDocument.defaultView;
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0
      && box.top < view.innerHeight && box.left < view.innerWidth;
  }

  // Normally a DOM-only change is synchronous. If a cancelled capture still
  // has its update queued, later changes start in the same microtask order.
  #withoutVisual(update) {
    if (!this.#queuedUpdates) return update?.();
    this.#queuedUpdates++;
    return Promise.resolve().then(() => {
      this.#queuedUpdates--;
      return update?.();
    });
  }

  // A stage shares one ghost texture across cuts, rolls, folds and disclosures.
  // Keep its ownership from the capture request through the last displayed frame.
  #watchVisual() {
    const controller = new AbortController();
    const { signal } = controller;
    this.#visual = controller;
    const doc = this.ownerDocument;
    doc.addEventListener('visibilitychange', () => {
      if (!doc.hidden) return;
      this.#finishVisual(signal);
      this.#endHeight();
    }, { signal });
    this.#motion?.addEventListener('change', () => {
      if (!this.reduced) return;
      this.#finishVisual(signal);
      this.#endHeight();
    }, { signal });
    const Observer = doc.defaultView.IntersectionObserver;
    if (Observer) {
      const observer = new Observer((entries) => {
        if (entries.at(-1)?.isIntersecting === false) this.#finishVisual(signal);
      });
      observer.observe(this.#canvas ?? this);
      signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }
    return signal;
  }

  #finishVisual(signal = this.#visual?.signal, repaint = true) {
    if (!this.#visual || this.#visual.signal !== signal) return;
    const controller = this.#visual;
    this.#visual = null;
    const capturing = this.#transition?.ghosted === false || this.#reflow?.ghosted === false
      || this.#changes.some(c => !c.ghosted);
    // A paint received while waiting for the new source could have left the
    // held ghost onscreen. Present the live source when that wait is cancelled.
    if (repaint && (this.#transition?.ghosted || this.#reflow?.ghosted || this.#changes.some(c => c.ghosted))) {
      this.#compositor?.requestRender();
    }
    this.#transition?.resolve();
    this.#transition = null;
    this.#reflow = null;
    this.#changes = [];
    this.#flights = [];
    if (this.#widthLate || this.#unasked) this.#followWidth();
    controller.abort();
    if (capturing) {
      this.#queuedUpdates++;
      queueMicrotask(() => this.#queuedUpdates--);
    }
  }

  #keyed(scopes = null) {
    const map = new Map();
    let origin;
    // A page stage holds a whole view: only data-morph is read there (not every element's
    // style), and only what shows in its window flies. A scoped cut pairs only the
    // data-morph elements inside its scope.
    const page = this.page;
    const [w, h] = page ? [this.#source.clientWidth, this.#source.clientHeight] : [0, 0];
    const candidates = scopes
      ? scopes.flatMap((scope) => [...(scope.matches?.('[data-morph]') ? [scope] : []), ...scope.querySelectorAll('[data-morph]')])
      : this.#source.querySelectorAll(page ? '[data-morph]' : '*');
    for (const el of candidates) {
      const name = el.dataset.morph || getComputedStyle(el).viewTransitionName;
      if (!name || name === 'none' || map.has(name)) continue;
      if (!this.visible(el)) continue;
      origin ??= this.#source.getBoundingClientRect();
      const rect = this.#layoutRect(el, origin);
      if (rect[2] < 1 || rect[3] < 1) continue;
      if (page && (rect[1] + rect[3] <= 0 || rect[1] >= h || rect[0] + rect[2] <= 0 || rect[0] >= w)) continue;
      map.set(name, { el, rect });
    }
    return map;
  }

  /** Elements keyed by themselves, with their layout rects. */
  #measured(elements) {
    const map = new Map();
    let origin;
    for (const el of elements) {
      if (!this.visible(el)) continue;
      origin ??= this.#source.getBoundingClientRect();
      const rect = this.#layoutRect(el, origin);
      if (rect[2] >= 1 && rect[3] >= 1) map.set(el, { el, rect });
    }
    return map;
  }

  /** The controls outside the elements a transition moves, with their layout rects. */
  #controlsBut(movers) {
    const moved = new Set(movers);
    const within = (el) => {
      for (let up = el; up && up !== this.#source; up = up.parentElement) if (moved.has(up)) return true;
      return false;
    };
    return this.#measured([...(this.#source?.querySelectorAll(CONTROLS) ?? [])].filter((el) => !within(el)));
  }

  /**
   * The rects of the controls of #controlsBut that the update has left where they were: a press on
   * one reaches it while the new picture is awaited (see #opening). Not under what the old picture
   * shows of the elements that move (`over`): there the press is for them.
   */
  #stillThere(stood, over) {
    const now = this.#measured(stood.keys());
    const rects = [];
    for (const [el, { rect }] of stood) {
      const [x, y, w, h] = rect;
      if (now.get(el)?.rect.every((side, i) => Math.abs(side - rect[i]) < 1)
        && !over.some((o) => x < o[0] + o[2] && o[0] < x + w && y < o[1] + o[3] && o[1] < y + h)) rects.push(rect);
    }
    return rects;
  }

  /** Where an element is in the layout, ignoring any flight it is on. */
  #layoutRect(el, s = this.#sourceRect ?? this.#source.getBoundingClientRect()) {
    // In the content's own px. The content can be scaled on screen: by a page that scales
    // the stage, or by the polyfill, which matches it to a picture of an older size until
    // the new one is ready.
    if (this.#scale.rect !== s) {
      const source = this.#source;
      const x = source.offsetWidth > 0 ? s.width / source.offsetWidth : 1;
      const y = source.offsetHeight > 0 ? s.height / source.offsetHeight : 1;
      // offsetWidth and offsetHeight are rounded: a fraction of a pixel is not a scale.
      this.#scale = { rect: s, x: Math.abs(x - 1) < 0.005 ? 1 : x, y: Math.abs(y - 1) < 0.005 ? 1 : y };
    }
    const { x, y } = this.#scale;
    const r = el.getBoundingClientRect();
    return [(r.left - s.left) / x, (r.top - s.top) / y, r.width / x, r.height / y];
  }

  #domTick = (now) => {
    this.#domFrame = 0;
    if (this.#compositor || !this.isConnected) {
      this.#lastDomFrame = null;
      return;
    }
    const dt = this.#lastDomFrame === null ? 0 : Math.max(0, (now - this.#lastDomFrame) / 1000);
    this.#animating = this.#stepBehaviors(now, dt);
    this.#lastDomFrame = this.#animating ? now : null;
    if (this.#animating && !this.#domFrame) this.#domFrame = requestAnimationFrame(this.#domTick);
  };

  #stepBehaviors(now, dt) {
    let active = false;
    for (const behavior of this.#behaviors) active = behavior.step(now, dt) || active;
    return active;
  }

  /** @internal Called by the compositor once per frame. */
  _step(now, dt, cutShort) {
    const version = this.#compositor?.sourceVersion;
    if (this._needsFrames() || version !== this.#copy?.version) {
      this.#news++;
      if (this.#copiesAhead()) {
        clearTimeout(this.#copyTimer);
        this.#copyTimer = setTimeout(() => this.#copyAhead(), COPY_QUIET_MS);
      }
    }
    const frame = this.#step(now, dt, cutShort);
    if (!this.page) {
      live.at = performance.now();
      live.moving = this._needsFrames();
    }
    return frame;
  }

  /** Whether a page stage around this one will want a copy of it when it changes view. */
  #copiesAhead() {
    const page = this.parentElement?.closest('loom-stage[page]');
    return Boolean(page && !page.hasAttribute('static') && navigator.vendor?.startsWith('Apple')
      && !String(this.dataset.mode ?? '').startsWith('native'));
  }

  /**
   * A stage at rest in a page stage's view: the copy the page stage takes when it changes view
   * is made now, while nothing happens, not when the view changes.
   */
  async #copyAhead() {
    const page = this.parentElement?.closest('loom-stage[page]');
    if (!page || page.#paging || this.#frozen || this._needsFrames() || !this.isConnected || !this.#copiesAhead()) return;
    await this._copy(page.#turnDpr(false));
  }

  /**
   * @internal The copy of what the stage shows that a page stage lays over it while its view is in
   * a canvas (see #coverStages): an image at `density`, decoded. The copy made at rest is used while the stage has drawn
   * nothing new since: a frame that only draws the same picture again does not count.
   */
  async _copy(density) {
    const canvas = this.#canvas;
    const kept = this.#copy;
    if (kept && kept.canvas === canvas && kept.news === this.#news && kept.density === density
      && kept.version === this.#compositor?.sourceVersion && kept.width === canvas?.width && kept.height === canvas?.height) {
      return kept;
    }
    this.#copy = null;
    if (!canvas || !this.#compositor?.drawn) return null;
    const width = Math.min(canvas.width, Math.max(1, Math.round(canvas.offsetWidth * density)));
    const height = Math.min(canvas.height, Math.max(1, Math.round(canvas.offsetHeight * density)));
    const opaque = this.#alphaMode() === 'opaque';
    const read = await this.#compositor.pixels(width, height);
    if (!read) return null;
    // The frame drawn for the copy is the last one that counts: not those drawn while it is read.
    const copy = { canvas, news: this.#news, density, version: this.#compositor?.sourceVersion, width: canvas.width, height: canvas.height, image: null };
    const pixels = await read();
    if (!pixels || canvas !== this.#canvas) return null;
    const data = encode(pixels, width, height, opaque);
    const image = new Image();
    image.decoding = 'sync';
    image.src = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image decoding="sync" width="${width}" height="${height}" href="${data}"/></svg>`)}`;
    copy.image = image;
    await image.decode().catch(() => {});
    if (canvas !== this.#canvas) return null;
    this.#copy = copy;
    return copy;
  }

  #step(now, dt, cutShort = false) {
    const scene = this.#scene;
    const u = this.#uniforms;
    scene.reset();
    u.fill(0);
    const sourceRect = this.#source.getBoundingClientRect();
    this.#sourceRect = sourceRect;
    this.#flights = [];
    const held = Boolean(this.#transition?.ghosted || this.#reflow?.ghosted || this.#changes.some((c) => c.ghosted));
    let active = this.#stepBehaviors(now, dt);

    const skin = this.skin;
    const colors = this.#colors;
    const role = (name, fallback) => colors[skin.roles?.[name]] ?? fallback;
    u.set(role('bg', [0, 0, 0]), U.bg);
    u.set(role('hot', [1, 1, 1]), U.hot);
    u.set(role('rim', [1, 1, 1]), U.holo);
    u.set(role('void', role('bg', [0, 0, 0])), U.void);
    u.set([skin.shader.scanlines, skin.shader.chroma, skin.shader.crumble, skin.shader.hatch], U.style);
    u[U.wipeDir] = 1;
    u[U.alpha] = this.overlay || this.page || this.hasAttribute('bare') ? 1 : 0;
    const whole = [0, 0, sourceRect.width, sourceRect.height];
    this.#ctx = { colors, now, reduced: this.reduced, whole, durations: skin.durations, stage: this };
    if (this.#plain && !((this.#compositor?.sourceVersion ?? -1) > this.#plain.after)) {
      // The picture still has the CSS look of the controls' states: nothing is drawn over it.
      // Checked here, the first picture in the WebGPU look gets its lights in its first frame.
      this.#sourceRect = null;
      this.#animating = false;
      return { data: scene.data, count: 0, mask: scene.mask, maskHi: scene.maskHi, tail: scene.tail, tailCount: 0, uniforms: u, opening: null, turning: false };
    }

    const resting = this.#resting;
    if (resting) {
      // The line of light passes when the turn is over, however long the stage has been in view by then.
      if (this.#boot) this.#boot.due = true;
    } else if (this.#boot && Number.isNaN(this.#boot.start) && this.#boot.wait && !this.#inView()) this.#parkBoot();
    else if (this.#boot && Number.isNaN(this.#boot.start) && !this.#boot.due && this.#late()) {
      // In view for a while before it could start (a scroll that never paused): a line now
      // would come late. The stage takes over without one.
      this.#boot = null;
    } else if (this.#boot) {
      if (Number.isNaN(this.#boot.start)) this.#boot.start = now;
      const k = (now - this.#boot.start) / (skin.boot?.ms ?? 1);
      if (k >= 1) this.#boot = null;
      else {
        u[U.bootActive] = this.#boot.over ? 2 : 1;
        u[U.bootLine] = easeInOutCubic(clamp01(k)) * (sourceRect.height + 6) - 2;
        active = true;
      }
    }

    const t = this.#transition;
    this.#slides = [];
    /** What stands below `y` on the screen, `height` px of it, comes from `by` px lower in the picture. */
    const slide = (x, y, width, height, by) => {
      if (by) this.#slides.push([x, y + by, width, height, -by]);
      return [[x, y, width, height], [0, by]];
    };
    const room = this.#glide?.room;
    if (this.#stepHeight(now)) active = true;
    this.#uncovered = null;
    if (room && !t && !this.#reflow) {
      const glide = this.#glide;
      const shown = !glide ? room.by : glide.panel - room.was;
      this.#uncovered = { el: room.el, shown };
      const moved = slide(0, room.top + shown, sourceRect.width, BELOW, room.by - shown);
      if (glide && !glide.held) scene.push(SHIFT, ...moved);
    }
    if (cutShort) {
      // The motion on the screen ends for the one that follows, which waits for this very frame to
      // go on from it: the picture stands as it was, not where that motion would have ended.
      u[U.wipeActive] = 1;
    } else if (t?.ghosted) {
      // 2: a transition without a cut, where what does not fly stays put and keeps its lights.
      u[U.wipeActive] = t.cut ? 1 : 2;
      u[U.wipeBand] = t.band;
      u[U.wipeSlant] = t.slant;
      // Pending visuals hold a still picture. Source paints and the callback
      // settling will wake the compositor when there is something new to draw.
      if (!t.pending) active = true;
      u[U.wipeDir] = t.direction;
      u[U.wipeStyle] = t.style;
      if (t.scope) u.set(t.scope, U.scope);
      if (t.scope && t.slide) {
        // What is under the region stands on its bottom edge, which moves with the panel's.
        const { from, to } = t.slide;
        const glide = this.#glide;
        const bottom = !glide ? to : glide.held ? from : to + glide.panel - glide.panelTo;
        const line = bottom + 2;
        u[U.scope + 3] = line - t.scope[1];
        if (t.pending) scene.push(GHOST, [0, line, sourceRect.width, BELOW], ZERO4, ZERO4, 0, 0, 1);
        else if (to !== bottom) scene.push(SHIFT, ...slide(0, line, sourceRect.width, BELOW, to - bottom));
      }
      if (t.pending) {
        u[U.wipeFront] = 0;
        // Waiting for the new picture: everything stands where it was.
        for (const rect of t.exits) scene.push(GHOST, rect, ZERO4, ZERO4, 0, 0, 1);
        for (const { a, b, el } of t.pairs) {
          scene.push(MORPH, a, a, b, 0, 0, 0);
          if (el) this.#flights.push({ el, to: b, now: a });
        }
      } else {
        if (Number.isNaN(t.start)) t.start = now;
        const e = now - t.start;
        // Without a cut the whole new page is there at once; only the elements fly.
        u[U.wipeFront] = t.cut ? easeInOutCubic(clamp01(e / t.ms)) * (1 + t.band) : 1 + t.band;
        let end = Math.max(t.cut ? t.ms : 0, t.arrives ? ARRIVE_MS : 0);
        t.exits.forEach((rect, i) => {
          if (t.exit) {
            // An exit of its own (core/primitives.js: `exit`): the shards of the old picture.
            const it = t.exit.exit.item(rect, e, { ...t.exitFx[i], whole });
            if (it) scene.push(t.exit.kind, it.rect, it.p, it.parts ? [it.q[0], it.q[1], it.q[2], scene.extend(it.parts)] : it.q, ...it.h);
            end = Math.max(end, t.exit.exit.ms);
            return;
          }
          const k = clamp01(e / EXIT_MS);
          // Fast at first: what is removed starts to go at once.
          if (k < 1) scene.push(GHOST, rect, ZERO4, ZERO4, 0, Math.sqrt(k), 1);
          end = Math.max(end, EXIT_MS);
        });
        t.pairs.forEach(({ a, b, el, picture, flying }, i) => {
          // One that was in flight already does not wait again.
          const delay = flying ? 0 : t.cut ? 40 + i * 35 : 20 + Math.min(i, 14) * 24;
          const r = flight(a, b, i, e - delay);
          // The streak: where the element was ~90 ms ago, as a vector toward it.
          const r0 = flight(a, b, i, e - delay - 16);
          let vx = (r[0] + r[2] / 2 - r0[0] - r0[2] / 2) * (90 / 16);
          let vy = (r[1] + r[3] / 2 - r0[1] - r0[3] / 2) * (90 / 16);
          const speed = Math.hypot(vx, vy);
          if (speed > 160) {
            vx *= 160 / speed;
            vy *= 160 / speed;
          }
          const dissolve = picture ?? (!t.morphMs ? clamp01((e - delay - 140) / 480)
            : flying ? flowsOn(clamp01(e / t.morphMs)) : clamp01((e - delay - 60) / t.morphMs));
          // The trail looks back along the motion: from a point behind, ahead is the element.
          scene.push(MORPH, r, a, b, dissolve, vx, vy);
          if (el) this.#flights.push({ el, to: b, now: r });
          end = Math.max(end, delay + FLIGHT_MS, t.morphMs ? delay + 60 + t.morphMs : 0);
        });
        if (e > end + 16) {
          // The last frame of the transition is the plain live page.
          scene.reset();
          this.#flights = [];
          u[U.wipeActive] = 0;
          this.#finishVisual(this.#visual.signal, false);
        }
      }
    }

    if (!t) {
      for (const c of this.#changes) {
        if (!c.pending) active = true;
        const rect = c.kind === 'roll' && c.rect ? [c.rect[0] + 1, c.rect[1] + 1, c.rect[2] - 2, c.rect[3] - 2] : c.rect;
        if (c.drum) {
          // It turns while its new picture is made, too.
          if (c.drum.step(dt)) active = true;
          else if (!c.pending) c.done = true;
          c.drum.push(scene);
        }
        if (!rect) continue;
        if (c.pending) {
          if (c.ghosted) scene.push(GHOST, rect);
          continue;
        }
        if (Number.isNaN(c.start)) c.start = now;
        if (c.kind === 'roll') {
          this.draw('rolled', scene, { el: c.el, rect, t: now - c.start, direction: c.direction });
        } else {
          const k = clamp01((now - c.start) / UNFOLD_MS);
          // unfold: the new picture is uncovered top-down; fold: the old one shuts upward.
          const shown = rect[3] * (c.kind === 'unfold' ? easeOutCubic(k) : 1 - easeOutCubic(k));
          if (c.kind === 'unfold') scene.push(GHOST, [rect[0], rect[1] + shown, rect[2], rect[3] - shown]);
          else scene.push(GHOST, [rect[0], rect[1], rect[2], shown]);
          this.draw('unfold', scene, { el: c.el, rect, line: rect[1] + shown, k, opening: c.kind === 'unfold' });
          if (k >= 1) c.done = true;
        }
      }
      this.#changes = this.#changes.filter((c) => !c.done);
    }
    this.#arrivals = this.#arrivals.filter((a) => a.el.isConnected);
    const arriving = [];
    for (const a of this.#arrivals) {
      // Half assembled, it would stand so for the whole turn.
      if (resting) {
        a.done = true;
        continue;
      }
      // Added by a transition: it assembles once the new picture is there.
      if (this.#transition?.pending && Number.isNaN(a.start)) continue;
      if (this.#glide?.room?.el === a.el && this.#glide.held) continue;
      active = true;
      const waits = this.#awaited(a);
      if (waits) a.start = NaN;
      else if (Number.isNaN(a.start)) a.start = now;
      const k = waits ? 0 : clamp01((now - a.start) / ARRIVE_MS);
      if (this.visible(a.el)) arriving.push([a, k, waits]);
      if (k >= 1) a.done = true;
    }
    this.#arrivals = this.#arrivals.filter((a) => !a.done);

    const r = this.#reflow;
    if (r && !t) {
      if (!r.pending) active = true;
      const [cx, cw] = r.column ?? [0, 0];
      if (r.pending) {
        // Until the new picture is on the GPU, below the summary shows the old one.
        if (r.ghosted) scene.push(GHOST, [cx, r.line, cw, BELOW]);
        // The lights stand with it.
        for (const [i, { was, from, line, open, height }] of (r.parts ?? []).entries()) {
          const after = was + from;
          const next = r.parts[i + 1];
          slide(cx, after, cw, next ? next.was - after : BELOW, line + (open ? height : 0) - after);
        }
      } else {
        if (Number.isNaN(r.start)) r.start = now;
        const k = clamp01((now - r.start) / (r.open ? skin.durations.reveal : skin.durations.shut));
        const e = r.open ? easeOutCubic(k) : easeInOutCubic(k);
        // Down the column, one body or two (an exclusive group): each opens or shuts under its
        // summary, and what follows it slides with its edge. moved: how much lower than in the old
        // picture a part stands now.
        let moved = 0;
        r.parts.forEach((part, i) => {
          const H = part.height;
          // h: how much of the body is shown now.
          const h = part.from + ((part.open ? H : 0) - part.from) * e;
          part.shown = h;
          const line = part.was + moved;
          const next = r.parts[i + 1];
          if (part.el === r.details) r.shown = h;
          if (!part.open) {
            // The body shuts upward; the skin may have its lowest rows crumble away.
            scene.push(GHOST, [cx, line, cw, h], [0, part.was - line, 0, 0], ZERO4, Math.min(skin.disclosure.crumble, H * 0.5));
          } else if (part.line !== line) scene.push(SHIFT, ...slide(cx, line, cw, h, part.line - line));
          moved += h - part.from;
          scene.push(SHIFT, ...slide(cx, line + h, cw, next ? next.was + moved - line - h : BELOW, part.line + (part.open ? H : 0) - line - h));
          this.draw('reveal', scene, { el: part.el, column: [cx, cw], line, shown: h, k, opening: part.open });
        });
        if (k >= 1) this.#reflow = null;
      }
    }

    if (!this.#transition && !this.#reflow && !this.#changes.length) this.#finishVisual();
    for (const behavior of this.#behaviors) behavior.emit(scene, now);
    // Over all the rest: the lights of what is not there yet are not there either.
    for (const [{ el, from, rgb }, k, waits] of arriving) {
      const rect = this.rectOf(el);
      if (!from || waits) scene.push(MATERIALIZE, rect, [1 - easeOutCubic(k)]);
      else scene.push(MATERIALIZE, rect, [1, ...from, arrivalFront(rect, from, k)], rgb ?? ZERO4);
    }
    this.#sourceRect = null;
    this.#animating = active;
    return { data: scene.data, count: scene.count, mask: scene.mask, maskHi: scene.maskHi, tail: scene.tail, tailCount: scene.tailCount, uniforms: u, opening: this.#opening(), turning: cutShort || Boolean(this.#transition || r), held: cutShort || held };
  }

  /** What is opening in the frame being made, for the presses on it (see mapOpening); null at rest. */
  #opening() {
    const r = this.#reflow?.ghosted && !this.#transition ? this.#reflow : null;
    const t = this.#transition;
    // A new element has its room already, and the picture is from before: what is under it is still seen where it was.
    const room = !t && !this.#reflow && this.#glide?.held ? this.#glide.room : null;
    const slide = t?.slide && t.pending ? { pending: true, line: t.slide.from + 2, column: [0, this.#source.clientWidth], moves: [[t.slide.from + 2, t.slide.to - t.slide.from]] }
      : r ? { moves: r.moves, open: r.open, pending: r.pending, line: r.line, by: r.height, shown: r.shown, column: r.column ?? [0, 0], rest: r.rest }
        : room && { pending: true, line: room.top, column: [0, this.#source.clientWidth], moves: [[room.top, room.by]] };
    // A list that folds has gone already: a press there reaches what it was over (see Overlays.yield).
    const rects = t ? (t.pending ? t.stands : []) : this.#changes.filter((c) => c.rect).map((c) => c.rect);
    const whole = this.#behaviors.some((behavior) => behavior.arriving);
    return slide || rects.length || whole ? { slide, rects, whole } : null;
  }

  /** @internal What has started to open after the last frame: its picture is from before. */
  _started() {
    const opening = this.#opening();
    return opening?.slide ? { ...opening, slide: { ...opening.slide, pending: true, shown: this.#reflow?.from ?? 0 } } : opening;
  }

  /** @internal */
  _needsFrames() {
    return Boolean(this.#animating || (this.#boot && !this.#boot.parked) || this.#arrivals.length) && !this.#resting;
  }

  /**
   * Whether the stage is in the view of a page stage that changes view: no motion of its own.
   * Over the polyfill it draws nothing. In Chrome's own HTML-in-Canvas it draws the frames it is
   * asked for, one at a time: for each of them the browser copies the whole view again, and reads
   * every canvas in it back from the GPU while the page waits. On a Pixel 7 Pro that was 8.5 ms
   * a canvas, and a turn ran at 30 frames a second for as long as a stage in the new view moved.
   */
  get #resting() {
    return this.#frozen || Boolean(this.parentElement?.closest('loom-stage[page]')?.#turning);
  }

  /** Whether enough of the stage is on screen to see a line of light cross it: 30 % of what can show. */
  #inView() {
    const r = this.getBoundingClientRect();
    const win = this.ownerDocument.defaultView;
    const w = win.innerWidth, h = win.innerHeight;
    if (r.right <= 0 || r.left >= w) return false;
    return Math.min(r.bottom, h) - Math.max(r.top, 0) >= Math.min(r.height, h) * 0.3;
  }

  /**
   * Notes when the stage came into view before it started: its line of light must not come late.
   * Out of view again, it forgets: seen only as HTML in passing, the stage keeps its line for the
   * next time it comes in.
   */
  #noteSeen() {
    this.#seen?.disconnect();
    this.#seenAt = null;
    const win = this.ownerDocument?.defaultView;
    if (this.overlay || typeof win?.IntersectionObserver !== 'function') return;
    // Every tenth of the stage: #inView asks for 30 % of what can show. Held under the last
    // picture of a page stage's transition (see _held), or inert under a loader, it is not seen.
    this.#seen = new win.IntersectionObserver(() => {
      this.#seenAt = this.#inView() && !this._held && !this.closest('[inert]') ? this.#seenAt ?? performance.now() : null;
    }, { threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] });
    this.#seen.observe(this);
  }

  /** Whether the stage has been in view for so long before it started that a line of light would come late. */
  #late() {
    return this.#seenAt !== null && performance.now() - this.#seenAt > LATE_SWEEP_MS;
  }

  /** Keeps the line of light for when the stage comes into view, drawing nothing until then. */
  #parkBoot() {
    this.#boot.parked = true;
    this.#seenAt = null; // out of view: the line waits for the next time it comes in
    if (this.#viewWait) return;
    const win = this.ownerDocument.defaultView;
    const wait = new AbortController();
    this.#viewWait = wait;
    const look = () => {
      if (!this.#inView()) return;
      wait.abort();
      this.#viewWait = null;
      if (this.#boot) this.#boot.parked = false;
      this.wake();
    };
    // Capture: a scroll inside any container reaches the window on its way down.
    win.addEventListener('scroll', look, { capture: true, passive: true, signal: wait.signal });
    win.addEventListener('resize', look, { passive: true, signal: wait.signal });
  }

  /** @internal A frame drawn at the canvas's size: its picture fills it again. */
  _sized(cssWidth, cssHeight) {
    const canvas = this.#canvas;
    if (!canvas?.style.objectFit) {
      this.#settling = false;
      return;
    }
    if (Math.abs(cssHeight - parseFloat(canvas.style.height)) < 1 && Math.abs(cssWidth - canvas.clientWidth) < 1) {
      canvas.style.objectFit = '';
      this.#settling = false;
    }
  }

  /** @internal */
  _attachCompositor(compositor, canvas = this.#canvas) {
    if (canvas === this.#canvas) this.#compositor = compositor;
    // Made again after a device loss: while the host is kept, at rest, its canvas is not the stage's.
    if (this.#kept?.canvas === canvas) this.#kept.compositor = compositor;
  }

  /** @internal */
  _detachCompositor(compositor) {
    if (this.#kept?.compositor === compositor) this.#kept.compositor = null;
    if (this.#compositor === compositor) {
      this.#compositor = null;
      this.#finishVisual();
      this.#endHeight();
    }
  }

  /** A page stage at rest: plain HTML. Only its runtime is readied, when the page is idle. */
  #connectPage() {
    this.#instances = new Map();
    this.#behaviors = [];
    this.#customSync = [];
    this.#contentSync = [];
    if (!navigator.gpu || this.hasAttribute('static')) return;
    const connection = this.#listeners.signal;
    this.#trackPresses();
    this.#trackSwapPresses();
    (globalThis.requestIdleCallback ?? setTimeout)(() => {
      if (connection.aborted) return;
      loadRuntime()
        .then(() => sharedDevice())
        .then((device) => warmCompositor(device, navigator.gpu.getPreferredCanvasFormat()))
        .catch(() => {});
    });
  }

  /**
   * A page stage's transition: the visible part of the view moves into a canvas of its size
   * for the time of the transition (whatever the height of the view), the new view shows
   * from its top, and the page gets its HTML back when the transition ends, scrolled so the
   * new view stays where it was shown. (The change itself is #turnPage; here, what happens
   * when another view is asked for meanwhile.)
   */
  async #pageTransition(update, options) {
    const { view } = options;
    const ask = { view, update, stay: options.stay, over: view === undefined ? null : Promise.withResolvers() };
    if (this.#paging) {
      const turn = this.#turn;
      if (view === undefined || turn.ask.view === undefined) {
        // A change of view asked for while another one waits for its picture comes after it: the
        // view asked for last is the one that stays.
        await this.#updated?.promise;
        await update?.();
        return;
      }
      // By name: before the swap it takes the place of the view that was to come; after it, it
      // waits for the end, and is not needed if it is the one that shows.
      turn.asks.push(ask);
      if (!turn.shown) turn.ask = ask;
      else turn.next = view === turn.shown.view ? null : ask;
      return ask.over.promise;
    }
    const turn = (this.#turn = { ask, asks: [], shown: null, next: null });
    /** Runs a request's update. What goes wrong in one is told to whoever asked for it. */
    const show = async (asked) => {
      turn.shown = asked;
      try {
        await asked.update?.();
      } catch (error) {
        if (asked === ask) throw error;
        asked.over.reject(error);
      }
    };
    try {
      await this.#turnPage(() => show(turn.ask), options);
    } finally {
      const { next } = turn;
      if (next) {
        await show(next);
        if (!next.stay) this.#toTop();
      }
      for (const { view: name, over } of turn.asks) over.resolve(name === turn.shown?.view);
    }
    if (view !== undefined) return view === turn.shown.view;
  }

  /** Scrolls the page to the top of a view that came without a turn, as #placeNewView does. */
  #toTop() {
    const top = this.getBoundingClientRect().top + scrollY;
    window.scrollTo({ left: 0, top: top < innerHeight ? 0 : top, behavior: 'instant' });
  }

  async #turnPage(update, options) {
    const plain = !navigator.gpu || this.reduced || this.hasAttribute('static')
      || matchMedia('(forced-colors: active)').matches || !this.isConnected;
    const box = this.getBoundingClientRect();
    const top = Math.max(box.top, 0);
    const bottom = Math.min(box.bottom, innerHeight);
    if (plain || bottom - top < 1 || box.width < 1) {
      await update?.();
      return;
    }
    this.#paging = true;
    const updated = (this.#updated = Promise.withResolvers());
    const follow = new AbortController();
    let ran = false;
    let failed = false;
    const run = async () => {
      ran = true;
      follow.abort();
      updated.resolve();
      try {
        await update?.();
      } catch (error) {
        failed = true;
        throw error;
      }
    };
    let active = false;
    try {
      active = await this.#activatePage(this.#generation, follow.signal);
      if (!active) {
        await run();
        return;
      }
      this.#pageInner = true;
      await this.transition(async () => {
        this.#endSwap();
        // The old view was the visitor's until now: a press on it ends first, and its click lands.
        if (this.#kept) await afterLiveFrame();
        await this.#released(PRESS_MS);
        await run();
        this.#endLeaving();
        this.#showStages?.();
        // Given back meanwhile (a failed effect, a stage taken out of the page): nothing to place.
        if (!this.#pageRestore) return;
        if (options.stay) this.#placeSameView();
        else this.#placeNewView();
      }, options);
    } catch (error) {
      // The page's own error, in its update: the page gets it, as from any other stage.
      if (failed) throw error;
      if (!active && this.#pageRestore) this.#deactivatePage();
      this.dispatchEvent(new CustomEvent('loom-fallback', { bubbles: true, detail: { error } }));
      // No picture (a browser with WebGPU and no adapter to give): the view changes all the same.
      if (!ran) await run();
    } finally {
      this.#endSwap();
      // The view goes back to the page: in a frame of its own (it is laid out and painted again), and
      // not under a press, which would lose its click.
      if (active) await afterLiveFrame();
      if (active) await this.#released();
      if (active) this.#giveBack();
      follow.abort();
      updated.resolve();
      this.#updated = null;
      this.#paging = false;
    }
  }

  /** The stages of the view that are on screen. */
  #stagesInSight() {
    return [...this.#source.querySelectorAll('loom-stage')].filter((stage) => {
      const r = stage.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    });
  }

  /**
   * The copies of the stages in sight, for #cover. In Safari (measured on iPadOS 27.2) a WebGPU
   * canvas at rest loses what it shows when it is moved: while the view waits as HTML for its
   * picture, its stages were empty for some 100 ms. (The picture itself has had them since the
   * polyfill's 1.1.1.) In an SVG image of its own, with decoding="sync", the copy is there at once.
   */
  async #copiesOfStages() {
    if (!navigator.vendor?.startsWith('Apple')) return [];
    // The picture of the view is made at the transition's density: so is each copy. Most were
    // made at rest (see _copy).
    const density = this.#turnDpr(false);
    return Promise.all(this.#stagesInSight().filter((stage) => stage.#canvas).map(async (stage) => {
      return { stage, image: (await stage._copy(density))?.image };
    }));
  }

  /**
   * Lays the copy of a stage over its canvas. It stays until the stage has drawn again after the
   * view is back in the page (#letGo): taken away earlier, it would change the view, and the
   * polyfill would make the whole picture of it again.
   */
  #cover(image, [left, top, width, height]) {
    const canvas = this.#canvas;
    image.className = 'loom-cover';
    image.alt = '';
    image.setAttribute('aria-hidden', 'true');
    image.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;max-width:none;max-height:none;min-width:0;min-height:0;border:0;padding:0;object-fit:fill`;
    // Only the copy: under it a transparent stage's canvas would show twice in the picture.
    canvas.style.opacity = '0';
    canvas.after(image);
  }

  /** Takes the copy of #cover away once the stage has drawn. */
  async #uncoverDrawn() {
    const canvas = this.#canvas;
    const image = this.querySelector(':scope > .loom-cover');
    if (!image) return;
    await this.#compositor?.shown(1000);
    if (canvas) canvas.style.opacity = '';
    image.remove();
  }

  /**
   * The end of a page stage's transition: the page gets its HTML back, as sharp as the screen shows
   * it. The stages of the new view that waited for it (see _held) start now, each under its HTML
   * until it has drawn: the lazy ones as they do anywhere, the others here, first those on screen.
   */
  #giveBack() {
    const inSight = new Set(this.#stagesInSight());
    const waiting = [...this.#source.querySelectorAll('loom-stage:not([loading=lazy])')]
      .filter((stage) => stage._held && stage.#startEnhancement)
      .sort((a, b) => inSight.has(b) - inSight.has(a));
    this.#deactivatePage();
    putOffStarts(this.ownerDocument);
    void this.#startWaiting(waiting);
  }

  /** One a frame: together they were a long one. */
  async #startWaiting(stages) {
    for (const stage of stages) {
      await afterLiveFrame();
      // Held again: the next transition has begun, and starts them when it ends.
      if (!stage._held && stage.isConnected) void stage.ready;
    }
  }

  /** Whether the line of light passes over the stage when it starts: not over an overlay, which opens with its own motion. */
  #sweeps() {
    // boot="none" on the stage or around it (an app's start-up): it starts without one.
    return !this.reduced && Boolean(this.skin.boot) && !this.overlay && this.closest('[boot]')?.getAttribute('boot') !== 'none';
  }

  #endScan() {
    if (!this.#boot?.over) return;
    this.#boot = null;
    this.wake();
  }

  /** Moves the visible part of a page stage's view into a canvas over it, and starts its compositor. */
  async #activatePage(generation, following) {
    // What the picture needs may be slow to come, or never come (a font, an adapter that does not
    // answer): the visitor has asked for another view, and gets it without a transition. Until it
    // is there the next ones do not wait at all.
    if (this.#starting?.late) return false;
    const starting = (this.#starting = { late: false });
    const start = (async () => {
      const runtime = await loadRuntime();
      await document.fonts?.ready;
      const device = await sharedDevice();
      await warmCompositor(device, navigator.gpu.getPreferredCanvasFormat());
      return { runtime, device };
    })().finally(() => {
      if (this.#starting === starting) this.#starting = null;
    });
    let timer = 0;
    const started = await Promise.race([start, new Promise((resolve) => (timer = setTimeout(resolve, PAGE_START_MS, null)))]).finally(() => clearTimeout(timer));
    if (!started) {
      starting.late = true;
      start.catch(() => {});
      return false;
    }
    const { runtime, device } = started;
    const native = String(runtime.mode).startsWith('native');
    // The line of light that still passes over a stage would stand still in the picture of the view.
    if (!native) for (const stage of this.#source.querySelectorAll('loom-stage')) stage.#endScan();
    const copies = native ? [] : await this.#copiesOfStages();
    if (!native) await afterLiveFrame();
    await this.#released();
    if (generation !== this.#generation || !this.isConnected) return false;
    let place = this.#pageWindow();
    if (!place) return false;
    this.#readColors(true);
    if (!native) {
      // The polyfill keeps the view on screen as the HTML it is, over its canvas (livefirst), until
      // the canvas draws it: the two change places in one frame, and nothing has to cover the wait.
      // The canvas comes in one frame and the view goes into it in the next one: together, and in
      // the task of the click that asked for it, they were 70 ms without a frame on an iPad.
      this.#keepHost(device);
      this.#holdStill(copies);
      this.#placeCanvas(runtime, place, native);
      await afterLiveFrame();
      await this.#released();
      // Given back meanwhile: a stage taken out of the page, a kept host that failed.
      if (generation !== this.#generation || !this.isConnected || !this.#pageRestore) return false;
      place = this.#pageWindow();
      if (!place) {
        this.#deactivatePage();
        return false;
      }
      this.#placeCanvas(runtime, place, native);
      this.#enterPage(place, native);
      this.#followScroll(following);
      const entered = await this.#hostPage(runtime, generation, native, device);
      if (entered) await this.#compositor?.waitForSource(-1, 800, undefined, place.height);
      return entered;
    }
    const move = (translate = '') => {
      this.#placeCanvas(runtime, place, native);
      this.#canvas.style.translate = translate;
      this.#enterPage(place, native);
    };
    // A canvas just moved in shows nothing until its first picture is drawn, a frame or two
    // after the move: Chrome's own HTML-in-Canvas can present it before it has drawn. A view
    // transition holds the picture of the screen (base.css), and lets go once the canvas has
    // drawn. Only the move happens in its callback: the browser draws no frame of the page while
    // the callback runs; the compositor starts after it.
    // While the browser takes that picture it draws nothing, of the whole page: up to a tenth of a
    // second on a phone, with the press on the nav standing still. The transition of an element
    // (newer versions of Chrome) holds the stage alone, and the rest of the page goes on.
    const clips = typeof this.startViewTransition === 'function' && !document.activeViewTransition && !this.activeViewTransition
      ? clipsIn(this.#source) : null;
    const lone = clips && ((place.full + PICTURE_ROOM) * devicePixelRatio <= PICTURE_MAX || this.#shorten(place));
    const scope = lone ? this : document;
    if (typeof scope.startViewTransition === 'function' && !document.activeViewTransition && !this.activeViewTransition) {
      const alone = scope === this;
      const root = alone ? this : document.documentElement;
      const { height } = this.style;
      // Of an element much taller than the screen Chrome takes the top, wherever the page is
      // scrolled: the view becomes the window of its visible part now, still in the page.
      if (alone) {
        if (!this.#short) {
          this.#windowOf(place);
          Object.assign(this.#source.style, { position: 'relative', top: `${place.top - place.box.top}px` });
        }
        this.#scrollTo(place);
        // While its address bar is shown, Chrome on Android stretches the picture of a stage that is not
        // taller than the view by the height of the bar. What a shadow paints counts, seen or not.
        const { boxShadow } = getComputedStyle(this);
        this.#shadow = this.style.boxShadow;
        this.style.boxShadow = `${boxShadow === 'none' ? '' : `${boxShadow}, `}0 ${PICTURE_ROOM}px transparent`;
      }
      if (alone) this.#keepStages(clips);
      root.classList.add('loom-page-swap');
      let entered = false;
      const swap = scope.startViewTransition(() => {
        if (!alone) return move();
        // The page goes on, and may have scrolled since.
        place = this.#pageWindow() ?? place;
        if (!this.#short) {
          this.style.height = height;
          Object.assign(this.#source.style, { position: '', top: '' });
        }
        // Until it ends, the stage is what a fixed box in it is placed from, not the screen. Written
        // before the view goes in: it takes its focus along, and Chrome scrolls the page to where
        // the focused control is then.
        move(this.#toScreen());
        this.#followScroll(following);
      });
      swap.finished.catch(() => {}).finally(() => {
        root.classList.remove('loom-page-swap');
        // Ended by somebody else: a transition of the document, a stage taken out of the page.
        if (this.#swap === swap) this.#endSwap();
      });
      // Skipped before it shows (a stage that could not start): its ready rejects.
      swap.ready.then(() => alone && this.#swap === swap && this.#levelSwap(), () => {});
      this.#swap = swap;
      try {
        await swap.updateCallbackDone;
        entered = await this.#hostPage(runtime, generation, native);
        if (entered) await this._settled(800);
      } finally {
        if (!entered) this.#endSwap();
      }
      return entered;
    }
    move();
    const entered = await this.#hostPage(runtime, generation, native);
    // The old view's picture first: the transition keeps it as the page that leaves.
    if (entered) await this._settled(800);
    return entered;
  }

  /**
   * The window of a page stage on the screen, or null: from the top of the stage's visible part
   * to the bottom of the viewport (the new view may be taller).
   */
  #pageWindow() {
    const box = this.#pageBox();
    const top = Math.max(box.top, 0);
    const height = innerHeight - top;
    if (box.bottom <= 0 || height < 1) return null;
    // The stages of the view that this window leaves out (not one in a dialog, which is over the page).
    const outside = [...this.#source.querySelectorAll('loom-stage')].filter((stage) => {
      const r = stage.getBoundingClientRect();
      return r.width > 0 && !stage.overlay && (r.bottom <= top || r.top >= innerHeight);
    });
    return { box, top, height, full: this.#short?.full ?? this.offsetHeight, outside };
  }

  /** The canvas of #activatePage, over the visible part of the view: empty, and deaf to the pointer. */
  #placeCanvas(runtime, { box, top, height }, native) {
    const canvas = this.#canvas ?? this.#kept?.canvas ?? document.createElement('canvas');
    canvas.className = 'loom-canvas';
    if (native) this.#capFrames(canvas);
    else {
      canvas.setAttribute('livefirst', '');
      // The cap is for motion (see #runTransition): until then the canvas draws a few single frames,
      // each as soon as its picture is there.
      canvas.removeAttribute('framecap');
    }
    Object.assign(canvas.style, {
      position: 'fixed', left: `${box.left}px`, top: `${top}px`, width: `${box.width}px`, height: `${height}px`, margin: '0',
      // Until the view is in it: Chrome shows the last picture of a canvas that comes back.
      opacity: '0', pointerEvents: 'none',
    });
    // The bitmap has the size the compositor will give it (see the polyfill's effects host) before
    // the view moves in: the first picture of the view, which may start before the compositor,
    // is made at that density, not at a 300 x 150 canvas's, and is not made again.
    // Its size is the one just written, in the 1/64 px of a layout: reading it back would lay
    // the page out once more in the middle of the move (10 ms for 750 elements on an iPad).
    const density = this.#turnDpr(native);
    const pixels = (px) => Math.max(1, Math.round((Math.floor(px * 64) / 64) * density));
    const [bitmapWidth, bitmapHeight] = [pixels(box.width), pixels(height)];
    if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
    if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
    if (this.#canvas) return;
    this.#canvas = canvas;
    this.#pageRestore = { height: (this.#short?.inline ?? this.style).height, entered: false };
    // The stage says it is drawn by WebGPU before its view goes into the canvas. Said after the
    // move, it changed the CSS of a view whose first picture was being made, and the polyfill
    // threw that picture away.
    this.dataset.renderer = 'webgpu';
    this.dataset.mode = runtime.mode;
    this.insertBefore(canvas, this.#source);
    canvas.setAttribute('content', 'drawable');
  }

  /**
   * The content becomes a window of the visible part (with room under a view that ends above the
   * bottom of the screen), and the stage keeps its place in the page.
   */
  #windowOf({ box, top, height, full }) {
    const source = this.#source;
    if (!this.#short) this.style.height = `${full}px`;
    Object.assign(source.style, {
      // (In a stage that is a flex column the page may let the view grow: no window, then.)
      flex: 'none', width: `${box.width}px`, height: `${height}px`, overflow: 'hidden', paddingBottom: `${Math.max(0, top + height - box.bottom)}px`,
    });
  }

  /**
   * Makes a tall stage as tall as that window, over the same part of the page, which a margin keeps as
   * long as it was; and the content becomes the window. From the call of the stage's view transition
   * until its picture of the view is there, Chrome shows one of the whole stage, where the stage is. A
   * long view does not fit in it: it was seen stretched for some frames, almost three times as tall in a
   * list of a thousand cards, or not at all where the page was scrolled. False, and nothing has changed,
   * where the page would move.
   */
  #shorten(place) {
    const { box, top, height, full } = place;
    const { style } = this;
    const [atX, atY] = [scrollX, scrollY];
    const css = getComputedStyle(this);
    const px = (name) => parseFloat(css[name]) || 0;
    const above = top - box.top;
    const tall = Math.min(full - above, height);
    const lengths = () => [document.documentElement.scrollHeight, this.parentElement?.offsetHeight ?? 0];
    const were = lengths();
    const next = { height: `${tall}px`, top: `${px('top') + above}px`, marginBottom: `${px('marginBottom') + full - tall}px` };
    // The margin of a block's last child goes out of the block, which would end with the stage: a header
    // that sticks to the top of the page went away with it. That of a box in a line stays in.
    if (this.parentElement && /^(block|flow-root|list-item)$/.test(getComputedStyle(this.parentElement).display)) {
      const inner = { flex: 'inline-flex', grid: 'inline-grid' }[css.display] ?? 'inline-block';
      Object.assign(next, { display: inner, verticalAlign: 'top', boxSizing: 'border-box', width: `${box.width}px` });
    }
    this.#short = { above, full, inline: Object.fromEntries(Object.keys(next).map((name) => [name, style[name]])) };
    Object.assign(style, next);
    // Before anything is measured: the whole view would stick out under the stage, and the page be longer.
    this.#windowOf(place);
    const now = this.getBoundingClientRect();
    const same = [now.x - box.x, now.y - top, now.width - box.width, now.height - tall, ...lengths().map((length, i) => length - were[i])];
    if (same.every((by) => Math.abs(by) <= 1)) return true;
    this.#lengthen();
    Object.assign(this.#source.style, { flex: '', width: '', height: '', overflow: '', paddingBottom: '' });
    if (scrollX !== atX || scrollY !== atY) scrollTo({ left: atX, top: atY, behavior: 'instant' });
    return false;
  }

  /**
   * On Android Chrome places the picture of an element's own view transition too low by its address bar,
   * while that is shown: 56 px, until the canvas took its place. Where the picture is can be read, and
   * what is too much is taken off, in the frame that has it.
   */
  #levelSwap() {
    const { transform } = getComputedStyle(this, '::view-transition-group(loom-view)');
    if (!transform?.startsWith('matrix(')) return;
    const by = new DOMMatrixReadOnly(transform).f - (this.#source.getBoundingClientRect().top - this.getBoundingClientRect().top);
    if (by > 1) this.style.setProperty('--loom-swap-y', `${-by}px`);
  }

  /** As tall as the view again. Before the page is laid out without it: it would be too short for where it is scrolled. */
  #lengthen() {
    if (!this.#short) return;
    const { full, inline } = this.#short;
    this.#short = null;
    Object.assign(this.style, inline);
    if (this.#pageRestore) this.style.height = `${full}px`;
  }

  /** The box of a page stage on the screen: all of it, also while it is short. */
  #pageBox() {
    const box = this.getBoundingClientRect();
    return this.#short ? new DOMRect(box.x, box.y - this.#short.above, box.width, this.#short.full) : box;
  }

  /**
   * That window, scrolled to where the page is: also from its top, where the view goes with a focused
   * control that is out of sight. Chrome scrolls the window to it, and the view jumped.
   */
  #scrollTo({ box, top }) {
    if (top > box.top || this.#source.contains(document.activeElement)) {
      this.#source.scrollTo({ left: 0, top: Math.max(0, top - box.top), behavior: 'instant' });
    }
  }

  /** The move of #activatePage: the view into its canvas. */
  #enterPage(place, native) {
    const source = this.#source;
    const canvas = this.#canvas;
    this.#pageRestore.entered = true;
    this.#windowOf(place);
    source.setAttribute('drawable', '');
    canvas.style.opacity = canvas.style.pointerEvents = '';
    moveSource(canvas, source);
    this.#scrollTo(place);
    // The stages in the view draw nothing at rest, and the browser's own HTML-in-Canvas has
    // no picture of a canvas just moved in until it draws: a frame each. (The polyfill copies
    // what a canvas shows.)
    if (!native) return;
    this.#turning = true;
    this.#leaving = [];
    for (const stage of source.querySelectorAll('loom-stage')) {
      if (place.outside.includes(stage)) this.#leaveOut(stage);
      else void this.#drawOnce(stage);
    }
  }

  /**
   * A stage of the view that leaves, out of its window: not in the picture. Chrome reads back every
   * canvas in the view to make it, those that the window clips away too.
   */
  #leaveOut(stage) {
    const canvas = stage.#canvas;
    const host = stage.#host;
    if (!canvas || !host || host.paused) return;
    host.pause();
    // (Not visibility: its content would lose the focus.)
    canvas.style.opacity = '0';
    this.#leaving.push([stage, host, () => {
      canvas.style.opacity = '';
      stage._repaint();
    }]);
  }

  /**
   * A stage of the view that leaves, in Chrome's own HTML-in-Canvas: the frame it needs in its new
   * place, and none after it. Its content has moved too, and would be drawn again as it is: one
   * more copy of the whole view (see #resting).
   */
  async #drawOnce(stage) {
    stage.#endScan();
    const host = stage.#host;
    if (!await stage.#compositor?.shown() || !this.#leaving || host !== stage.#host || host.paused) return;
    host.pause();
    this.#leaving.push([stage, host]);
  }

  /**
   * Lets go of the screen. The end of a view transition repaints the view, and a repaint is a copy
   * of all of it: it comes with the update, once the picture of the old view is taken.
   */
  #endSwap() {
    if (!this.#swap) return;
    this.#swap.skipTransition();
    this.#swap = null;
    for (const back of this.#clips.splice(0)) back();
    this.style.removeProperty('--loom-swap-y');
    if (this.#shadow != null) this.style.boxShadow = this.#shadow;
    this.#shadow = null;
    // In the same frame as the picture goes.
    this.#lengthen();
    this.classList.remove('loom-page-swap');
    if (this.#canvas) this.#canvas.style.translate = '';
  }

  /**
   * The stages of the new view that are on screen start while it turns, in Chrome's own
   * HTML-in-Canvas: one after the other, under the picture that has them as HTML. Each is a few
   * changes of the view, and a change is a copy of all of it, for which Chrome reads back every
   * canvas in it (8 ms each on a Pixel 7 Pro): so the view is copied once, when they have all drawn.
   */
  async #startInside(signal) {
    const waiting = this.#stagesInSight().filter((stage) => stage._held && stage.#startEnhancement);
    if (!waiting.length) return;
    const show = this.#keepPicture(signal);
    for (const stage of waiting) {
      await afterLiveFrame();
      // Over before they have all started: the view is back in the page, and they start there.
      if (signal.aborted) return;
      await stage.ready;
      await stage.#compositor?.shown();
    }
    await afterLiveFrame();
    show();
  }

  /**
   * The canvas of a page stage keeps the picture of the view it has, whatever changes in the view,
   * until the function it returns is called, or somebody does something. Without the `paint` event
   * of its canvas the effects host makes no copy; one with no list of what changed asks for one.
   */
  #keepPicture(signal) {
    const canvas = this.#canvas;
    const kept = new AbortController();
    const over = AbortSignal.any([kept.signal, signal]);
    let changed = false;
    const show = async () => {
      if (over.aborted) return;
      kept.abort();
      if (!changed) return;
      // A change under way brings the event by itself, a frame or two from now.
      const seen = new AbortController();
      canvas.addEventListener('paint', () => seen.abort(), { signal: seen.signal });
      await afterLiveFrame();
      await afterLiveFrame();
      if (!seen.signal.aborted && !signal.aborted) canvas.dispatchEvent(new Event('paint'));
    };
    this.addEventListener('paint', (event) => {
      if (event.target !== canvas) return;
      event.stopImmediatePropagation();
      changed = true;
    }, { capture: true, signal: over });
    for (const type of ['pointerdown', 'keydown', 'input', 'wheel']) addEventListener(type, show, { capture: true, passive: true, signal: over });
    return show;
  }

  /**
   * From the call of a stage's own view transition until it ends, a new picture of a stage in it may miss
   * a part of what it shows (see clips.js): panels were empty in the view that leaves. They keep the one
   * they have until the update, and one whose content has changed meanwhile takes a new one then. `clips`:
   * the elements to be drawn with an opacity of their own until the transition ends.
   */
  #keepStages(clips) {
    this.#clips = clips.map((el) => {
      const { style } = el;
      const was = [style.getPropertyValue('opacity'), style.getPropertyPriority('opacity')];
      const bare = !el.hasAttribute('style');
      style.setProperty('opacity', '0.999', 'important');
      return () => {
        style.setProperty('opacity', ...was);
        if (bare && !style.length) el.removeAttribute('style');
      };
    });
    const inner = new Map([...this.#source.querySelectorAll('loom-stage')].filter((stage) => stage.#canvas).map((stage) => [stage.#canvas, stage]));
    const changed = new Set();
    const kept = new AbortController();
    this.addEventListener('paint', (event) => {
      if (!inner.has(event.target)) return;
      event.stopImmediatePropagation();
      changed.add(event.target);
    }, { capture: true, signal: kept.signal });
    this.#showStages = () => {
      this.#showStages = null;
      kept.abort();
      for (const canvas of changed) if (canvas.isConnected && inner.get(canvas).#canvas === canvas) canvas.dispatchEvent(new Event('paint'));
    };
  }

  /** The update has run: what it has left of the old view (`stay`) is live again. */
  #endLeaving() {
    for (const [stage, host, show] of this.#leaving?.splice(0) ?? []) {
      if (stage.#host !== host) continue;
      host.resume();
      show?.();
    }
    this.#leaving = null;
  }

  /**
   * The stages of a view that goes into the canvas of a page stage over the polyfill stand still
   * until it is given back: the picture of the view shows each as it is now, and a frame of their
   * own would only make the polyfill draw the whole view again. Their hosts are paused before the
   * view moves; a host somebody else has paused is left to them.
   */
  #holdStill(copies) {
    for (const stage of this.#source.querySelectorAll('loom-stage')) {
      if (stage.#frozen) continue;
      stage.#frozen = true;
      const host = stage.#host && !stage.#host.paused ? stage.#host : null;
      host?.pause();
      this.#frozenStages.push({ stage, host });
    }
    // Read for all of them, then written: a layout between two writes is a layout each.
    const laid = copies.filter(({ stage, image }) => image && stage.#canvas).map(({ stage, image }) => {
      const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = stage.#canvas;
      return [stage, image, [x, y, w, h]];
    });
    for (const [stage, image, box] of laid) stage.#cover(image, box);
  }

  /** The end of #holdStill, after the view is back in the page. */
  #letGo() {
    for (const { stage, host } of this.#frozenStages.splice(0)) {
      stage.#frozen = false;
      // Not a host its stage has let go of meanwhile.
      if (host && stage.#host === host) host.resume();
      void stage.#uncoverDrawn();
      if (stage.#compositor) {
        if (stage._needsFrames()) stage.#compositor.requestRender();
      } else if (stage.#animating && !stage.#domFrame) {
        stage.#domFrame = requestAnimationFrame(stage.#domTick);
      }
    }
  }

  /**
   * While the old view waits for its picture it is the visitor's: the page scrolls, and the
   * window of the view in the canvas follows it, until the change of view starts.
   */
  #followScroll(signal) {
    addEventListener('scroll', () => {
      if (!this.#pageRestore) return;
      // While the stage is held it takes its canvas along: off the screen Chrome draws nothing in it, and
      // the change of view waited for its picture, up to 0.8 s.
      if (this.#canvas.style.translate) this.#canvas.style.translate = this.#toScreen();
      this.#showScrolled();
      // One of those left out may come into the window.
      if (this.#leaving?.some(([, , show]) => show)) this.#endLeaving();
    }, { signal, passive: true });
  }

  /** From the corner of the stage to that of the screen, as a translate. */
  #toScreen() {
    const { left, top } = this.getBoundingClientRect();
    return `${-left - this.clientLeft}px ${-top - this.clientTop}px`;
  }

  /** The canvas of a page stage shows what the page shows where it is scrolled. */
  #showScrolled() {
    const source = this.#source;
    const windowTop = parseFloat(this.#canvas.style.top);
    const windowHeight = parseFloat(source.style.height);
    const box = this.#pageBox();
    const above = `${Math.max(0, box.top - windowTop)}px`;
    const below = `${Math.max(0, windowTop + windowHeight - box.bottom)}px`;
    if (source.style.paddingTop !== above) source.style.paddingTop = above;
    if (source.style.paddingBottom !== below) source.style.paddingBottom = below;
    source.scrollTop = Math.max(0, windowTop - box.top);
  }

  /**
   * The host kept from the last transition, if it can draw this one: its density is fixed when it
   * is made, its compositor is gone when it could not start again after a device loss, and the
   * page may have another device since.
   */
  #keepHost(device) {
    clearTimeout(this.#keepTimer);
    const kept = this.#kept;
    if (kept && (kept.device !== device || kept.density !== this.#turnDpr(false) || !kept.compositor)) this.#dropHost();
  }

  /** Lets go of the kept host and its canvas, and of the GPU memory they hold. */
  #dropHost() {
    clearTimeout(this.#keepTimer);
    const kept = this.#kept;
    this.#kept = null;
    kept?.host.destroy();
  }

  /** The compositor of #activatePage, started on the view moved into the canvas. */
  async #hostPage(runtime, generation, native, device = null) {
    const canvas = this.#canvas;
    const source = this.#source;
    if (generation !== this.#generation || !canvas || !this.#pageRestore) return false;
    if (this.#kept) {
      this.#host = this.#kept.host;
      this.#compositor = this.#kept.compositor;
      this.#boot = null;
      this.#host.resume();
      return true;
    }
    const density = this.#turnDpr(native);
    try {
      await Promise.resolve();
      const host = await runtime.api.createHost(canvas, source, { maxDpr: density, interposer: true, device: sharedDevice, alphaMode: 'premultiplied' });
      // Taken down meanwhile: the stage has already given its view back (#release).
      if (generation !== this.#generation) {
        host.destroy();
        return false;
      }
      this.#host = host;
      this.#boot = null;
      if (native) {
        // The device is lost half way: the view is in the canvas, and comes back to the page.
        canvas.addEventListener('effecterror', (event) => {
          if (this.#canvas === canvas) this.#fallback(this.#generation, event.detail?.error);
        });
      }
      await host.addPlugin(createCompositor(runtime, this), {});
      if (!native && generation === this.#generation && this.#host === host) {
        this.#kept = { host, canvas, compositor: this.#compositor, density, device };
        canvas.addEventListener('effecterror', (event) => {
          if (this.#kept?.canvas !== canvas) return;
          this.#dropHost();
          if (this.#canvas === canvas) this.#fallback(this.#generation, event.detail?.error);
        });
      }
    } catch (error) {
      // The view goes back to the page as plain HTML, and the change of view happens without
      // a transition.
      this.#fallback(generation, error);
      return false;
    }
    return generation === this.#generation;
  }

  /**
   * Shows a page stage's new view from its top where it will be once the page has its HTML
   * back, and scrolls the page under the canvas there already: to its top for a stage in the
   * first screen (an app's main view), else to the stage's top; as far as the new view lets
   * the page scroll. Nothing moves when the transition ends.
   */
  #placeNewView() {
    const source = this.#source;
    const height = this.#newHeight();
    const windowTop = parseFloat(this.#canvas.style.top);
    source.style.paddingTop = source.style.paddingBottom = '0px';
    source.scrollTop = 0;
    const stageDocTop = this.getBoundingClientRect().top + scrollY;
    const docHeight = document.documentElement.scrollHeight - this.offsetHeight + source.scrollHeight;
    const wanted = stageDocTop < innerHeight ? 0 : stageDocTop - windowTop;
    const target = Math.min(Math.max(0, wanted), Math.max(0, docHeight - innerHeight));
    this.#pageTo(height, target > document.documentElement.scrollHeight - innerHeight);
    // At once, also on a page whose CSS scrolls smoothly.
    window.scrollTo({ left: 0, top: target, behavior: 'instant' });
    // Below the top of the visible part: the window shows the page (transparent) above it.
    source.style.paddingTop = `${Math.max(0, stageDocTop - target - windowTop)}px`;
  }

  /** The height a page stage's content asks for, whatever the window it is shown in. */
  #newHeight() {
    const { style } = this.#source;
    const { height, paddingTop, paddingBottom } = style;
    Object.assign(style, { paddingTop: '0px', paddingBottom: '0px', height: 'auto' });
    const natural = this.#source.offsetHeight;
    Object.assign(style, { height, paddingTop, paddingBottom });
    return natural;
  }

  /** The page under a page stage's transition goes to the view's new height with it, or at once. */
  #pageTo(height, now = false) {
    const was = this.style.height;
    this.style.height = `${height}px`;
    // The stage's own CSS may ask for more (a min-height).
    const to = parseFloat(getComputedStyle(this).height);
    if (this.#glide && !now) {
      this.#glide.to = to;
      this.style.height = was;
    } else if (this.#glide) Object.assign(this.#glide, { now: to, to });
  }

  /**
   * After a change within a page stage's view: the page goes to the view's new height with the motion
   * and stays where it is scrolled (or at its new end, when it got too short for that), and
   * the canvas shows what the page will show there.
   */
  #placeSameView() {
    const source = this.#source;
    const height = this.#newHeight();
    const was = this.style.height;
    this.style.height = `${height}px`;
    const end = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    if (scrollY > end) window.scrollTo({ top: end, behavior: 'instant' });
    this.style.height = was;
    this.#pageTo(height);
    this.#showScrolled();
  }

  /** Gives a page stage's view back to the page, where it was last shown. */
  #deactivatePage() {
    const canvas = this.#canvas;
    const source = this.#source;
    const restore = this.#pageRestore;
    if (!canvas || !restore) return;
    this.#pageRestore = null;
    this.#endSwap();
    this.#endLeaving();
    this.#showStages?.();
    const turned = this.#turning;
    this.#turning = false;
    // Where the stage's top was shown (the top of the window, less how far it is scrolled,
    // plus the room left above a view that starts lower).
    const shownTop = parseFloat(canvas.style.top) - source.scrollTop + (parseFloat(source.style.paddingTop) || 0);
    // Chrome's own keeps the place a box was scrolled to, and the next transition would start from it.
    if (turned) source.scrollTop = 0;
    if (this.#kept) {
      // Kept for the next transition, with nothing of this one.
      this.#kept.host.pause();
      this.#compositor?.reset();
      this.#keepTimer = setTimeout(() => this.#dropHost(), KEEP_MS);
    } else {
      this.#host?.destroy();
    }
    this.#host = null;
    this.#compositor = null;
    this.#finishVisual();
    this.#endHeight();
    this.#arrivals = [];
    this.#canvas = null;
    source.removeAttribute('drawable');
    Object.assign(source.style, { flex: '', width: '', height: '', overflow: '', paddingTop: '', paddingBottom: '' });
    if (restore.entered) moveSource(this, source, canvas);
    canvas.remove();
    // Nothing needs the bitmap of a kept canvas: it goes, with its memory.
    if (this.#kept?.canvas === canvas) canvas.width = canvas.height = 1;
    this.style.height = restore.height;
    if (restore.entered) window.scrollBy({ top: this.getBoundingClientRect().top - shownTop, behavior: 'instant' });
    this.#letGo();
    for (const stage of source.querySelectorAll('loom-stage')) {
      // The motion it has held back starts now.
      if (turned && stage.#compositor) stage.wake();
      else stage._repaint?.();
    }
    this.dataset.renderer = 'dom';
    delete this.dataset.mode;
  }

  /**
   * The presses under way on the stage: from the pointer's down to its up, a tap's to its click
   * (`timer`: it is still to come). A page stage knows those elsewhere in the page too (not `own`):
   * Safari on iPadOS sends no click for a tap, on a nav say, when the view changes under it.
   */
  #trackPresses() {
    const end = (id) => {
      if (!this.#pressing.has(id)) return;
      clearTimeout(this.#pressing.get(id).timer);
      this.#pressing.delete(id);
      this.#pressEnded?.resolve();
      this.#pressEnded = null;
    };
    const down = (e) => {
      clearTimeout(this.#pressing.get(e.pointerId)?.timer);
      this.#pressing.set(e.pointerId, { at: performance.now(), own: this.contains(e.target), timer: 0 });
    };
    if (this.page) this.listenGlobal('pointerdown', down, { capture: true });
    else this.listen('pointerdown', down, { capture: true });
    this.listenGlobal('pointerup', (e) => {
      const press = this.#pressing.get(e.pointerId);
      if (press && e.pointerType !== 'mouse') press.timer = setTimeout(end, CLICK_MS, e.pointerId);
      else end(e.pointerId);
    }, { capture: true });
    this.listenGlobal('pointercancel', (e) => end(e.pointerId), { capture: true });
    this.listenGlobal('click', () => {
      for (const [id, { timer }] of [...this.#pressing]) if (timer) end(id);
    }, { capture: true });
  }

  /**
   * Waits for the presses under way to end, and their clicks to land: for `ms` at most, and for
   * PRESS_MS from its start for one outside the stage.
   */
  async #released(ms = Infinity) {
    const until = performance.now() + ms;
    for (;;) {
      const now = performance.now();
      const limits = [...this.#pressing.values()].map(({ at, own }) => (own ? until : Math.min(until, at + PRESS_MS))).filter((limit) => limit > now);
      if (!limits.length) return;
      const ended = (this.#pressEnded ??= Promise.withResolvers()).promise;
      const limit = Math.min(...limits);
      let timer = 0;
      await (limit < Infinity ? Promise.race([ended, new Promise((resolve) => (timer = setTimeout(resolve, limit - now)))]) : ended);
      clearTimeout(timer);
      // The click of a mouse comes right after the pointerup, in the same task.
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  async #enhance(generation) {
    try {
      if (!navigator.gpu || matchMedia('(forced-colors: active)').matches || this.hasAttribute('static')) return 'dom';
      const runtime = await loadRuntime();
      await document.fonts?.ready;
      if (generation !== this.#generation || !this.isConnected) return 'dom';
      // The slow part first, while the content is still the page's: once it moves into the
      // canvas it is neither shown nor hit until the first frame.
      await warmCompositor(await sharedDevice(), navigator.gpu.getPreferredCanvasFormat());
      // A press under way ends first (and its click lands): moved between its down and its
      // up, its element would get no click.
      await this.#released();
      if (generation !== this.#generation || !this.isConnected) return 'dom';

      if (!this.#colors) this.#readColors(true);
      const source = this.#source;
      const canvas = document.createElement('canvas');
      canvas.className = 'loom-canvas';
      this.#capFrames(canvas);
      // Over the polyfill the content stays on screen as the HTML it is (livefirst) until the
      // canvas has its picture: the two change places in one frame. Without it, the frames
      // before the first picture (the polyfill makes it again when data-renderer changes)
      // showed the canvas cleared to the panel colour: a flat box with no cut corners, for
      // a few hundred milliseconds in Safari. An overlay waits for its picture to open, unless
      // it has waited too long and shows as HTML (behaviors/overlays.js).
      if (!String(runtime.mode).startsWith('native') && (!this.overlay || this._shownPlain)) canvas.setAttribute('livefirst', '');
      // From here to the first frame the content is in the canvas, neither shown nor hit
      // (over the polyfill, the HTML of livefirst is): a click on the canvas goes to the
      // element under it.
      canvas.addEventListener('click', this.#forwardClick, true);
      // From the start: a device lost while the stage starts leaves it as HTML too.
      canvas.addEventListener('effecterror', (event) => this.#fallback(generation, event.detail?.error));
      // The canvas gets its width in pixels too: a percentage of a stage sized by its content
      // (a flex item, an inline block) would resolve from the canvas's own aspect ratio.
      this.#hugs = null;
      this.#unasked = this.#hidden();
      const natural = parseFloat(getComputedStyle(this).width);
      this.#density = 0;
      this.#onPixels();
      this.#setWidth(this.#contentWidth(), canvas);
      canvas.style.height = `${this.#contentHeight()}px`;
      source.setAttribute('drawable', '');
      this.#inPlace(canvas, () => {
        this.insertBefore(canvas, source);
        // On a connected canvas this mounts the polyfill's empty live layer
        // synchronously, so the focused subtree moves directly to its final parent.
        canvas.setAttribute('content', 'drawable');
        moveSource(canvas, source);
      });
      this.#canvas = canvas;
      // As wide as its content, 119.3 px: in 119 px its text would go on to a second line.
      if (!this.overlay && natural - this.clientWidth > 0.01 && (this.#hugs = this.#asContent())) {
        this.#setWidth(isNative() ? natural : Math.ceil(natural));
        this.#fitCanvas();
      } else if (this.hasAttribute('fill')) {
        // Its content is as tall as the stage from the first frame, not stretched to it in that one.
        this.#fitCanvas();
      }
      this.dataset.renderer = 'loading';
      follow(this, this.#run.signal);

      // The polyfill finds new drawable canvases from a MutationObserver.
      await Promise.resolve();
      // An overlay stage (in a dialog, a popover) is transparent around its panel; a bare
      // stage has no panel, and the page shows through it.
      const host = await runtime.api.createHost(canvas, source, { maxDpr: isNative() ? DENSITY.native : DENSITY.polyfill, interposer: true, device: sharedDevice, alphaMode: this.#alphaMode() });
      if (generation !== this.#generation) {
        host.destroy();
        return 'dom';
      }
      this.#host = host;
      // Until now the content was plain HTML on the page: the line of light passes over it, as
      // after a page transition, and never hides it. It runs when the stage is in view: a lazy
      // stage starts near the viewport, often before it is seen.
      this.#boot = this.#sweeps() ? { start: NaN, over: true, wait: true, parked: false } : null;
      this.#seen?.disconnect();
      this.#seen = null;
      await host.addPlugin(createCompositor(runtime, this), {});
      if (generation !== this.#generation) return 'dom';
      // The content may have got another height meanwhile (a style, a font): the observer below
      // tells only after the first frame, which showed it stretched.
      this.#followHeight();

      const run = this.#run.signal;
      const resize = new ResizeObserver(() => {
        this.#followHeight();
        this.wake();
      });
      resize.observe(this);
      resize.observe(source);
      run.addEventListener('abort', () => resize.disconnect());

      // (An overlay that nobody has seen as HTML has no look to keep: it goes straight to its own.)
      if (!String(runtime.mode).startsWith('native') && (!this.overlay || this._shownPlain)) {
        // Over the polyfill the HTML stays on screen (livefirst) until the first picture, and its
        // controls keep the CSS look of their states until data-renderer says webgpu. Written
        // now, the picture under way was thrown away and the HTML lost its lights (a selected
        // option, a switch, a slider's fill) until the next one, which the GPU lit again. So the
        // first picture is made in the CSS look and shown alone, as the HTML was; the switch
        // comes once it is on screen, and the GPU lights the controls (with the line of light)
        // in the picture made after it. The old one stays on screen meanwhile. Far out of view
        // (over half a screen) the polyfill draws nothing, and nobody sees the switch: no wait.
        const wait = async (ms, until) => {
          const end = performance.now() + ms;
          while (generation === this.#generation && !host.stats().paused && performance.now() < end && !(await until())) { /* again */ }
        };
        this.#plain = { after: Infinity };
        if (this.#boot) this.#boot.due = !this.#inView() || !this.#late();
        this.wake();
        await wait(FIRST_PICTURE_MS, async () => {
          if (!this.#compositor?.drawn) await (this.#compositor?.shown(100) ?? new Promise((resolve) => setTimeout(resolve, 100)));
          return this.#compositor?.drawn;
        });
        if (generation !== this.#generation) return 'dom';
        const version = this.#compositor?.sourceVersion ?? -1;
        this.#plain.after = version;
        this.dataset.renderer = 'webgpu';
        this.dataset.mode = runtime.mode;
        // A stage whose look does not change gets no new picture, and the GPU may light its old one:
        // it waits no longer than this. A picture that is slow to come must not be lit twice.
        if (this.#compositor?.drawn) await wait(SWITCH_PICTURE_MS, () => this.#compositor?.waitForSource(version, 100));
        if (generation !== this.#generation) return 'dom';
        this.#plain = null;
      } else {
        this.dataset.renderer = 'webgpu';
        this.dataset.mode = runtime.mode;
      }
      this.play('scan');
      this.wake();
      return 'webgpu';
    } catch (error) {
      this.#fallback(generation, error);
      return 'dom';
    }
  }

  /**
   * Moves the content into or out of the canvas with nothing moving on the page. Between the
   * two steps the stage holds both: one under the other they made the page longer and pushed
   * the content down, and at a layout in between (a focus, the polyfill) WebKit's scroll
   * anchoring moved the view after it and left it there.
   */
  #inPlace(canvas, move) {
    const { height } = this.style;
    if (this.isConnected) this.style.height = getComputedStyle(this).height;
    canvas.style.position = 'absolute';
    try {
      move();
    } finally {
      canvas.style.position = '';
      this.style.height = height;
    }
  }

  #fallback(generation, error) {
    if (generation !== this.#generation) return;
    // What was still starting stops.
    ++this.#generation;
    this.#plain = null;
    this.#release();
    this.dataset.renderer = 'dom';
    delete this.dataset.mode;
    // Its values for the HTML look; and what was under way (a hold, a dialog that closes) goes on.
    this.#sync();
    if (error) {
      this.dispatchEvent(new CustomEvent('loom-fallback', { bubbles: true, detail: { error } }));
    }
  }

  #release() {
    if (this.#pageRestore) {
      this.#deactivatePage();
      this.#dropHost();
      return;
    }
    this.#run?.abort();
    this.#dropHost();
    this.#host?.destroy();
    this.#host = null;
    this.#compositor = null;
    this.#finishVisual();
    this.#endHeight();
    this.#arrivals = [];
    this.#boot = null;
    const canvas = this.#canvas;
    this.#canvas = null;
    if (canvas && this.#source) {
      this.#source.removeAttribute('drawable');
      this.#source.style.width = '';
      this.#source.style.height = '';
      this.#source.style.minHeight = '';
      this.#inPlace(canvas, () => {
        moveSource(this, this.#source, canvas.parentNode === this ? canvas : null);
        canvas.remove();
      });
    }
    if (this.isConnected) this.dataset.renderer = 'dom';
    delete this.dataset.mode;
  }
}
