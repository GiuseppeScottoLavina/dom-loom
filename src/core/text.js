// Text fields do not say where their letters are: the same text is laid out in the page, unseen.

/** The style that decides how wide a text is. */
export const LETTERS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontKerning', 'fontVariantNumeric', 'fontFeatureSettings',
  'fontVariationSettings', 'fontOpticalSizing', 'letterSpacing', 'wordSpacing', 'textTransform', 'textRendering'];
/** With where its lines break and stand. */
const LINES = [...LETTERS, 'lineHeight', 'whiteSpace', 'textWrapStyle', 'wordBreak', 'overflowWrap', 'lineBreak', 'hyphens', 'tabSize', 'textAlign', 'textIndent', 'direction'];

/** An element with the letters of a field, to measure them; the caller puts it in the page and takes it away. */
export function copyOf(el, css, names = LETTERS) {
  const probe = el.ownerDocument.createElement('span');
  probe.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; visibility: hidden; white-space: pre; pointer-events: none;';
  for (const name of names) if (css[name]) probe.style[name] = css[name];
  return probe;
}

/**
 * As many dots as a password, and not the password. A browser draws one for each unit of the text,
 * or one for each character that people see: an "e" with accents is of as many units as wanted, and one character.
 */
const veiled = (text) => [...new Intl.Segmenter().segment(text)].map(({ segment }) => 'e'.padEnd(segment.length, '\u0301')).join('');

/**
 * The text of a field as it is laid out: broken over lines in a `<textarea>`, dots in a password.
 * The copy stays in the page between a key and the next: in Safari an element that comes and goes
 * costs more than its text. `drop()` takes it away.
 */
export class Lines {
  #el = null;
  #host = null;
  #probe = null;
  #look = '';

  /** Lays out the text the field has now. */
  read(el) {
    const css = getComputedStyle(el);
    const px = (name) => parseFloat(css[name]) || 0;
    const many = el.matches('textarea');
    const sides = px('paddingLeft') + px('paddingRight');
    // Firefox counts the padding of an input in its client box's place, and not in its width.
    this.left = (many ? el.clientLeft : px('borderLeftWidth')) + px('paddingLeft');
    this.top = (many ? el.clientTop : px('borderTopWidth')) + px('paddingTop');
    this.size = px('fontSize');
    // The client width is without the scroll bar, or the buttons of a number: they take room from the text.
    const width = `${many ? el.clientWidth - sides : Math.min(el.clientWidth, el.offsetWidth - sides - px('borderLeftWidth') - px('borderRightWidth'))}px`;
    let veil = css.webkitTextSecurity;
    if (!veil || veil === 'none') veil = el.type === 'password' ? 'disc' : '';
    const look = `${width} ${LINES.map((name) => css[name])}`;
    if (this.#el !== el || this.#look !== look || !this.#probe.isConnected) {
      this.drop();
      this.#el = el;
      this.#look = look;
      this.#probe = copyOf(el, css, LINES);
      Object.assign(this.#probe.style, { display: 'block', width, contain: 'layout style' });
      if (!many) this.#probe.style.whiteSpace = 'pre';
      this.#probe.append('');
      // In a closed root: what records the page for its owners, and hides its fields, does not find their text here.
      this.#host = el.ownerDocument.createElement('span');
      this.#host.ariaHidden = 'true';
      this.#host.style.cssText = 'all: initial; position: fixed; top: 0; left: 0;';
      this.#host.attachShadow({ mode: 'closed' }).append(this.#probe);
      el.ownerDocument.documentElement.append(this.#host);
    }
    this.#probe.style.webkitTextSecurity = veil;
    this.#probe.firstChild.data = veil ? veiled(el.value) : el.value;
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
    this.#host?.remove();
    this.#el = this.#host = this.#probe = null;
  }
}
