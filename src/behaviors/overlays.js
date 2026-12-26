import { Spring } from '../core/spring.js';

const FROM = { center: 0, left: 1, right: 2, top: 3, bottom: 4, zoom: 5 };
// Which edges of the box come in as it shuts, by FROM: top, right, bottom, left. A line across the middle: two, half way each.
const SHUTS = [[0.5, 0, 0.5, 0], [0, 1, 0, 0], [0, 0, 0, 1], [0, 0, 1, 0], [1, 0, 0, 0]];
// The line of light at the edge of the opening shows this far outside it (px).
const EDGE_LIGHT = 6;
// How long an overlay waits, unseen, for its stage to start before it shows as HTML.
const ARRIVE_MS = 600;

/** Each overlay's behaviour, by its dialog or popover. */
const overlays = new WeakMap();
/** Popovers that a script anchors to an element (a select's list): host → { el, matchWidth }. */
const anchors = new WeakMap();

/**
 * @internal Shows a popover anchored to an element: below it, or above when there is no room;
 * `matchWidth` makes it at least as wide. Shown again while it closes, it opens back from where
 * it is.
 */
export function showOverlay(host, anchor, { matchWidth = false } = {}) {
  anchors.set(host, { el: anchor, matchWidth });
  const overlay = overlays.get(host);
  if (host.matches(':popover-open')) {
    overlay?.reopen();
    overlay?.anchor();
    return;
  }
  host.showPopover();
  // Placed before the first paint: the toggle event comes a task later.
  overlay?.anchor();
}

/** Keep a reopening list scrollable at its previous height until the aperture settles. */
export function holdListHeight(host, list, height) {
  const overlay = overlays.get(host);
  if (!overlay || !overlay.stage.gpu || overlay.stage.reduced) return;
  if (height > 0 && list.offsetHeight > height) {
    list.style.maxHeight = `${height}px`;
    overlay.heldList = list;
  }
}

/**
 * @internal Closes a dialog or a popover with motion: it shuts, then closes (at once without
 * the GPU, or with reduced motion).
 */
export function hideOverlay(host, value = '') {
  const overlay = overlays.get(host);
  if (overlay) overlay.close(value);
  else if (host.localName === 'dialog') host.close(value);
  else if (host.matches(':popover-open')) host.hidePopover();
}

/**
 * A stage with the `overlay` attribute inside a <dialog> or a [popover]: it opens from
 * a line of light (overlay="left|right|top|bottom" for a drawer that opens from that
 * edge) and, for a dialog, closes the same way before the dialog does. A dialog is
 * closed with motion by Escape, a <form method="dialog"> or a button with
 * command="close" / "request-close"; dialog.close() from a script closes at once.
 * A popover closes the same way when a menu item is chosen, on Escape in a menu, or by a
 * button with command="hide-popover"; one dismissed by a click outside closes at once. A
 * popover opened by a button (popovertarget) is anchored to it: below it, or above when
 * there is no room, and it opens from that side.
 */
export class Overlays {
  constructor(stage) {
    this.stage = stage;
    this.host = stage.overlay ? stage.closest('dialog, [popover]') : null;
    this.open = new Spring(1, { stiffness: 170, damping: 22, epsilon: 0.002 });
    this.after = null;
    this.hiding = 0;
    this.shown = !this.host || this.isOpen();
    this.turn = null; // this opening: one that waited past its closing must not open the next
    this.waiting = false; // for the stage to start
    this.clipped = false; // see yield
    if (!this.host) return;
    const host = this.host;
    overlays.set(host, this);
    if (!this.shown) this.open.snap(0);
    this.invoker = null;
    this.side = null;
    if (host.hasAttribute('popover')) {
      // The button that opens it: its anchor (ToggleEvent.source where there is one).
      stage.listenGlobal('click', (e) => {
        const button = e.target.closest?.('[popovertarget]');
        if (button && button.getAttribute('popovertarget') === host.id) this.invoker = button;
      }, { capture: true });
      stage.listenOn(host, 'beforetoggle', (e) => {
        if (e.newState !== 'open') return;
        if (e.source) this.invoker = e.source;
        // Its toggle event can come after a frame: unseen from now.
        this.unseen(true);
      });
      const follow = () => {
        if (this.shown) this.anchor();
      };
      stage.listenGlobal('scroll', follow, { capture: true, passive: true });
      stage.listenGlobal('resize', follow);
      stage.listenOn(host, 'command', (e) => {
        if (e.command !== 'hide-popover' && !(e.command === 'toggle-popover' && this.isOpen())) return;
        e.preventDefault();
        this.close('');
      });
    }
    // Not to be pressed before it is seen (the keyboard has its focus, and goes on).
    stage.listen('click', (e) => {
      if (!this.waiting || !e.detail) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true });
    stage.listenOn(host, 'toggle', (e) => (e.newState === 'open' ? this.opened() : this.closed()));
    if (host.localName !== 'dialog') return;
    // A dialog shown with showModal() or show(): the open attribute appears.
    stage.observe(host, { attributes: true, attributeFilter: ['open'] }, () => this.isOpen() ? this.opened() : this.closed());
    stage.listenOn(host, 'cancel', (e) => {
      e.preventDefault();
      this.close('');
    });
    stage.listenOn(host, 'submit', (e) => {
      if (e.target.method !== 'dialog' || e.defaultPrevented) return;
      e.preventDefault();
      this.close(e.submitter?.value ?? '');
    });
    stage.listenOn(host, 'command', (e) => {
      if (e.command !== 'close' && e.command !== 'request-close') return;
      e.preventDefault();
      this.close(e.source?.value ?? '');
    });
  }
  isOpen() {
    return this.host.localName === 'dialog' ? this.host.open : this.host.matches(':popover-open');
  }
  /** Places an anchored popover next to its button: below, or above if it does not fit. */
  anchor() {
    const host = this.host;
    const set = anchors.get(host);
    const target = set?.el ?? this.invoker;
    if (!target?.isConnected || !host.hasAttribute('popover') || host.hasAttribute('data-unanchored')) return;
    const a = target.getBoundingClientRect();
    if (set?.matchWidth) host.style.minWidth = `${a.width}px`;
    const box = host.getBoundingClientRect();
    const gap = 6;
    const below = a.bottom + gap + box.height <= innerHeight - 8 || a.top - gap - box.height < 8;
    const top = below ? a.bottom + gap : a.top - gap - box.height;
    const left = Math.min(Math.max(a.left, 8), Math.max(8, innerWidth - box.width - 8));
    Object.assign(host.style, { position: 'fixed', inset: 'auto', margin: '0', top: `${top}px`, left: `${left}px` });
    this.side = below ? 3 : 4; // opens from the edge next to the button
  }
  /** Its stage has not started. (A list is another matter: it takes a press as it appears.) */
  get unready() {
    return !this.stage.gpu && !this.host.hasAttribute('data-loom-float');
  }
  /**
   * From the moment it opens to its first frame an overlay must not be seen: the canvas still has
   * the frame of the last time, whole, or the content is still HTML. Not for one that stays HTML.
   */
  unseen(on) {
    if (!on) this.opening = false;
    const list = this.host.hasAttribute('data-loom-float');
    this.stage.style.opacity = on && (this.stage.gpu || !list) ? '0' : '';
  }
  opened() {
    if (this.shown) {
      // Hidden and shown again in one task, it never closed: `beforetoggle` had hidden it.
      // (One that is still on its way shows by itself, once it has its picture.)
      if (!this.opening) this.unseen(false);
      return;
    }
    const { unready } = this;
    const turn = (this.turn = {});
    this.unseen(true);
    this.opening = true;
    this.anchor();
    this.shown = true;
    this.after = null;
    this.open.snap(0);
    // A dialog that was closed had no size: the canvas takes its size now, and the opening
    // starts on a picture of the content at that size (until then the overlay shows nothing).
    this.stage._refit?.();
    if (unready) {
      void this.arrive(turn);
      return;
    }
    if (this.stage.reduced) {
      this.open.snap(1);
      this.stage.wake();
      const show = () => turn === this.turn && this.unseen(false);
      if (this.stage.gpu && this.stage._settled) this.stage._settled().then(show);
      else show();
      return;
    }
    this.stage.wake();
    if (this.stage.gpu && this.stage._settled) this.stage._settled().then(() => turn === this.turn && this.start());
    else this.start();
  }
  start() {
    if (!this.shown) return;
    this.unseen(false);
    if (this.after) return;
    this.open.set(1);
    this.stage.play('open');
    this.stage.wake();
  }
  /**
   * Opened before its stage has started (loading="lazy": the first time). It starts now, and the
   * overlay shows nothing until then, as at every other opening: its content would be there at
   * once as HTML, go as it enters the canvas, and only then open. When the GPU is slow to come
   * the HTML shows after all, and stays: it does not open a second time.
   */
  async arrive(turn) {
    const { stage } = this;
    this.waiting = true;
    const ready = stage.ready;
    let timer = 0;
    let renderer = await Promise.race([ready, new Promise((resolve) => (timer = setTimeout(resolve, ARRIVE_MS, 'late')))]);
    clearTimeout(timer);
    // Its content is in the canvas already: the picture is next.
    if (renderer === 'late' && stage.dataset.renderer === 'loading') renderer = await ready;
    if (renderer === 'webgpu') await stage._drawn();
    if (this.turn !== turn) return;
    this.waiting = false;
    this.unseen(false);
    if (renderer === 'late') {
      stage._shownPlain = true;
      this.open.snap(1);
      stage.play('open');
    } else if (stage.reduced) {
      this.open.snap(1);
      stage.wake();
    } else this.start();
  }
  releaseList() {
    if (!this.heldList) return;
    this.heldList.style.maxHeight = '';
    this.heldList = null;
  }
  closed() {
    this.releaseList();
    this.turn = null;
    this.waiting = false;
    this.unseen(false);
    this.stage._shownPlain = false;
    this.shown = false;
    this.after = null;
    clearTimeout(this.hiding);
    this.hiding = 0;
    this.open.snap(0);
    this.yield();
  }
  /** Closes the dialog or the popover after the overlay has shut. */
  close(value) {
    if (this.after || this.hiding) return;
    const host = this.host;
    const hide = () => {
      if (host.localName === 'dialog') host.close(value);
      else if (host.matches(':popover-open')) host.hidePopover();
    };
    if (this.stage.reduced || !this.stage.gpu || !this.shown) {
      hide();
      return;
    }
    this.after = hide;
    this.open.set(0);
    this.stage.play('close');
    this.stage.wake();
  }
  /** Shown again while it shuts: it opens back from where it is. */
  reopen() {
    if (!this.after && !this.hiding) return;
    this.after = null;
    clearTimeout(this.hiding);
    this.hiding = 0;
    this.yield();
    this.open.set(1);
    this.stage.play('open');
    this.stage.wake();
  }
  /**
   * A list's popover on its way open: the visitor asked for its options, and a press on one
   * reaches it. (A dialog shows first: a second press on the button that opened it must not.)
   */
  get arriving() {
    return Boolean(this.host && this.shown && !this.after && this.open.x <= 0.999 && this.host.hasAttribute('data-loom-float'));
  }
  /** The edge it opens from (see FROM). */
  get from() {
    return FROM[this.stage.getAttribute('overlay')] ?? this.side ?? 0;
  }
  /**
   * While it shuts, the page takes the presses where it no longer shows: its box is still all there,
   * over what the visitor sees, until it hides. (Under a modal dialog the page takes none.)
   */
  yield() {
    const { host } = this;
    const edges = this.after && !host.matches(':modal') && SHUTS[this.from];
    if (edges) {
      const { offsetWidth: w, offsetHeight: h } = host;
      const gone = 1 - Math.min(1, Math.max(0, this.open.x));
      // An edge that stays clips nothing around the box (a shadow).
      host.style.clipPath = `inset(${edges.map((part, i) => (part ? `${(gone * part * (i % 2 ? w : h) - EDGE_LIGHT).toFixed(1)}px` : '-99px')).join(' ')})`;
    } else if (this.clipped) host.style.clipPath = '';
    this.clipped = Boolean(edges);
  }
  step(now, dt) {
    const moving = this.open.step(dt);
    if (this.after) this.yield();
    if (this.heldList && !moving && this.open.x === 1) {
      this.releaseList();
      this.anchor();
    }
    if (this.after && this.open.x < 0.02) {
      const done = this.after;
      this.after = null;
      // Outside the frame callback: closing changes the page.
      this.hiding = setTimeout(() => {
        this.hiding = 0;
        done();
      });
    }
    return moving || Boolean(this.after);
  }
  emit(scene) {
    if (!this.host || !this.shown || this.open.x > 0.999) return;
    this.stage.draw('aperture', scene, {
      el: this.host,
      rect: this.stage.rectOf(this.stage.source),
      open: Math.max(0, Math.min(1, this.open.x)),
      from: this.from,
      closing: Boolean(this.after),
    });
  }
}
