import { Spring, clamp01 } from '../core/spring.js';
import { center, parseMs, pressable } from './util.js';

/** A finger may be about to scroll: its press shows after this (ms), or as it lifts if sooner. */
const TOUCH_WAIT = 60;
/** What a finger may move meanwhile and still be pressing, px. */
const TOUCH_SLOP = 6;
/** A finger's press shows at least this long (ms), so that a quick tap dents too. */
const TOUCH_SHOWN = 80;

/**
 * Presses on buttons, links and labels: they dent while held, and ring when released. A press
 * that the browser takes back (a finger that scrolls the page, a window that loses the focus)
 * comes back up in silence: it was not a click.
 */
export class Presses {
  constructor(stage) {
    this.stage = stage;
    this.list = [];
    this.waiting = new Map(); // pointerId -> a finger's press that does not show yet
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
      // A hold counts from the first touch.
      if ((e.pointerType !== 'touch' && e.pointerType !== 'pen') || el.matches('button[hold]')) {
        this.start(el, point, performance.now(), e.pointerId);
        return;
      }
      this.drop(e.pointerId);
      this.waiting.set(e.pointerId, {
        el, point, x: e.clientX, y: e.clientY,
        timer: setTimeout(() => this.show(e.pointerId), TOUCH_WAIT),
      });
    });
    // It moves: a scroll, most likely. It shows as it lifts, if the browser has not taken it back.
    stage.listenGlobal('pointermove', (e) => {
      const w = this.waiting.get(e.pointerId);
      if (w && Math.hypot(e.clientX - w.x, e.clientY - w.y) > TOUCH_SLOP) clearTimeout(w.timer);
    });
    // A press can end anywhere, also outside the stage.
    stage.listenGlobal('pointerup', (e) => {
      this.show(e.pointerId);
      this.release(performance.now(), e.pointerId);
    });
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
  /** The finger's press that waited shows now. */
  show(id) {
    const w = this.waiting.get(id);
    if (!w) return;
    this.drop(id);
    if (!this.stage.source.contains(w.el)) return;
    const now = performance.now();
    this.start(w.el, w.point, now, id);
    this.list.at(-1).until = now + TOUCH_SHOWN;
  }
  drop(id) {
    clearTimeout(this.waiting.get(id)?.timer);
    this.waiting.delete(id);
  }
  dispose() {
    for (const id of [...this.waiting.keys()]) this.drop(id);
  }
  start(el, point, now, owner) {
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
    this.stage.play('press');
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
  /** The browser took the press back: it comes up without a ring, a crest or a sound. */
  cancel(now, owner) {
    for (const id of owner === undefined ? [...this.waiting.keys()] : [owner]) this.drop(id);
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
    const { el } = this.hold;
    this.hold.done = true;
    this.hold = null;
    this.bursts.push({ el, at: now });
    this.stage.play('chargeStop');
    this.stage.play('burst');
    this.stage.buzz(35);
    // Outside the frame callback: the click may submit a form and start a transition.
    setTimeout(() => { if (this.stage.isConnected && this.stage.source.contains(el)) this.stage.activate(el); });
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
      if (press.lifted && Number.isNaN(press.releasedAt) && now >= press.until) this.lift(press, now);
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
