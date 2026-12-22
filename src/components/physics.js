import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { ElasticGrid } from '../engines/elastic-grid.js';
import { publish } from '../engines/fields.js';
import { FLUID } from '../primitives/fluid.js';

class Physics {
  constructor(stage) {
    this.stage = stage;
    this.drag = null;
    stage.listen('pointerdown', e => {
      if (!stage.gpu || stage.reduced || !e.isPrimary || e.button !== 0) return;
      const el = e.target.closest?.('[soft], [impulse]');
      if (!el || !stage.source.contains(el)) return;
      // The kick lands where the press is on the element (through a portal, where that is drawn);
      // a drag then follows the pointer as the user moves it.
      const [x, y] = stage.pointOn(e, el);
      this.kick(x, y, 0, -350);
      if (el.hasAttribute('soft')) {
        const [px, py] = stage.pointOf(e);
        this.drag = { id: e.pointerId, x: px, y: py };
        // A button keeps its own activation target. Capture only the bare surface.
        if (el === e.target && e.isTrusted && !el.matches('button, input, a, select, textarea')) {
          try { el.setPointerCapture(e.pointerId); } catch { /* a forwarded event may have no native pointer */ }
        }
      }
    });
    stage.listenGlobal('pointermove', e => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const [x, y] = stage.pointOf(e);
      this.kick(x, y, (d.x - x) * 32, (d.y - y) * 32);
      d.x = x;
      d.y = y;
    });
    const lift = e => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    stage.listenGlobal('pointerup', lift, { capture: true });
    stage.listenGlobal('pointercancel', lift, { capture: true });
    stage.listen('lostpointercapture', lift);
    stage.listenGlobal('blur', () => { this.drag = null; });
    stage.listen('click', e => {
      if (e.detail !== 0) return;
      const el = e.target.closest?.('[soft], [impulse]');
      if (!el || !stage.source.contains(el)) return;
      const [x, y, w, h] = stage.rectOf(el);
      this.kick(x + w / 2, y + h / 2, 0, -350);
    });
  }

  kick(x, y, dx, dy) {
    const s = this.stage;
    if (!s.gpu || s.reduced) return;
    const { width, height } = (s.querySelector(':scope > canvas') ?? s.source).getBoundingClientRect();
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const g = this.grid ??= new ElasticGrid(s.field.cols, s.field.rows);
    const cx = x / width * g.cols - .5, cy = y / height * g.rows - .5;
    for (let i = Math.floor(cx) - 3; i <= cx + 3; i++) {
      for (let j = Math.floor(cy) - 3; j <= cy + 3; j++) {
        const weight = Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / 4);
        g.kick(i, j, dx * weight, dy * weight);
      }
    }
    s.wake();
  }

  step(now, dt) {
    const g = this.grid;
    if (!g?.active) return false;
    if (this.stage.reduced || !this.stage.gpu) this.dispose();
    else publish(this.stage.field, g.data, g.step(dt));
    return g.active;
  }

  dispose() {
    this.drag = null;
    if (this.grid) {
      this.grid.reset();
      publish(this.stage.field, this.grid.data, false);
    }
  }

  emit(scene) {
    if (!this.grid?.active) return;
    const fluid = this.stage.behavior('fluids');
    for (const el of this.stage.source.querySelectorAll('[soft], [physics]')) {
      if (el.parentElement.closest('[soft], [physics]') || !this.stage.visible(el)) continue;
      // A fluid surface already samples the combined displacement once.
      if (fluid?.owned && el.matches('[fluid]') && parseFloat(el.getAttribute('fluid')) !== 0) continue;
      scene.push(FLUID, this.stage.rectOf(el), [1, 0]);
    }
  }
}

defineComponent('physics', Physics, 67);
