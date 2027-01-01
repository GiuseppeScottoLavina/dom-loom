import { rgbOf } from '../core/color.js';
import { SPLASH, SPLASH_S } from '../primitives/splash.js';

const MOST = 8; // drops seen at a time: an older one makes room

/**
 * Drops that fall on what an element shows, asked for from code (dom-loom/splash): rings run out
 * from where each fell. In an element with `fluid` the drop stirs the water too; in a `[vessel]` it is
 * the layers that rock.
 */
export class Splashes {
  constructor(stage) {
    this.stage = stage;
    this.drops = [];
    stage.listenOn(document, 'visibilitychange', () => {
      if (document.hidden) this.clear();
    });
  }

  /** `point`: where it falls, px of the canvas; the middle of the element without one. */
  play(el, { point, strength, color } = {}) {
    const { stage } = this;
    if (!stage.gpu || stage.reduced || document.hidden || !stage.source.contains(el) || !stage.visible(el)) return Promise.resolve(false);
    const [x, y, w, h] = stage.rectOf(el);
    if (w < 1 || h < 1) return Promise.resolve(false);
    const at = [0, 1].map((i) => Math.min(Math.max(point ? point[i] - [x, y][i] : [w, h][i] / 2, 0), [w, h][i]));
    const drop = { el, at, strength: Number.isFinite(strength) ? Math.min(Math.max(strength, 0.1), 2) : 1, rgb: rgbOf(color, el), start: null };
    const done = new Promise((resolve) => (drop.resolve = resolve));
    if (this.drops.length === MOST) this.drops.shift().resolve(false);
    this.drops.push(drop);
    stage.behavior('fluids')?.drop(x + at[0], y + at[1], drop.strength);
    drop.rocks = Boolean(stage.behavior('vessels')?.drop(el, point, drop.strength));
    stage.wake();
    return done;
  }

  clear() {
    for (const drop of this.drops.splice(0)) drop.resolve(false);
  }

  step(now) {
    if (this.drops.length && (!this.stage.gpu || this.stage.reduced)) this.clear();
    this.now = now;
    this.drops = this.drops.filter((drop) => {
      drop.start ??= now;
      const gone = !drop.el.isConnected || !this.stage.visible(drop.el);
      if (!gone && now - drop.start < SPLASH_S * 1000) return true;
      drop.resolve(!gone);
      return false;
    });
    return this.drops.length > 0;
  }

  emit(scene) {
    for (const { el, at, strength, rgb, start, rocks } of this.drops) {
      if (rocks) continue; // the layers show it
      const rect = this.stage.rectOf(el);
      scene.push(SPLASH, rect, [rect[0] + at[0], rect[1] + at[1], (this.now - start) / 1000, strength], rgb);
    }
  }

  dispose() {
    this.clear();
  }
}
