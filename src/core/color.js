const LIGHT = '#7ff0ff'; // --loom-holo, where no skin sets it
const known = new Map(); // a colour as it is written -> its numbers
let pixel;

/** #rgb, #rrggbb and rgb(), as most are written: the first canvas of a page costs a phone a frame. */
function plain(text) {
  const hex = text.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) return (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)).map((c) => parseInt(c, 16) / 255);
  return text.match(/^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/)?.slice(1).map((n) => Math.min(n / 255, 1));
}

/**
 * Any CSS colour as three numbers in 0..1. `var(--name)` is read on `el`, and without a value it is
 * the light of the skin there. Nothing is added to the page for it: a probe inside a stage would
 * have it draw the page again.
 */
export function rgbOf(value, el) {
  let text = String(value || 'var(--loom-holo)').trim();
  const variable = text.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/);
  if (variable) text = getComputedStyle(el).getPropertyValue(variable[1]).trim() || variable[2] || LIGHT;
  let rgb = known.get(text) ?? plain(text);
  if (!rgb) {
    pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    pixel.fillStyle = LIGHT; // what is no colour changes nothing
    pixel.fillStyle = text;
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillRect(0, 0, 1, 1);
    rgb = [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n / 255);
    if (known.size > 200) known.clear();
    known.set(text, rgb);
  }
  return rgb;
}
