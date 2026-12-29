import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { overlays } from '../core/overlays.js';
import { ParticlePass } from '../engines/particle-pass.js';
import { skyOf } from '../engines/sky.js';

/** Where an element is seen in the window; null when it is not there, or not in sight. */
function placeOf(el) {
  if (!el.isConnected || !(el.checkVisibility?.({ visibilityProperty: true }) ?? true)) return null;
  const stage = el.closest('loom-stage');
  let rect;
  if (stage?.gpu && stage.source.contains(el)) {
    const [x, y, w, h] = stage._placeOf(el);
    const [left, top] = stage.pointOf({ clientX: 0, clientY: 0 });
    rect = [x - left, y - top, w, h];
  } else {
    const { left, top, width, height } = el.getBoundingClientRect();
    rect = [left, top, width, height];
  }
  const { innerWidth, innerHeight } = el.ownerDocument.defaultView;
  const seen = Math.min(rect[2], rect[3]) > 0 && rect[0] < innerWidth && rect[1] < innerHeight && rect[0] + rect[2] > 0 && rect[1] + rect[3] > 0;
  return seen ? rect : null;
}

class Transfers {
  constructor(stage) {
    this.stage = stage;
    this.pass = new ParticlePass();
    overlays.set(stage, this.pass);
    this.flight = null;
    stage.listen('click', event => {
      const from = event.target.closest?.('[transfer]');
      if (!from) return;
      const to = stage.getRootNode().getElementById(from.getAttribute('transfer'));
      this.start(from, to, { duration: parseFloat(from.getAttribute('transfer-duration')) });
    });
    stage.listenOn(document, 'visibilitychange', () => {
      if (document.hidden) this.flight?.cancel();
    });
  }

  shown(el) {
    return Boolean(el) && this.stage.source.contains(el) && this.stage.visible(el);
  }

  valid(from, to) {
    const s = this.stage;
    return s.gpu && !s.reduced && !document.hidden && from && to && from !== to && this.shown(from) && this.shown(to);
  }

  // The source is measured now, against the picture already on the GPU: call this
  // before the DOM changes. The destination may arrive with that change (a new chip);
  // it only has to be there by the next frame.
  start(from, to, { duration, delay, signal } = {}) {
    const s = this.stage;
    if (signal?.aborted || !s.gpu || s.reduced || document.hidden || !to || from === to || !this.shown(from)) {
      return Promise.resolve(false);
    }
    const a = s.rectOf(from);
    if (Math.min(a[2], a[3]) <= 0) return Promise.resolve(false);
    const ms = Number.isFinite(duration) ? Math.min(3000, Math.max(120, duration)) : 720;
    // Where it leaves from in the window: what flies to another stage goes on from there.
    const place = placeOf(from);
    if (to.isConnected && !s.source.contains(to)) {
      const pass = this.pass.fork();
      if (!pass.capture(a)) return Promise.resolve(false);
      return new Promise(resolve => this.cross({ pass, place, to, ms, delay, signal, resolve }));
    }
    this.finish(false);
    if (!this.pass.capture(a)) return Promise.resolve(false);
    const bend = .24;
    return new Promise(resolve => {
      const cancel = () => {
        this.finish(false);
        this.stage.wake();
      };
      this.flight = { from, to, a, place, start: null, progress: 0, ms, delay, bend, resolve, signal, cancel };
      // A destination that is assembling (a new chip) waits for the first landings.
      this.stage._holdArrival(to, true);
      signal?.addEventListener('abort', cancel, { once: true });
      // An offscreen host can stop presenting while an animation is running.
      this.timer = setTimeout(cancel, ms + 1000);
      this.stage.wake();
    });
  }

  // To an element of another stage, or of the page.
  cross({ pass, place, to, ms, delay, signal, resolve }) {
    if (!place) {
      pass.clear();
      return resolve(false);
    }
    const sky = skyOf(document);
    const goal = to.closest('loom-stage');
    const land = () => goal?._holdArrival?.(to, false);
    const cancel = () => sky.end(flight, false);
    const flight = {
      pass, a: place, ms, land, device: pass.device, format: pass.format, start: null,
      delay: Number.isFinite(delay) ? Math.max(0, delay) : 0,
      to: () => document.hidden ? null : placeOf(to),
      done(completed) {
        land();
        signal?.removeEventListener('abort', cancel);
        document.removeEventListener('visibilitychange', cancel);
        resolve(completed);
      },
    };
    goal?._holdArrival?.(to, true);
    signal?.addEventListener('abort', cancel, { once: true });
    document.addEventListener('visibilitychange', cancel);
    sky.add(flight);
  }

  // Its destination was not in the page yet when it was told, and has come up outside this stage.
  leave(f) {
    this.flight = null;
    clearTimeout(this.timer);
    this.stage._holdArrival(f.to, false);
    f.signal?.removeEventListener('abort', f.cancel);
    this.cross({ ...f, pass: this.pass.hand() });
  }

  finish(completed) {
    const f = this.flight;
    if (!f) return;
    this.flight = null;
    clearTimeout(this.timer);
    this.stage._holdArrival(f.to, false);
    f.signal?.removeEventListener('abort', f.cancel);
    this.pass.clear();
    f.resolve(completed);
  }

  step(now) {
    const f = this.flight;
    if (!f) return false;
    if (f.start === null && f.to.isConnected && !this.stage.source.contains(f.to)) {
      this.leave(f);
      return false;
    }
    f.start ??= now;
    // Which way the stream bows: toward the outside of the turn it makes.
    if (!f.bent && this.shown(f.to)) {
      const a = f.a, b = this.stage._placeOf(f.to);
      f.bend *= Math.sign(a[0] + a[2] / 2 - b[0] - b[2] / 2) || 1;
      f.bent = true;
    }
    f.progress = (now - f.start) / f.ms;
    // The first particles land at 62% of the flight (see particle-pass.js).
    if (f.progress >= .6) this.stage._holdArrival(f.to, false);
    if (!this.pass.texture || !this.valid(f.from, f.to)) this.finish(false);
    else if (f.progress >= 1) this.finish(true);
    return !!this.flight;
  }

  emit() {
    const f = this.flight;
    if (!f) return;
    const b = this.stage._placeOf(f.to);
    if (Math.min(b[2], b[3]) <= 0) return this.finish(false);
    this.pass.update(b, f.progress, f.bend);
  }

  dispose() {
    this.finish(false);
    this.pass.reset();
    overlays.delete(this.stage);
  }
}

defineComponent('transfers', Transfers, 80);

/** A visual flight only. The caller owns application state and activation. */
export function transfer(from, to, options) {
  const stage = from.closest('loom-stage');
  return stage?.behavior?.('transfers')?.start(from, to, options) ?? Promise.resolve(false);
}
