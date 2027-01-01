/** Where an element is seen in the window; null when it is not there, or not in sight. */
export function placeOf(el) {
  if (!el.isConnected || !(el.checkVisibility?.({ visibilityProperty: true }) ?? true)) return null;
  const stage = el.closest('loom-stage');
  let rect;
  if (stage?.gpu && stage.source.contains(el)) {
    const [x, y, w, h] = stage._placeOf(el);
    const [left, top] = stage.pointOf({ clientX: 0, clientY: 0 });
    rect = [x - left, y - top, w, h];
  } else {
    const { left, top, width, height } = el.getBoundingClientRect();
    rect = [left, top, width, height];
  }
  const { innerWidth, innerHeight } = el.ownerDocument.defaultView;
  const seen = Math.min(rect[2], rect[3]) > 0 && rect[0] < innerWidth && rect[1] < innerHeight && rect[0] + rect[2] > 0 && rect[1] + rect[3] > 0;
  return seen ? rect : null;
}

/** The corners of an element, [px, part of its shorter side], for a light that keeps to its shape. A ring is round. */
export function cornersOf(el) {
  if (el.matches('[vessel][ring]')) return [0, 0.5];
  const [, size, unit] = getComputedStyle(el).borderTopLeftRadius.match(/^([\d.]+)(px|%)/) ?? [];
  return unit === '%' ? [0, size / 100] : [Number(size) || 0, 0];
}
