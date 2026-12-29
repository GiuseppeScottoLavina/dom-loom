// A list that has no room in its stage (a select's, a combobox's) opens over the page: in a
// popover in the top layer, with an overlay stage of its own, anchored to its field.

import { onePress } from './util.js';

/** Each stage's popover, made the first time one of its lists needs it. */
const floats = new WeakMap();

/** Whether the browser has popovers: without them a list stays in its stage. */
export const canFloat = () => typeof HTMLElement.prototype.showPopover === 'function';

/**
 * The popover a stage's lists open in: a manual popover next to the stage's canvas (the
 * stage keeps it out of its content), holding an overlay stage with the same skin and
 * sound. Events in it bubble to the stage, whose behaviours handle their lists there.
 */
export function floatOf(stage) {
  const known = floats.get(stage);
  if (known?.host.parentNode === stage) return known;
  const host = document.createElement('div');
  host.setAttribute('popover', 'manual');
  host.dataset.loomFloat = '';
  const inner = document.createElement('loom-stage');
  inner.setAttribute('overlay', '');
  for (const name of ['skin', 'sound']) if (stage.hasAttribute(name)) inner.setAttribute(name, stage.getAttribute(name));
  host.append(inner);
  stage.append(host);
  const float = { host, stage: inner };
  floats.set(stage, float);
  return float;
}

/** Whether a stage's popover is on its way open or shut. */
export function floatMoves(stage) {
  const float = floats.get(stage);
  return Boolean(float?.host.matches(':popover-open') && float.stage._moving);
}

/**
 * Whether a list of this height fits in the stage under its field, and inside every box
 * between them that clips its content (a dialog's scrolling body).
 */
export function roomUnder(stage, field, height) {
  let bottom = stage.source.getBoundingClientRect().bottom;
  for (let el = field.parentElement; el && el !== stage.source; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    if (overflowY !== 'visible' || overflowX !== 'visible') bottom = Math.min(bottom, el.getBoundingClientRect().bottom);
  }
  return bottom - field.getBoundingClientRect().bottom >= height + 8;
}

/**
 * Whether a list fits in its stage under its field: it is measured where it opens in the
 * stage (after `home`, as wide as the field), then hidden again.
 */
export function fitsUnder(stage, field, list, home) {
  if (!canFloat()) return true;
  if (home.nextElementSibling !== list) home.after(list);
  list.style.width = `${field.getBoundingClientRect().width}px`;
  list.hidden = false;
  const height = list.offsetHeight;
  list.hidden = true;
  return roomUnder(stage, field, height);
}

/** Puts a list in the stage's popover, the only one shown there. */
export function floatList(stage, list) {
  const float = floatOf(stage);
  for (const other of float.stage.source.children) if (other !== list) other.hidden = true;
  list.removeAttribute('style');
  if (list.parentElement !== float.stage.source) float.stage.source.append(list);
  list.hidden = false;
  return float;
}

/** Scrolls a list (not the page) so that an option is in view. */
export function revealOption(list, option) {
  const box = list.getBoundingClientRect();
  const at = option.getBoundingClientRect().top - box.top - list.clientTop;
  if (at < 0) list.scrollTop += at;
  else if (at + option.offsetHeight > list.clientHeight) list.scrollTop += at + option.offsetHeight - list.clientHeight;
}

/**
 * The part of a rect (stage CSS px) that shows inside a list that scrolls: the light on an
 * option stops at the list's edges. Null when none of it shows.
 */
export function insideList(stage, list, rect) {
  const [lx, ly] = stage.rectOf(list);
  const x0 = Math.max(rect[0], lx + list.clientLeft);
  const y0 = Math.max(rect[1], ly + list.clientTop);
  const x1 = Math.min(rect[0] + rect[2], lx + list.clientLeft + list.clientWidth);
  const y1 = Math.min(rect[1] + rect[3], ly + list.clientTop + list.clientHeight);
  return x1 - x0 < 1 || y1 - y0 < 1 ? null : [x0, y0, x1 - x0, y1 - y0];
}

/** How far a pointer may travel between its press and its release and still pick the option it pressed. */
const PICK_SLOP = 10;

/** The presses that a stage holding the list prevented, for the focus: the stage around it still counts them. */
const keptFocus = new WeakSet();

/**
 * Calls `pick(option)` for a click on an option of a stage's lists (`selector` matches the
 * lists), and keeps the focus on the field meanwhile. A press on an option that is released
 * in place picks it also when the list moved under the pointer in between (its popover
 * follows a field that a layout change moves): the browser then sends the click to the list.
 * So does one that the browser hit on an option and the renderer sent to nothing around it: for
 * a frame or two a list that has just changed size is still drawn at its old one.
 *
 * Returns `holds(list, field)`, for a field that loses the focus: whether a press on its list
 * took it. A press that the browser hit elsewhere than where the list is shown (the list
 * opened under a still pointer) is sent on to the option by the renderer, which takes the
 * focus from the field first: the list must stay for the click, and the field has the focus back.
 */
export function listenPicks(stage, selector, pick, canvasOption) {
  const optionOf = (e) => e.target.closest?.(`${selector} [role=option]`);
  let press = null;
  let at = null;
  stage.listen('pointerdown', (e) => {
    const [x, y] = stage.pointOf(e);
    at = { x, y };
  }, { capture: true });
  // The renderer sends its click while the release is handled.
  stage.listenGlobal('pointerup', () => setTimeout(() => (at = null)), { capture: true });
  stage.listenGlobal('pointercancel', () => (at = null), { capture: true });
  stage.listen('pointerdown', (e) => {
    press = null;
    // A press that is already prevented was sent elsewhere by an effect.
    const here = !e.defaultPrevented || keptFocus.has(e);
    const hit = e.isPrimary && e.button === 0 && optionOf(e);
    let option = here && hit;
    if (canvasOption && here && e.isPrimary && e.button === 0 && e.target.localName === 'canvas') {
      option = canvasOption(e);
      if (option) e.preventDefault();
    }
    if (option || hit) press = { option: option || hit, clientX: e.clientX, clientY: e.clientY, sent: !option };
    if (!e.target.closest?.(selector) || !stage.source.contains(e.target)) return;
    if (here) keptFocus.add(e);
    e.preventDefault();
  });
  // iPad Safari can send a compatibility mousedown after touchend even when
  // pointerdown was cancelled. Its default focus change closes the list before click.
  stage.listen('mousedown', (e) => {
    if (e.button === 0 && optionOf(e)) e.preventDefault();
  });
  stage.listen('pointercancel', () => (press = null));
  // The click of a press that was sent on has the place it was sent to: its travel is known here.
  stage.listen('pointerup', (e) => {
    if (press?.sent && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > PICK_SLOP) press = null;
  }, { capture: true });
  stage.listen('click', (e) => {
    const held = press;
    press = null;
    const option = optionOf(e);
    if (option) pick(option);
    else if (!held?.option.isConnected || !e.detail) return;
    // Sent to another control, it is that one's; sent to what is around the list, it is the option's.
    else if (held.sent ? e.target.contains(held.option) : Math.hypot(e.clientX - held.clientX, e.clientY - held.clientY) <= PICK_SLOP) pick(held.option);
    else return;
    onePress(e, held ?? e);
  });
  return (list, field) => {
    if (!at || list.hidden || list.closest('loom-stage') !== stage) return false;
    const point = stage.mapPoint(at);
    const [x, y, width, height] = stage.rectOf(list);
    if (!point || point.x < x || point.y < y || point.x > x + width || point.y > y + height) return false;
    queueMicrotask(() => {
      if (field.isConnected) field.focus({ preventScroll: true });
    });
    return true;
  };
}
