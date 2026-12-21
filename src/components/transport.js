import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { overlays } from '../core/overlays.js';
import { ParticlePass } from '../engines/particle-pass.js';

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
  start(from, to, { duration, signal, fit } = {}) {
    const s = this.stage;
    if (signal?.aborted || !s.gpu || s.reduced || document.hidden || !to || from === to || !this.shown(from)) {
      return Promise.resolve(false);
    }
    const a = s.rectOf(from);
    if (Math.min(a[2], a[3]) <= 0) return Promise.resolve(false);
    this.finish(false);
    if (!this.pass.capture(a)) return Promise.resolve(false);
    const ms = Number.isFinite(duration) ? Math.min(3000, Math.max(120, duration)) : 720;
    const bend = .24;
    return new Promise(resolve => {
      const cancel = () => {
        this.finish(false);
        this.stage.wake();
      };
      this.flight = { from, to, a, start: null, progress: 0, ms, bend, resolve, signal, cancel, width: fit === 'height' ? a[2] / a[3] : 0 };
      // A destination that is assembling (a new chip) waits for the first landings.
      this.stage._holdArrival(to, true);
      signal?.addEventListener('abort', cancel, { once: true });
      // An offscreen host can stop presenting while an animation is running.
      this.timer = setTimeout(cancel, ms + 1000);
      this.stage.wake();
    });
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
    f.start ??= now;
    // Which way the stream bows: toward the outside of the turn it makes.
    if (!f.bent && this.shown(f.to)) {
      const a = f.a, b = this.stage.rectOf(f.to);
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
    const b = this.stage.rectOf(f.to);
    if (Math.min(b[2], b[3]) <= 0) return this.finish(false);
    // fit: 'height' keeps the source's proportions from the destination's start edge,
    // so a line of text lands as text instead of being squeezed into the box.
    if (f.width) b[2] = b[3] * f.width;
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
