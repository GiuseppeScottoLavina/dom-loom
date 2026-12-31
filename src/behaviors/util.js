// Helpers shared by the behaviours.

export const pad = ([x, y, w, h], px, py = px) => [x - px, y - py, w + 2 * px, h + 2 * py];
export const center = ([x, y, w, h]) => [x + w / 2, y + h / 2];

export const CHOICE = 'input[type=radio], input[type=checkbox]';

export const TEXTUAL =
  'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button])' +
  ':not([type=submit]):not([type=reset]):not([type=hidden]):not([type=color]):not([type=file]), textarea, select';

/** The element the reticle locks onto for something under the pointer or focused. */
export function targetFor(node, root) {
  const hit = node?.closest?.('button, a[href], select, textarea, summary, input, label, [tabindex]');
  if (!hit || !root.contains(hit) || hit === root) return null;
  if (hit.matches('input[type=hidden], [tabindex="-1"]') || hit.disabled) return null;
  if (hit.matches(CHOICE)) return hit.closest('label') ?? hit;
  if (hit.matches('label')) {
    const control = hit.control;
    if (!control || control.disabled) return null;
    return control.matches(CHOICE) ? hit : control;
  }
  return hit;
}

export function pressable(node, root) {
  const hit = node?.closest?.('button, summary, a[href], label');
  if (!hit || !root.contains(hit) || hit.disabled) return null;
  if (hit.matches('label') && !hit.control?.matches(CHOICE)) return null;
  return hit;
}

/** The second press of a double click comes this soon after the first, and this close to it. */
const TWICE_MS = 350;
const TWICE_PX = 24;

/**
 * For the click that closed what it was on (a list, a menu): the second press of a double click
 * would land on what was under it, which nobody aimed at. That one goes nowhere; a press elsewhere,
 * or later, or after a key, is a press of its own. (`at`: where the pointer was, if not where the click says.)
 */
export function onePress(click, at = click) {
  if (!click?.detail) return; // a key, a script
  const { clientX, clientY } = at;
  const over = new AbortController();
  let until = performance.now() + TWICE_MS;
  let again = false;
  const swallow = (e) => {
    // A script's click, or a screen reader's, is no second press of the pointer.
    if (!e.isTrusted || (e.type === 'click' && !e.detail)) return;
    if (e.type === 'pointerdown') {
      const now = performance.now();
      again = now < until && Math.hypot(e.clientX - clientX, e.clientY - clientY) <= TWICE_PX;
      if (!again) over.abort();
      until = now + TWICE_MS;
    }
    if (!again) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) {
    globalThis.addEventListener(type, swallow, { capture: true, signal: over.signal });
  }
  // A key in between, and what comes next is no double click.
  globalThis.addEventListener('keydown', () => over.abort(), { capture: true, signal: over.signal });
}

// How long after the pointer has left its click can come (Safari on an iPad: 100 to 160 ms).
const CLICK_MS = 300;

/**
 * For a press that is still down, or without its click yet, in a dialog or a list that has closed:
 * the browser gives the click to what is under the point by then, which nobody pressed. It goes
 * nowhere. The next press is one of its own. (`lifted`: when the pointer left, NaN if it is down.)
 */
export function strayClick(host, lifted) {
  if (performance.now() - lifted > CLICK_MS) return;
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  const soon = () => setTimeout(() => over.abort(), CLICK_MS);
  if (lifted) soon();
  globalThis.addEventListener('pointerdown', (e) => e.isPrimary && over.abort(), options);
  for (const type of ['pointerup', 'pointercancel']) globalThis.addEventListener(type, soon, options);
  // A tap's mousedown comes just before its click, and would move the focus.
  for (const type of ['mousedown', 'click']) {
    globalThis.addEventListener(type, (e) => {
      if (!e.isTrusted || !e.detail || e.composedPath().includes(host)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === 'click') over.abort();
    }, options);
  }
}

/** "900ms", "1.2s" or "900" (ms) as ms. */
export function parseMs(value, fallback) {
  if (!value) return fallback;
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return value.trim().endsWith('ms') || !value.trim().endsWith('s') ? n : n * 1000;
}
