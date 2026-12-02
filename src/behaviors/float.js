// A list that has no room in its stage (a select's, a combobox's) opens over the page: in a
// popover in the top layer, with an overlay stage of its own, anchored to its field.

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
