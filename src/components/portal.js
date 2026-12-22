import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { Spring } from '../core/spring.js';
import { PORTAL } from '../primitives/portal.js';

// The window of a zoomed portal pans to its focus on a critically damped spring.
const PAN = { stiffness: 170, damping: 26, epsilon: 0.05 };

/**
 * [portal="id"]: the element shows, live, the element with that id in the same stage, and passes
 * presses on to it. With portal-zoom="2.5" it shows a part of it, that much larger, around the
 * element that portal-focus (a selector inside the target) matches, or around its centre; when
 * the focus changes, the window pans to it.
 */
class Portals {
  constructor(stage) {
    this.stage = stage;
    this.views = new Map(); // portal element -> { x, y }: springs for the window's centre, in the target
  }

  /** What a portal shows: its target, and the target's element to centre on. */
  link(el) {
    const s = this.stage;
    const to = s.getRootNode().getElementById(el.getAttribute('portal'));
    if (!to || !s.source.contains(to) || to.closest('[portal]') || to.querySelector('[portal]') ||
        !s.visible(el) || !s.visible(to)) return null;
    let focus = null;
    try {
      focus = el.hasAttribute('portal-focus') ? to.querySelector(el.getAttribute('portal-focus')) : null;
    } catch {
      focus = null; // not a selector
    }
    return { to, focus: focus && s.visible(focus) ? focus : null };
  }

  step(now, dt) {
    const s = this.stage;
    let active = false;
    const seen = new Set();
    for (const el of s.source.querySelectorAll('[portal-zoom]')) {
      const link = this.link(el);
      if (!link) continue;
      seen.add(el);
      const q = s.rectOf(link.to);
      const f = link.focus ? s.rectOf(link.focus) : q;
      const x = f[0] + f[2] / 2 - q[0], y = f[1] + f[3] / 2 - q[1];
      let view = this.views.get(el);
      if (!view) this.views.set(el, view = { x: new Spring(x, PAN), y: new Spring(y, PAN) });
      view.x.set(x);
      view.y.set(y);
      if (s.reduced) {
        view.x.snap();
        view.y.snap();
      }
      if (view.x.step(dt) | view.y.step(dt)) active = true;
    }
    for (const el of this.views.keys()) if (!seen.has(el)) this.views.delete(el);
    return active;
  }

  emit(scene) {
    const s = this.stage;
    for (const el of s.source.querySelectorAll('[portal]')) {
      const link = this.link(el);
      if (!link) continue;
      const r = s.rectOf(el);
      let q = s.rectOf(link.to);
      const zoom = Number(el.getAttribute('portal-zoom'));
      const view = this.views.get(el);
      const zoomed = zoom > 1 && view;
      if (zoomed) {
        // The window: the portal's size over the zoom, around the focus, inside the target.
        const w = Math.min(r[2] / zoom, q[2]), h = Math.min(r[3] / zoom, q[3]);
        const x = Math.min(Math.max(q[0] + view.x.x - w / 2, q[0]), q[0] + q[2] - w);
        const y = Math.min(Math.max(q[1] + view.y.x - h / 2, q[1]), q[1] + q[3] - h);
        q = [x, y, w, h];
      }
      if (Math.min(r[2], r[3], q[2], q[3]) > 0) scene.push(PORTAL, r, q, undefined, zoomed ? 1 : 0);
    }
  }
}

defineComponent('portals', Portals, 68);
