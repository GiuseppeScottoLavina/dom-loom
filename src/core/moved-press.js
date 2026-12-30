// The clicks of presses on what a stage has moved away from under the pointer.

/** What a press is for: where a click that must be sent on goes. */
export const CONTROLS = 'button, a[href], input, select, textarea, summary, label, [tabindex]';
// A pointer that travels no farther than this between its press and its release has not left what it pressed.
export const TAP_PX = 10;

let moves = 0;
let users = 0;
let press = null; // { event, el, x, y, moves }: the last one, until its click

/** A stage has changed its height: what stands under it in the page is elsewhere. */
export function pageMoved() {
  moves++;
}

const control = (path) => path.find((el) => el.nodeType === 1 && el.matches(CONTROLS));

function onDown(event) {
  const el = event.isPrimary && event.button === 0 ? control(event.composedPath()) : null;
  press = el ? { event, el, x: event.clientX, y: event.clientY, moves } : null;
}

/**
 * While a stage makes room for a new row, or gives some back, what stands under it moves with each
 * frame, 40 px in a tenth of a second at the start: a button leaves from under a pointer that holds
 * still. The browser gives the click to what holds both ends of the press (a mouse), or to what is
 * under the point by then (a finger): the button got nothing, and another one could be pressed. The
 * click goes to what was pressed. (A press that was cancelled is somebody else's: a list's, the renderer's.)
 */
function onClick(event) {
  if (!event.isTrusted || !event.detail) return;
  const held = press;
  press = null;
  if (!held || held.moves === moves || held.event.defaultPrevented) return;
  const { el, x, y } = held;
  if (event.composedPath().includes(el) || Math.hypot(event.clientX - x, event.clientY - y) > TAP_PX) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  // Still there, and gone from under the point: not covered by something that has opened.
  if (!el.isConnected || !el.checkVisibility({ visibilityProperty: true }) || el.matches(':disabled') || el.closest('[inert]')) return;
  const { left, top, right, bottom } = el.getBoundingClientRect();
  if (event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  el.focus({ preventScroll: true });
  el.click();
}

const drop = () => (press = null);

/** Listens as long as there is a stage in the page, before the listeners of the first one. */
export function keepPresses(signal) {
  const options = { capture: true };
  if (!users++) {
    globalThis.addEventListener('pointerdown', onDown, options);
    globalThis.addEventListener('pointercancel', drop, options);
    globalThis.addEventListener('click', onClick, options);
  }
  signal.addEventListener('abort', () => {
    if (--users) return;
    globalThis.removeEventListener('pointerdown', onDown, options);
    globalThis.removeEventListener('pointercancel', drop, options);
    globalThis.removeEventListener('click', onClick, options);
    press = null;
  }, { once: true });
}
