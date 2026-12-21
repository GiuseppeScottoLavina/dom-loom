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

// glass-for names separate DOM layers (ids, space separated). Only the background
// stage is sampled, so foreground text, selection, focus and input stay native.
class Glass {
  constructor(stage) {
    this.stage = stage;
    this.layers = [];
    const bind = () => {
      this.release();
      const ids = (stage.getAttribute('glass-for') ?? '').split(/\s+/).filter(Boolean);
      const root = stage.getRootNode();
      const els = [...new Set(ids.map(id => root.getElementById(id)))]
        .filter(el => el && !el.contains(stage) && !stage.contains(el));
      if (!els.length) return;
      this.controller = new AbortController();
      const options = { signal: this.controller.signal, passive: true };
      const wake = () => stage.wake();
      this.size = new ResizeObserver(wake);
      this.attrs = new MutationObserver(wake);
      for (const el of els) {
        const layer = { el, press: new Spring(0, { stiffness: 260, damping: 23, epsilon: .002 }) };
        this.layers.push(layer);
        el.addEventListener('pointerdown', e => {
          if (!e.isPrimary || stage.reduced || !stage.gpu) return;
          layer.press.set(1);
          wake();
        }, options);
        for (const event of ['animationstart', 'transitionrun']) el.addEventListener(event, wake, options);
        this.size.observe(el);
        this.attrs.observe(el, { attributes: true });
      }
      const lift = () => {
        let moved = false;
        for (const { press } of this.layers) {
          if (press.target) {
            press.set(0);
            moved = true;
          }
        }
        if (moved) wake();
      };
      for (const event of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(event, lift, options);
      window.addEventListener('scroll', wake, { ...options, capture: true });
    };
    stage.observe(stage, { attributes: true, attributeFilter: ['glass-for'] }, () => {
      bind();
      stage.wake();
    });
    bind();
    if (document.readyState === 'loading') stage.listenOn(document, 'DOMContentLoaded', () => {
      if (!this.layers.length) {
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
    this.layers = [];
  }

  dispose() { this.release(); }

  step(now, dt) {
    if (!this.layers.length) return false;
    this.layers = this.layers.filter(layer => layer.el.isConnected);
    if (!this.layers.length || this.stage.reduced || !this.stage.gpu) {
      for (const { press } of this.layers) press.snap(0);
      return false;
    }
    let busy = false;
    for (const { el, press } of this.layers) {
      if (press.step(dt) || el.getAnimations().some(a => a.playState === 'running')) busy = true;
    }
    return busy;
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
    if (!this.layers.length) return;
    const canvas = stage.querySelector(':scope > canvas') ?? stage.source;
    const origin = canvas.getBoundingClientRect();
    for (const { el, press } of this.layers) {
      if (!el.isConnected || !stage.visible(el)) continue;
      const box = el.getBoundingClientRect();
      this.draw(scene, el, [box.left - origin.left, box.top - origin.top, box.width, box.height], press.x);
    }
  }
}

defineComponent('glass', Glass, 66);
