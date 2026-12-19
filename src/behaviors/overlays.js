import { Spring } from '../core/spring.js';

const FROM = { center: 0, left: 1, right: 2, top: 3, bottom: 4, zoom: 5 };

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
        if (e.newState === 'open' && e.source) this.invoker = e.source;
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
  opened() {
    if (this.shown) return;
    this.anchor();
    this.shown = true;
    this.after = null;
    this.open.snap(0);
    // A dialog that was closed had no size: the canvas takes its size now, and the opening
    // starts on a picture of the content at that size (until then the overlay shows nothing).
    this.stage._refit?.();
    if (this.stage.reduced) {
      this.open.snap(1);
      this.stage.wake();
      return;
    }
    this.stage.wake();
    const start = () => {
      if (!this.shown || this.after) return;
      this.open.set(1);
      this.stage.play('open');
      this.stage.wake();
    };
    if (this.stage.gpu && this.stage._settled) this.stage._settled().then(start);
    else start();
  }
  releaseList() {
    if (!this.heldList) return;
    this.heldList.style.maxHeight = '';
    this.heldList = null;
  }
  closed() {
    this.releaseList();
    this.shown = false;
    this.after = null;
    clearTimeout(this.hiding);
    this.hiding = 0;
    this.open.snap(0);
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
  step(now, dt) {
    const moving = this.open.step(dt);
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
      from: FROM[this.stage.getAttribute('overlay')] ?? this.side ?? 0,
      closing: Boolean(this.after),
    });
  }
}
