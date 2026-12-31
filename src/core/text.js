// Text fields do not say where their letters are: the same text is laid out in the page, unseen.

/** The style that decides how wide a text is. */
export const LETTERS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontKerning', 'fontVariantNumeric', 'fontFeatureSettings',
  'fontVariationSettings', 'fontOpticalSizing', 'letterSpacing', 'wordSpacing', 'textTransform', 'textRendering'];
/** And where its lines break and stand. */
const LINES = ['lineHeight', 'whiteSpace', 'textWrapStyle', 'wordBreak', 'overflowWrap', 'lineBreak', 'hyphens', 'tabSize', 'textAlign', 'textIndent', 'direction'];

/** An element with the letters of a field, to measure them; the caller puts it in the page and takes it away. */
export function copyOf(el, css, names = LETTERS) {
  const probe = el.ownerDocument.createElement('span');
  probe.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; visibility: hidden; white-space: pre; pointer-events: none;';
  for (const name of names) if (css[name]) probe.style[name] = css[name];
  return probe;
}

/**
 * The text of a `<textarea>` as its lines are broken. The copy stays in the page between a key and
 * the next: in Safari an element that comes and goes costs more than its text. `drop()` takes it away.
 */
export class Lines {
  #el = null;
  #probe = null;
  #width = '';

  /** Lays out the text the field has now. */
  read(el) {
    const css = getComputedStyle(el);
    const px = (name) => parseFloat(css[name]) || 0;
    this.left = el.clientLeft + px('paddingLeft');
    this.top = el.clientTop + px('paddingTop');
    this.size = px('fontSize');
    // Without the scroll bar, which takes its room from the text.
    const width = `${el.clientWidth - px('paddingLeft') - px('paddingRight')}px`;
    if (this.#el !== el || this.#width !== width || !this.#probe.isConnected) {
      this.drop();
      this.#el = el;
      this.#width = width;
      this.#probe = copyOf(el, css, [...LETTERS, ...LINES]);
      Object.assign(this.#probe.style, { display: 'block', width, contain: 'layout style' });
      this.#probe.ariaHidden = 'true';
      this.#probe.append('');
      el.ownerDocument.documentElement.append(this.#probe);
    }
    this.#probe.firstChild.data = el.value;
    this.#from = this.#probe.getBoundingClientRect();
  }
  #from = null;

  /** Where some characters are, one rect for each line they are on, from the field's top left corner before it scrolls. */
  rects(start, end) {
    const range = this.#probe.ownerDocument.createRange();
    range.setStart(this.#probe.firstChild, start);
    range.setEnd(this.#probe.firstChild, end);
    return [...range.getClientRects()].filter((r) => r.width > 0)
      .map((r) => ({ x: this.left + r.left - this.#from.left, y: this.top + r.top + r.height / 2 - this.#from.top, width: r.width, size: this.size }));
  }

  drop() {
    this.#probe?.remove();
    this.#el = this.#probe = null;
  }
}
