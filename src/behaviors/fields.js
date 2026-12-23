import { Spring } from '../core/spring.js';
import { CHOICE, TEXTUAL } from './util.js';

// Fast typing keeps a few characters settling at once, never more than these.
const MARKS = 6;
let pen;

/**
 * Where the characters typed last stand in a single-line field: [offset from its left edge,
 * width, font size], in CSS px. An input has no ranges to measure: a canvas measures its font.
 */
function typedAt(el, count) {
  const cs = getComputedStyle(el);
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const shown = el.type === 'password' ? '\u2022'.repeat(el.value.length)
    : cs.textTransform === 'uppercase' ? el.value.toUpperCase()
      : cs.textTransform === 'lowercase' ? el.value.toLowerCase() : el.value;
  const spacing = parseFloat(cs.letterSpacing) || 0;
  const widthOf = (text) => pen.measureText(text).width + text.length * spacing;
  // Email and number fields do not tell where the caret is: typing is at the end.
  const caret = el.selectionStart ?? shown.length;
  const from = Math.max(0, caret - count);
  const px = (name) => parseFloat(cs[name]) || 0;
  const left = px('borderLeftWidth') + px('paddingLeft');
  const free = el.clientWidth - px('paddingLeft') - px('paddingRight') - widthOf(shown);
  const end = cs.textAlign === 'right' || (cs.direction === 'rtl' ? cs.textAlign === 'start' : cs.textAlign === 'end');
  const lead = Math.max(0, free) * (cs.textAlign === 'center' ? 0.5 : end ? 1 : 0);
  const x = left + lead + widthOf(shown.slice(0, from)) - el.scrollLeft;
  return [x, Math.max(widthOf(shown.slice(from, caret)), 4), px('fontSize')];
}

export class Fields {
  constructor(stage) {
    this.stage = stage;
    this.states = new Map();
    this.lastError = -1e9;
    const root = stage.source;
    const state = (el) => {
      let s = this.states.get(el);
      if (!s) {
        s = { scanAt: -1e9, under: new Spring(0, { stiffness: 300, damping: 28, epsilon: 0.003 }), pulse: 0, glitchAt: -1e9, marks: [] };
        this.states.set(el, s);
      }
      return s;
    };
    stage.listen('focusin', (e) => {
      if (!e.target.matches?.(TEXTUAL) || !root.contains(e.target)) return;
      const s = state(e.target);
      s.scanAt = performance.now();
      s.under.set(1);
      if (stage.reduced) s.under.snap();
      stage.play('scan');
      stage.wake();
    });
    stage.listen('focusout', (e) => {
      const s = this.states.get(e.target);
      if (!s) return;
      s.under.set(0);
      if (stage.reduced) s.under.snap();
      stage.wake();
    });
    stage.listen('input', (e) => {
      if (!e.target.matches?.(TEXTUAL)) return;
      const s = state(e.target);
      s.pulse = 1;
      // keystroke="glitch": what is typed tears, and settles into its letter.
      if (e.target.getAttribute('keystroke') === 'glitch' && e.target.matches('input') && !stage.reduced) {
        const typed = e.inputType?.startsWith('delete') ? 1 : e.data?.length || 1;
        const [x, width, size] = typedAt(e.target, typed);
        s.marks.push({ x, width, size, at: performance.now() });
        if (s.marks.length > MARKS) s.marks.shift();
      }
      stage.wake();
    });
    stage.listen('invalid', (e) => {
      if (!root.contains(e.target)) return;
      const target = e.target.matches(CHOICE) ? (e.target.closest('label') ?? e.target) : e.target;
      const now = performance.now();
      state(target).glitchAt = now;
      if (now - this.lastError > 200) stage.play('error');
      this.lastError = now;
      stage.wake();
    }, { capture: true });
  }
  step(now, dt) {
    let active = false;
    for (const [el, s] of this.states) {
      const moving = s.under.step(dt);
      s.pulse *= Math.exp(-dt * 9);
      if (s.pulse < 0.01) s.pulse = 0;
      const { scan, glitch, keystroke } = this.stage.skin.durations;
      if (s.marks.length) s.marks = s.marks.filter((m) => now - m.at < keystroke);
      const busy = moving || s.marks.length > 0 || s.pulse > 0 || now - s.scanAt < scan || now - s.glitchAt < glitch;
      active = busy || active;
      if (!busy && s.under.x < 0.003 && !el.matches(':user-invalid')) this.states.delete(el);
    }
    return active;
  }
  emit(scene, now) {
    for (const [el, s] of this.states) {
      if (!this.stage.visible(el)) continue;
      const rect = this.stage.rectOf(el);
      if (rect[2] < 1) continue;
      const invalid = Boolean(el.matches(':user-invalid') || el.querySelector?.(':user-invalid'));
      this.stage.draw('field', scene, {
        el, rect, scan: now - s.scanAt, focus: s.under.x, typing: s.pulse, invalid, glitch: now - s.glitchAt,
      });
      if (s.marks.length && !this.stage.reduced) {
        this.stage.draw('keystroke', scene, {
          el, rect, marks: s.marks.map((m) => ({ x: rect[0] + m.x, width: m.width, size: m.size, t: now - m.at })),
        });
      }
    }
  }
}
