import { Spring, clamp01 } from '../core/spring.js';
import { center, parseMs, pressable, TEXTUAL } from './util.js';

/** A finger may be about to scroll: its press shows after this (ms), or as it lifts if sooner. */
const TOUCH_WAIT = 60;
/** What a finger may move meanwhile and still be pressing, px. */
const TOUCH_SLOP = 6;
/** A finger's press shows at least this long (ms), so that a quick tap dents too. */
const TOUCH_SHOWN = 80;
/**
 * How long after the pointer has left its click may land (ms). Safari on an iPad sends a tap's
 * 100 to 160 ms later; a mouse's comes in the same task.
 */
const CLICK_MS = 300;
const MOUSE_CLICK_MS = 50;

/**
 * Runs `click`, the end of a finger's hold, without the keyboard coming up. A submit with a field
 * the browser finds invalid moves the focus into it: under a finger still down, an iPad opened the
 * keyboard, took the focus back as the finger lifted, and closed it again. The field still gets
 * the focus and the browser's message; its keyboard comes when it is tapped.
 */
function withoutKeyboard(click) {
  const quiet = (e) => {
    const field = e.target;
    if (!field.matches?.(TEXTUAL)) return;
    const mode = field.getAttribute('inputmode');
    const end = new AbortController();
    const restore = () => {
      end.abort();
      if (mode === null) field.removeAttribute('inputmode');
      else field.setAttribute('inputmode', mode);
    };
    field.setAttribute('inputmode', 'none');
    for (const type of ['focusout', 'pointerdown']) field.addEventListener(type, restore, { signal: end.signal });
    // Only the first of the invalid fields takes the focus.
    setTimeout(() => { if (!end.signal.aborted && !field.matches(':focus')) restore(); }, 100);
  };
  addEventListener('invalid', quiet, { capture: true });
  try {
    click();
  } finally {
    removeEventListener('invalid', quiet, { capture: true });
  }
}

/**
 * Presses on buttons, links and labels: they dent while held, and ring when they click. Only the
 * click tells a press from the start of a scroll, a drag or a change of mind: a pointer can also
 * lift elsewhere. Without one the press comes back up in silence. The keyboard and the buttons
 * with `hold` ring as they are let go.
 */
export class Presses {
  constructor(stage) {
    this.stage = stage;
    this.list = [];
    // pointerId -> { el, point, x, y, touch, timer, moved, shown, sounded }: the pointers whose
    // click has not landed yet
    this.pointers = new Map();
    this.hold = null;
    this.drain = null;
    this.bursts = [];
    this.nudges = [];
    const root = stage.source;
    // Times are read when an event arrives, on the clock of the frames: an event's own
    // timeStamp is not always on it (Safari on macOS gives automated input another origin).
    stage.listen('pointerdown', (e) => {
      if (e.button !== 0) return;
      const el = pressable(e.target, root);
      if (!el) return;
      const point = stage.pointOn(e, el);
      const now = performance.now();
      const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
      this.cancel(now, e.pointerId);
      // A hold counts from the first touch, and does not wait for a click.
      if (el.matches('button[hold]')) {
        this.start(el, point, now, e.pointerId);
        if (this.hold?.owner === e.pointerId) this.hold.touch = touch;
        return;
      }
      const p = { el, point, x: e.clientX, y: e.clientY, touch, timer: 0, moved: false, shown: false, sounded: false };
      this.pointers.set(e.pointerId, p);
      if (touch) p.timer = setTimeout(() => this.show(e.pointerId), TOUCH_WAIT);
      else this.show(e.pointerId);
    });
    stage.listenGlobal('pointermove', (e) => this.move(e));
    // A press can end anywhere, also outside the stage.
    stage.listenGlobal('pointerup', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) {
        this.release(performance.now(), e.pointerId);
        return;
      }
      this.move(e);
      clearTimeout(p.timer);
      if (!p.moved) this.show(e.pointerId);
      p.timer = setTimeout(() => this.cancel(performance.now(), e.pointerId), p.touch ? CLICK_MS : MOUSE_CLICK_MS);
    });
    // Before the page's own handlers, which may stop the click or remove the button. The
    // renderer can send it while the pointerup is handled, so also before the one above.
    stage.listenGlobal('click', (e) => {
      const path = e.composedPath();
      for (const [id, p] of this.pointers) {
        if (!path.includes(p.el)) continue;
        this.show(id);
        this.drop(id);
        this.release(performance.now(), id);
        return;
      }
    }, { capture: true });
    stage.listenGlobal('pointercancel', (e) => this.cancel(performance.now(), e.pointerId));
    stage.listen('keydown', (e) => {
      if (e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return;
      const el = e.target.closest?.('button, summary');
      if (!el || !root.contains(el) || el.disabled) return;
      this.start(el, center(stage.rectOf(el)), performance.now(), e.key);
    });
    stage.listenGlobal('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') this.release(performance.now(), e.key);
    });
    stage.listenGlobal('blur', () => this.cancel(performance.now()));
  }
  /** The press of a pointer shows, unless it does already. */
  show(id) {
    const p = this.pointers.get(id);
    if (!p || p.shown || !this.stage.source.contains(p.el)) return;
    const now = performance.now();
    this.start(p.el, p.point, now, id, p.sounded);
    p.shown = p.sounded = true;
    if (p.touch) this.list.at(-1).until = now + TOUCH_SHOWN;
  }
  /**
   * A finger that moves is scrolling or leaving, most likely: a press that does not show yet
   * waits for its click, one that shows comes back up as the finger leaves the button.
   */
  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p?.touch || Math.hypot(e.clientX - p.x, e.clientY - p.y) <= TOUCH_SLOP) return;
    p.moved = true;
    if (!p.shown) clearTimeout(p.timer);
    else if (!this.stage.shows(p.el, this.stage.pointOn(e, p.el))) {
      p.shown = false;
      this.takeBack(performance.now(), e.pointerId);
    }
  }
  drop(id) {
    clearTimeout(this.pointers.get(id)?.timer);
    this.pointers.delete(id);
  }
  dispose() {
    for (const id of [...this.pointers.keys()]) this.drop(id);
  }
  start(el, point, now, owner, quiet = false) {
    const press = {
      el,
      owner,
      point,
      depth: new Spring(0, { stiffness: 900, damping: 21, epsilon: 0.002 }),
      releasedAt: NaN,
      until: 0, // released before this, it waits
      lifted: false,
      cancelled: false,
      strength: el.matches('label') ? 0.55 : 1,
    };
    press.depth.set(1);
    if (this.stage.reduced) press.depth.snap();
    this.list.push(press);
    if (!quiet) this.stage.play('press');
    if (el.matches('button[hold]') && !this.hold) this.startHold(el, now, owner);
    this.stage.wake();
  }
  /** The presses of `owner` (all of them without one) that are still down. */
  down(owner) {
    return this.list.filter((p) => !p.lifted && Number.isNaN(p.releasedAt) && (owner === undefined || p.owner === owner));
  }
  release(now, owner) {
    const presses = this.down(owner);
    for (const press of presses) {
      press.lifted = true;
      if (now >= press.until) this.lift(press, now);
    }
    this.endHold(owner);
    if (presses.length) this.stage.wake();
  }
  /** The press comes back up with its ring. */
  lift(press, now) {
    press.releasedAt = now;
    press.depth.set(0);
    if (this.stage.reduced) press.depth.snap();
    this.stage.play('release');
  }
  /** It was not a click: nothing more comes of the pointer's press (of all of them without `owner`). */
  cancel(now, owner) {
    for (const id of owner === undefined ? [...this.pointers.keys()] : [owner]) this.drop(id);
    this.takeBack(now, owner);
  }
  /** A press comes back up without a ring, a crest or a sound. */
  takeBack(now, owner) {
    const presses = this.down(owner);
    for (const press of presses) {
      press.cancelled = true;
      press.releasedAt = now;
      // No bounce either.
      press.depth.damping = 2 * Math.sqrt(press.depth.stiffness);
      press.depth.set(0);
      if (this.stage.reduced) press.depth.snap();
    }
    this.endHold(owner);
    if (presses.length) this.stage.wake();
  }
  endHold(owner) {
    if (this.hold && (owner === undefined || this.hold.owner === owner)) this.cancelHold();
  }
  holding(el) {
    return this.hold?.el === el && !this.hold.done;
  }
  startHold(el, now, owner) {
    this.hold = { el, owner, start: now, ms: parseMs(el.getAttribute('hold'), 900), progress: 0, done: false };
    this.drain = null;
    this.stage.play('chargeStart', this.hold.ms);
  }
  cancelHold() {
    const { el, progress } = this.hold;
    this.drain = { el, spring: new Spring(progress, { stiffness: 160, damping: 26, epsilon: 0.003 }).set(0) };
    this.hold = null;
    this.stage.play('chargeStop');
  }
  completeHold(now) {
    const { el, touch } = this.hold;
    this.hold.done = true;
    this.hold = null;
    this.bursts.push({ el, at: now });
    this.stage.play('chargeStop');
    this.stage.play('burst');
    this.stage.buzz(35);
    // Outside the frame callback: the click may submit a form and start a transition.
    setTimeout(() => {
      if (!this.stage.isConnected || !this.stage.source.contains(el)) return;
      if (touch) withoutKeyboard(() => this.stage.activate(el));
      else this.stage.activate(el);
    });
  }
  /** A blocked click on a hold button that is not being held: show that it needs a hold. */
  nudge(el, now) {
    this.nudges.push({ el, at: now });
    this.stage.play('error');
    this.stage.wake();
  }
  step(now, dt) {
    let active = false;
    for (const press of this.list) {
      press.depth.step(dt);
      // Its click may have removed the button: what is left is the sound.
      if (press.lifted && Number.isNaN(press.releasedAt) && (now >= press.until || !this.stage.source.contains(press.el))) this.lift(press, now);
      const k = Number.isNaN(press.releasedAt) ? 0 : (now - press.releasedAt) / this.stage.skin.durations.press;
      press.k = clamp01(k);
      press.done = !Number.isNaN(press.releasedAt) && (press.cancelled || k >= 1) && press.depth.settled;
    }
    this.list = this.list.filter((p) => !p.done && this.stage.source.contains(p.el));
    active = this.list.some((p) => !p.depth.settled || p.lifted || !Number.isNaN(p.releasedAt));
    if (this.hold && !this.stage.source.contains(this.hold.el)) this.cancelHold();
    if (this.hold) {
      this.hold.progress = clamp01((now - this.hold.start) / this.hold.ms);
      if (!this.stage.gpu) this.hold.el.style.setProperty('--loom-charge', this.hold.progress.toFixed(3));
      if (this.hold.progress >= 1) this.completeHold(now);
      active = true;
    }
    if (this.drain) {
      const moving = this.drain.spring.step(dt);
      if (!this.stage.gpu) this.drain.el.style.setProperty('--loom-charge', Math.max(this.drain.spring.x, 0).toFixed(3));
      if (!moving) this.drain = null;
      else active = true;
    }
    const { burst, nudge } = this.stage.skin.durations;
    this.bursts = this.bursts.filter((b) => now - b.at < burst);
    this.nudges = this.nudges.filter((b) => now - b.at < nudge);
    if (!this.stage.gpu) {
      for (const b of this.bursts) b.el.style.setProperty('--loom-charge', '0');
    }
    return active || this.bursts.length > 0 || this.nudges.length > 0;
  }
  emit(scene, now) {
    const stage = this.stage;
    for (const press of this.list) {
      if (!stage.visible(press.el)) continue;
      const released = !Number.isNaN(press.releasedAt) && !press.cancelled;
      stage.draw('press', scene, {
        el: press.el, rect: stage.rectOf(press.el), point: press.point, depth: press.depth.x,
        released, t: released ? now - press.releasedAt : 0, strength: press.strength,
      });
    }
    const charge = this.hold ?? (this.drain && { el: this.drain.el, progress: Math.max(this.drain.spring.x, 0) });
    if (charge && stage.visible(charge.el)) {
      stage.draw('charge', scene, { el: charge.el, rect: stage.rectOf(charge.el), progress: charge.progress, holding: Boolean(this.hold) });
    }
    for (const b of this.bursts) {
      if (stage.visible(b.el)) stage.draw('burst', scene, { el: b.el, rect: stage.rectOf(b.el), t: now - b.at });
    }
    for (const n of this.nudges) {
      if (stage.visible(n.el)) stage.draw('nudge', scene, { el: n.el, rect: stage.rectOf(n.el), t: now - n.at });
    }
  }
}
