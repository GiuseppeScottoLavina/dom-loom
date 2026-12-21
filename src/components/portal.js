import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { PORTAL } from '../primitives/portal.js';

class Portals {
  constructor(stage) { this.stage = stage; }
  step() { return false; }
  emit(scene) {
    const s = this.stage;
    for (const el of s.source.querySelectorAll('[portal]')) {
      const to = s.getRootNode().getElementById(el.getAttribute('portal'));
      if (!to || !s.source.contains(to) || to.closest('[portal]') || to.querySelector('[portal]') ||
          !s.visible(el) || !s.visible(to)) continue;
      const r = s.rectOf(el), q = s.rectOf(to);
      if (Math.min(r[2], r[3], q[2], q[3]) > 0) scene.push(PORTAL, r, q);
    }
  }
}

defineComponent('portals', Portals, 68);
