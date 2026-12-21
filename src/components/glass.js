import '../core/index.js';
import { defineComponent } from '../core/behaviors.js';
import { Spring } from '../core/spring.js';
import '../skins/holo/bevel.js';

// A uniform circular CSS radius has one analytic normal at every rim
// point. Mixed, elliptical and percentage radii keep the flat profile.
function cornerRadius(el, rect) {
  const shape = getComputedStyle(el).borderRadius;
  if (!/^\d+(?:\.\d+)?px$/.test(shape)) return 0;
  return Math.min(parseFloat(shape), rect[2] / 2, rect[3] / 2);
}

// glass-for points to a separate DOM layer. Only the background stage is
// sampled, so foreground text, selection, focus and input stay native.
class Glass {
  constructor(stage) {
    this.stage = stage;
    this.press = new Spring(0, { stiffness: 260, damping: 23, epsilon: .002 });
    const bind = () => {
      this.release();
      const id = stage.getAttribute('glass-for');
      if (!id) return;
      const el = stage.getRootNode().getElementById(id);
      if (!el || el.contains(stage) || stage.contains(el)) return;
      this.el = el;
      this.controller = new AbortController();
      const options = { signal: this.controller.signal, passive: true };
      const wake = () => stage.wake();
      const lift = () => {
        if (this.press.target) {
          this.press.set(0);
          wake();
        }
      };
      el.addEventListener('pointerdown', e => {
        if (!e.isPrimary || stage.reduced || !stage.gpu) return;
        this.press.set(1);
        wake();
      }, options);
      for (const event of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(event, lift, options);
      for (const event of ['animationstart', 'transitionrun']) el.addEventListener(event, wake, options);
      window.addEventListener('scroll', wake, { ...options, capture: true });
      this.size = new ResizeObserver(wake);
      this.size.observe(el);
      this.attrs = new MutationObserver(wake);
      this.attrs.observe(el, { attributes: true });
    };
    stage.observe(stage, { attributes: true, attributeFilter: ['glass-for'] }, () => {
      bind();
      stage.wake();
    });
    bind();
    if (document.readyState === 'loading') stage.listenOn(document, 'DOMContentLoaded', () => {
      if (!this.el) {
        bind();
        stage.wake();
      }
    }, { once: true });
  }

  release() {
    this.controller?.abort();
    this.size?.disconnect();
    this.attrs?.disconnect();
    this.size = this.attrs = this.controller = null;
    this.el = null;
    this.press.snap(0);
  }

  dispose() { this.release(); }

  step(now, dt) {
    if (!this.el) return false;
    if (!this.el.isConnected) this.release();
    if (!this.el || this.stage.reduced || !this.stage.gpu) {
      this.press.snap(0);
      return false;
    }
    return this.press.step(dt) || this.el.getAnimations().some(a => a.playState === 'running');
  }

  draw(scene, el, rect, pressure) {
    const value = parseFloat(el.getAttribute('glass'));
    const gain = Number.isFinite(value) ? Math.min(1, value) : 1;
    const thickness = parseFloat(el.getAttribute('glass-thickness'));
    const radius = cornerRadius(el, rect);
    // Keep the bevel inside the arc. At the arc centre the displacement
    // must already have vanished or the inverse map would fold over.
    const band = Math.min(radius || Infinity, (Number.isFinite(thickness) ? Math.min(96, thickness) : 36) *
      (1 + pressure * .45), rect[2] * .35, rect[3] * .35);
    if (band >= 1 && gain > 0) this.stage.draw('glass', scene, { el, rect, band, gain, pressure, radius });
  }

  emit(scene) {
    const stage = this.stage;
    if (stage.reduced || !stage.gpu) return;
    for (const el of stage.source.querySelectorAll('[glass]')) {
      if (stage.visible(el)) this.draw(scene, el, stage.rectOf(el), 0);
    }
    if (!this.el?.isConnected || !stage.visible(this.el)) return;
    const box = this.el.getBoundingClientRect();
    const canvas = stage.querySelector(':scope > canvas') ?? stage.source;
    const origin = canvas.getBoundingClientRect();
    this.draw(scene, this.el, [box.left - origin.left, box.top - origin.top, box.width, box.height], this.press.x);
  }
}

defineComponent('glass', Glass, 66);
