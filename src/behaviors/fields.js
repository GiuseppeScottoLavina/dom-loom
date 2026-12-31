import { Spring } from '../core/spring.js';
import { Lines } from '../core/text.js';
import { CHOICE, TEXTUAL } from './util.js';

// Fast typing keeps a few characters settling at once, never more than these.
const MARKS = 6;
let pen;

/**
 * Which characters of a field a key changed, [start, end]: from its text before and after, and
 * from where the caret is. A keyboard that composes says the whole word at each key.
 */
export function typed(before, after, caret) {
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  // Email and number fields do not tell where the caret is: it is before what did not change.
  if (caret == null) {
    let rest = 0;
    const most = Math.min(before.length, after.length) - same;
    while (rest < most && before.at(-1 - rest) === after.at(-1 - rest)) rest++;
    caret = after.length - rest;
  }
  // One of two equal letters, or a letter taken away: the one before the caret.
  return [Math.max(0, Math.min(same, caret - Math.max(1, after.length - before.length))), caret];
}

/** What a password shows for a character: on an iPad and an iPhone, which alone know this property, a larger dot. */
const DOT = globalThis.CSS?.supports?.('-webkit-touch-callout', 'none') ? '\u25CF' : '\u2022';

/**
 * Where some characters of a single-line field stand: the offset from its left edge, the width
 * and the font size, in CSS px. An input has no ranges to measure: a canvas measures its font.
 */
function placeIn(el, start, end) {
  const cs = getComputedStyle(el);
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const shown = el.type === 'password' ? DOT.repeat(el.value.length)
    : cs.textTransform === 'uppercase' ? el.value.toUpperCase()
      : cs.textTransform === 'lowercase' ? el.value.toLowerCase() : el.value;
  const spacing = parseFloat(cs.letterSpacing) || 0;
  const widthOf = (text) => pen.measureText(text).width + text.length * spacing;
  const px = (name) => parseFloat(cs[name]) || 0;
  const left = px('borderLeftWidth') + px('paddingLeft');
  // The client width of an input is that of its text, without the padding: with it by the standard.
  const room = Math.min(el.clientWidth, el.offsetWidth - left - px('paddingRight') - px('borderRightWidth'));
  const free = room - widthOf(shown);
  const right = cs.textAlign === 'right' || (cs.direction === 'rtl' ? cs.textAlign === 'start' : cs.textAlign === 'end');
  const lead = Math.max(0, free) * (cs.textAlign === 'center' ? 0.5 : right ? 1 : 0);
  return {
    x: left + lead + widthOf(shown.slice(0, start)) - el.scrollLeft,
    width: Math.max(widthOf(shown.slice(start, end)), 4),
    size: px('fontSize'),
  };
}

export class Fields {
  constructor(stage) {
    this.stage = stage;
    this.states = new Map();
    this.lastError = -1e9;
    this.lines = new Lines();
    this.before = null;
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
      this.lines.drop();
      const s = this.states.get(e.target);
      if (!s) return;
      s.under.set(0);
      if (stage.reduced) s.under.snap();
      stage.wake();
    });
    stage.listen('beforeinput', (e) => { this.before = e.target.value ?? null; });
    stage.listen('input', (e) => {
      const el = e.target;
      const before = this.before;
      this.before = null;
      if (!el.matches?.(TEXTUAL)) return;
      const s = state(el);
      s.pulse = 1;
      // keystroke="glitch": what is typed tears, and settles into its letter. A value that the
      // page sets is not typed (no inputType): a number that is stepped turns its digits instead.
      if (el.getAttribute('keystroke') === 'glitch' && e.inputType && !el.matches('select') && !stage.reduced) {
        this.#mark(el, s, before ?? el.value);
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
  #mark(el, s, before) {
    const at = performance.now();
    // A number that is not one yet ("12e") does not tell its text.
    if (el.validity?.badInput) return;
    const [start, end] = typed(before, el.value, el.selectionStart);
    if (start === end) return;
    if (el.matches('textarea')) {
      this.lines.read(el);
      const now = this.lines.rects(start, end);
      // A word that no longer fits goes to the next line with the letters still settling in it.
      s.marks = s.marks.flatMap((m) => (m.end <= start ? this.lines.rects(m.start, m.end).map((r) => ({ ...m, ...r }))
        : now.some((r) => Math.abs(r.y - m.y) < 1) ? [m] : []));
      s.marks.push(...now.map((r) => ({ ...r, start, end, at })));
    } else s.marks.push({ ...placeIn(el, start, end), at });
    s.marks = s.marks.slice(-MARKS);
  }
  dispose() {
    this.lines.drop();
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
        // On a field of many lines, each mark is on its own, and goes with the text as it scrolls.
        const many = el.matches('textarea');
        const { scrollLeft, scrollTop } = many ? el : {};
        const marks = s.marks.map((m) => ({
          x: rect[0] + m.x - (many ? scrollLeft : 0), y: rect[1] + (many ? m.y - scrollTop : rect[3] / 2), width: m.width, size: m.size, t: now - m.at,
        })).filter((m) => m.y > rect[1] && m.y < rect[1] + rect[3]);
        if (marks.length) this.stage.draw('keystroke', scene, { el, rect, marks, lines: many });
      }
    }
  }
}
