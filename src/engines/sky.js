// Flights between two stages, or from a stage to any element of the page. Neither stage can
// draw them, and either may shut on the way (a dialog that has done its work): they have a
// canvas of their own over the page, above its dialogs, as large as the way they go for as long
// as they last, and one clear pixel after. It takes no press and says nothing.
const MARGIN = 96; // px around the way, for the bow of the streams and their glow
const STEP = 64; // the canvas grows by whole steps: a new size costs a frame its time
const EARLY = 2; // ms: a frame this much before its turn is on time
const LANDS = .6; // of a flight: the first grains touch down just after (see particle-pass.js)
// What is over the page and its z-indexes: the canvas itself may be there too.
const OVER = ':modal, :fullscreen, :popover-open:not([data-loom-sky])';
const REST = { left: '0', top: '0', width: '1px', height: '1px' };

/** Is it in a dialog or a menu that is open, or in a shadow tree that is? */
function over(el) {
  for (let node = el; node; node = node.assignedSlot ?? node.parentNode ?? node.host) if (node.matches?.(OVER)) return true;
  return false;
}

export class Sky {
  constructor(document) {
    this.document = document;
    this.flights = new Set();
    this.box = null; // [x, y, w, h] in the window
    this.drawn = -Infinity; // when the last frame was drawn
  }

  /**
   * f: { pass, device, format, ends: [from, to], a, to(): rect or null, start, delay, ms, bend, land(), done(completed) },
   * and if given lands (the part of the flight after which it lands), fps (the most frames a second) and
   * margin (px that its light takes around the way).
   */
  add(f) {
    if (this.device !== f.device || this.format !== f.format) {
      for (const other of [...this.flights]) this.end(other, false);
      this.close();
      Object.assign(this, { device: f.device, format: f.format, configured: false });
    }
    this.flights.add(f);
    this.raf ??= this.document.defaultView.requestAnimationFrame(this.frame);
  }

  end(f, completed) {
    if (!this.flights.delete(f)) return;
    f.pass.clear();
    f.done(completed);
  }

  /**
   * The canvas, in the page and at rest: one clear pixel. It stays there: one more element in the page
   * has the browser work out the styles of all of it again (up to 50 ms on an iPad, in the first frame
   * of a flight), and so can one that comes into sight or goes.
   */
  prepare() {
    if (this.canvas?.isConnected) return this;
    const canvas = this.canvas ??= this.document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.setAttribute('popover', 'manual');
    canvas.style.cssText = 'display:block;position:fixed;inset:auto;z-index:2147483647;margin:0;padding:0;border:0;background:none;overflow:visible;max-width:none;max-height:none;pointer-events:none;outline:0';
    this.rest();
    this.document.body.append(canvas);
    return this;
  }

  rest() {
    const { canvas } = this;
    canvas.dataset.loomSky = '';
    canvas.width = canvas.height = 1; // its pixels are given back
    Object.assign(canvas.style, REST);
  }

  open() {
    const { canvas } = this.prepare();
    this.context ??= canvas.getContext('webgpu');
    if (!this.configured) this.context.configure({ device: this.device, format: this.format, alphaMode: 'premultiplied' });
    this.configured = true;
    canvas.dataset.loomSky = 'open';
    this.shown = true;
  }

  /**
   * Over the page its z-index is enough. What is over the page (a dialog, a menu) needs more: the top
   * layer, above what is there now. Only then, as leaving it can cost a slow frame too (see prepare).
   */
  lift(flights) {
    const { canvas } = this;
    if (!canvas.showPopover || !(this.document.querySelector(OVER) || flights.some((f) => f.ends.some(over)))) return;
    if (this.lifted) canvas.hidePopover();
    canvas.showPopover();
    this.lifted = true;
  }

  close() {
    this.box = null;
    if (!this.shown) return;
    this.shown = false;
    if (this.lifted) this.canvas.hidePopover();
    this.lifted = false;
    this.rest();
  }

  /**
   * The canvas holds every flight, inside the window; what it held stays in while they last. When new
   * ones leave it takes in those that still wait too: many that leave one after the other change its
   * size once.
   */
  fit(drawn, fresh) {
    const { innerWidth: vw, innerHeight: vh, devicePixelRatio } = this.document.defaultView;
    let [x0, y0, x1, y1] = this.box ? [this.box[0], this.box[1], this.box[0] + this.box[2], this.box[1] + this.box[3]] : [Infinity, Infinity, -Infinity, -Infinity];
    const holds = ([x, y, w, h]) => Math.max(x, 0) >= x0 && Math.max(y, 0) >= y0 && Math.min(x + w, vw) <= x1 && Math.min(y + h, vh) <= y1;
    if (this.box && !fresh && x1 <= vw && y1 <= vh && drawn.every(([f, to]) => holds(f.a) && holds(to))) return;
    const all = [...drawn];
    if (fresh) for (const f of this.flights) if (!f.drawn) all.push([f, f.to() ?? f.a]);
    for (const [f, to] of all) {
      const margin = f.margin ?? MARGIN;
      for (const [x, y, w, h] of [f.a, to]) {
        x0 = Math.min(x0, x - margin);
        y0 = Math.min(y0, y - margin);
        x1 = Math.max(x1, x + w + margin);
        y1 = Math.max(y1, y + h + margin);
      }
    }
    x0 = Math.max(0, Math.floor(x0 / STEP) * STEP);
    y0 = Math.max(0, Math.floor(y0 / STEP) * STEP);
    x1 = Math.min(vw, Math.ceil(x1 / STEP) * STEP);
    y1 = Math.min(vh, Math.ceil(y1 / STEP) * STEP);
    const box = [x0, y0, x1 - x0, y1 - y0];
    if (this.box?.every((v, i) => v === box[i])) return;
    this.box = box;
    const { canvas } = this;
    const density = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(this.box[2] * density));
    canvas.height = Math.max(1, Math.round(this.box[3] * density));
    Object.assign(canvas.style, { left: `${x0}px`, top: `${y0}px`, width: `${this.box[2]}px`, height: `${this.box[3]}px` });
  }

  frame = (now) => {
    this.raf = null;
    // As often as the flight that asks for the most (the fps attribute).
    const fps = Math.max(...[...this.flights].map((f) => f.fps || Infinity));
    if (now - this.drawn < 1000 / fps - EARLY) {
      this.raf = this.document.defaultView.requestAnimationFrame(this.frame);
      return;
    }
    this.drawn = now;
    const drawn = [];
    for (const f of [...this.flights]) {
      f.start ??= now + f.delay;
      const progress = (now - f.start) / f.ms;
      // Nothing in the frame it starts: a dialog that shuts has enough to do in that one. Until
      // then where it goes may be out of sight: the page may scroll to it once the dialog is gone.
      if (progress <= 0) continue;
      const to = progress >= 1 ? null : f.to();
      if (!to) {
        this.end(f, progress >= 1);
        continue;
      }
      f.bend ??= .24 * (Math.sign(f.a[0] + f.a[2] / 2 - to[0] - to[2] / 2) || 1);
      if (progress >= (f.lands ?? LANDS)) f.land();
      drawn.push([f, to, progress]);
    }
    if (!this.flights.size) return this.close();
    this.raf = this.document.defaultView.requestAnimationFrame(this.frame);
    if (!drawn.length) return;
    try {
      if (!this.shown || !this.canvas.isConnected) this.open();
      const fresh = drawn.filter(([f]) => !f.drawn).map(([f]) => f);
      if (fresh.length) this.lift(fresh);
      for (const f of fresh) f.drawn = true;
      this.fit(drawn, fresh.length > 0);
      const [x, y, w, h] = this.box;
      const encoder = this.device.createCommandEncoder({ label: 'domloom-sky' });
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(),
        loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' }] });
      for (const [f, to, progress] of drawn) {
        f.pass.update([to[0] - x, to[1] - y, to[2], to[3]], progress, f.bend);
        f.pass.drawAt(pass, [f.a[0] - x, f.a[1] - y, f.a[2], f.a[3]], w, h);
      }
      pass.end();
      this.device.queue.submit([encoder.finish()]);
    } catch (error) {
      console.warn('DomLoom could not draw a flight', error);
      for (const f of [...this.flights]) this.end(f, false);
      this.close();
    }
  };
}

const skies = new WeakMap();
export function skyOf(document) {
  let sky = skies.get(document);
  if (!sky) skies.set(document, sky = new Sky(document));
  return sky;
}
