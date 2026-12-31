// Holo: field.
import { extendSkin } from '../../core/skin.js';
import { GLITCH } from '../../primitives/glitch.js';
import { PILL } from '../../primitives/pill.js';
import { SWEEP } from '../../primitives/sweep.js';
import { ADD, BEHIND } from '../../core/scene.js';
import { clamp01, easeInOutCubic } from '../../core/spring.js';
import { pad } from './util.js';

extendSkin('holo', {
  field(scene, { rect: r, scan, focus, typing, invalid, glitch }, { colors, now, reduced, durations }) {
    const color = invalid ? colors.signal : colors.holo;
    const k = scan / durations.scan;
    if (k >= 0 && k < 1 && !reduced) {
      scene.push(SWEEP, r, [easeInOutCubic(k) * 1.08, 1, 0.9 * (1 - k * 0.5)], colors.holo);
    }
    const width = invalid ? r[2] : r[2] * clamp01(focus);
    if (width > 0.5) {
      scene.push(PILL, [r[0], r[1] + r[3] - 2, width, 2], [1, 0, 5 + typing * 6, 0.8 + typing * 0.6], color, ADD);
    }
    const g = glitch / durations.glitch;
    if (g >= 0 && g < 1 && !reduced) {
      const strength = 8 * (1 - g) ** 1.3;
      scene.push(GLITCH, pad(r, 8, 3), [strength, 3 + ((now / 60) % 3), Math.floor(now / 45) % 4093]);
      scene.push(PILL, r, [2, 0, 6, (1 - g) * 0.22], colors.signal, ADD);
    }
  },
  // Each character typed tears on its own while it settles; the last one also shakes the field
  // for an instant, but not a field of many lines: a long text stays readable while it is written.
  // In the accent colour: the signal colour is for errors.
  keystroke(scene, { rect: r, marks, lines }, { colors, now, durations }) {
    for (const { x, y, width, size, t } of marks) {
      const k = clamp01(t / durations.keystroke);
      const left = Math.max(r[0], x - 5), right = Math.min(r[0] + r[2], x + width + 5);
      if (right - left < 2) continue;
      const top = Math.max(r[1], y - size * 0.75), bottom = Math.min(r[1] + r[3], y + size * 0.75);
      // A soft light behind the letter: a thin core that is almost all glow.
      scene.push(PILL, [x + width / 2 - 1, y - size * 0.3, 2, size * 0.6], [1, 0, size * 0.5, 0.75 * (1 - k) ** 2], colors.holo, BEHIND);
      scene.push(GLITCH, [left, top, right - left, bottom - top], [size * 0.32 * (1 - k) ** 1.3, 2 + ((now / 50) % 2), Math.floor(now / 40 + x) % 4093]);
    }
    const last = marks.at(-1).t;
    if (last < 130 && !lines) scene.push(GLITCH, pad(r, 6, 3), [4 * (1 - last / 130), 3 + ((now / 60) % 3), Math.floor(now / 45) % 4093]);
  },
});
