// keystroke="glitch" in a field of many lines, and in the middle of a number: the light is on the
// letter that has been typed, where each browser has put it, wrapped and scrolled as it is.
//   node test/typed.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { server, url } = await startServer();
let passed = 0;
const failures = [];

/** In the page: the field at rest, and what is drawn on it from now on. */
async function begin({ id, at }) {
  const el = document.getElementById(id);
  const stage = document.querySelector('loom-stage');
  el.focus();
  if (at != null) el.setSelectionRange(at, at);
  else if (el.type === 'textarea') el.setSelectionRange(el.value.length, el.value.length);
  // A field scrolls to its caret when a key is pressed, not when a script moves it.
  if (at == null && el.type === 'textarea') { el.scrollTop = 1e5; el.scrollLeft = 1e5; }
  await new Promise((resolve) => setTimeout(resolve, 1300));
  const canvas = stage.querySelector('canvas');
  const c = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d', { willReadFrequently: true });
  const from = canvas.getBoundingClientRect();
  const k = canvas.width / from.width;
  window.read = async () => {
    await new Promise((resolve) => { canvas.addEventListener('effectframe', resolve, { once: true }); stage.wake(); });
    const box = el.getBoundingClientRect();
    // Not the focus line at the bottom.
    const area = [box.left - from.left + 3, box.top - from.top + 3, box.width - 6, box.height - 10].map((v) => Math.round(v * k));
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(canvas, 0, 0);
    return { area, k, data: c.getImageData(...area).data, box };
  };
  window.marks = [];
  window.lines = [];
  const draw = (window.draw ??= stage.draw);
  stage.draw = function (name, scene, state) {
    if (name === 'keystroke') {
      window.marks.push(state.marks.map((m) => ({ ...m, x: m.x - state.rect[0], y: m.y - state.rect[1] })));
      window.lines.push(state.lines);
    }
    return draw.call(this, name, scene, state);
  };
  window.before = await window.read();
  window.marks = [];
}

/** In the page, once the letter has settled: where the field is not as it was, and the first marks drawn. */
async function end({ id }) {
  await new Promise((resolve) => setTimeout(resolve, 1300));
  const { before } = window;
  const after = await window.read();
  const [ax, ay, w, h] = after.area;
  let box = null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    if (Math.abs(before.data[i] - after.data[i]) + Math.abs(before.data[i + 1] - after.data[i + 1]) + Math.abs(before.data[i + 2] - after.data[i + 2]) < 90) continue;
    box ??= [x, y, x, y];
    box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
  }
  const place = document.querySelector('loom-stage canvas').getBoundingClientRect();
  const off = [ax / after.k - (after.box.left - place.left), ay / after.k - (after.box.top - place.top)];
  const el = document.getElementById(id);
  return {
    value: el.value, first: window.marks[0] ?? null, last: window.marks.at(-1) ?? null, lines: window.lines.at(-1),
    seen: box && [box[0] / after.k + off[0], box[1] / after.k + off[1], (box[2] + 1) / after.k + off[0], (box[3] + 1) / after.k + off[1]],
    scroll: [el.scrollLeft, el.scrollTop],
  };
}

async function run(name) {
  const browser = await openBrowser(name, { width: 900, height: 620 });
  const check = async (what, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS ${name}: ${what}`);
    } catch (error) {
      failures.push(what);
      console.log(`FAIL ${name}: ${what}\n     ${error.message}`);
    }
  };
  const type = async (id, keys, at, set) => {
    if (set) await browser.eval(([id, { value, ...style }]) => {
      const el = document.getElementById(id);
      Object.assign(el.style, style);
      if (value) el.value = value;
    }, [id, set]);
    await browser.eval(begin, { id, at });
    for (const key of [keys].flat()) await browser.press(key);
    return browser.eval(end, { id });
  };
  /** The letter is inside its mark, which is no wider than a letter, and on its line. Where the text before (or after) it moves too, only its right (or left) side tells. */
  const on = (r, { left = true, right = true } = {}) => {
    assert.ok(r.first, 'a mark is drawn');
    const mark = r.first.at(-1);
    const says = JSON.stringify({ mark, seen: r.seen, scroll: r.scroll });
    assert.ok(r.seen, `the letter is seen: ${says}`);
    assert.ok(mark.width < mark.size * 1.3, `one letter: ${says}`);
    if (left) assert.ok(Math.abs(r.seen[0] - mark.x) < 4.5, `its left: ${says}`);
    if (right) assert.ok(Math.abs(r.seen[2] - mark.x - mark.width) < 4.5, `its right: ${says}`);
    assert.ok(r.seen[1] > mark.y - mark.size * 0.75 && r.seen[3] < mark.y + mark.size * 0.75, `its line: ${says}`);
  };
  try {
    await browser.goto(`${url}test/fixtures/typed.html`);
    assert.equal(await browser.eval(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('loom-stage').ready;
    }), 'webgpu');
    await sleep(1200);

    await check('at the end of a text that wraps', async () => {
      const r = await type('notes', 'm');
      assert.ok(r.value.endsWith('somem'));
      assert.equal(r.lines, true);
      on(r);
    });
    await check('in the centre, in capitals, with letters set apart', async () => on(await type('centre', 'n'), { left: false }));
    await check('in the centre of a field of one line', async () => {
      const r = await type('catch', 'm', 6);
      assert.equal(r.value, 'Winterm');
      assert.equal(r.lines, false);
      on(r, { left: false });
    });
    await check('on the dot of a password, not where its letter would be', async () => {
      const r = await type('secret', 'm', 6);
      assert.equal(r.value, 'Winterm');
      on(r);
    });
    // Safari has a dot of its own for the system's font, and Firefox a font size for it that a canvas has not.
    await check('on the dot of a password in the font of the system', async () => on(await type('secret', 'm', 12, { value: 'Winter Heron', fontFamily: 'system-ui' })));
    await check('after an emoji in a password: one dot in Chrome, one for each of its parts in the others', async () => on(await type('secret', 'm', 18, { value: 'Win👍🏽ter👨‍👩‍👧' })));
    await check('the copy of a password that is measured is not the password, and a script does not find it', async () => {
      const found = await browser.eval(() => {
        const copies = [...document.documentElement.children].filter((el) => el.localName === 'span');
        return { copies: copies.length, open: copies.some((el) => el.shadowRoot), text: copies.map((el) => el.textContent).join('') };
      });
      assert.deepEqual(found, { copies: 1, open: false, text: '' });
    });
    await check('in a field of one line, in the font of the system', async () => on(await type('catch', 'm', 16, { value: 'Winter Heron Ltd', fontFamily: 'system-ui', textAlign: 'left' })));
    await check('at the end of a text longer than its field of one line, which has scrolled', async () => {
      // The first letter scrolls it. (Where its text ends is for the browser to say: with a password in the page, Safari keeps room for a button there.)
      await type('catch', 'm', 61, { value: 'A name that is longer than its field, so that it scrolls away' });
      const r = await type('catch', 'w', 62);
      assert.ok(r.scroll[0] > 20, `${r.scroll}`);
      on(r, { left: false });
    });
    await check('in a long word broken over lines, in a field that has scrolled', async () => {
      const r = await type('long', 'x');
      assert.ok(r.scroll[1] > 20, `${r.scroll}`);
      on(r);
    });
    await check('in a field that does not wrap, scrolled sideways', async () => {
      const r = await type('off', 'm');
      assert.ok(r.scroll[0] > 20, `${r.scroll}`);
      // The text has gone left by a letter: all of it is not as it was.
      on(r, { left: false });
    });
    await check('from right to left', async () => on(await type('rtl', '5')));
    await check('in the middle of a line, with the first one moved in', async () => on(await type('middle', 'w', 62), { right: false }));
    await check('in the middle of a number, which does not say where its caret is', async () => {
      await browser.eval(begin, { id: 'dose' });
      await browser.eval(() => {
        const el = document.querySelector('#dose');
        el.type = 'text';
        el.setSelectionRange(2, 2);
        el.type = 'number';
      });
      await browser.press('9');
      const r = await browser.eval(end, { id: 'dose' });
      const at = r.value.indexOf('9');
      if (at === 4) return console.log(`     (${name} puts the caret of a number at its end)`);
      // Aligned to the right: the digits before it have moved, those after it have not.
      on(r, { left: false });
    });
    await check('a new line and a field without the attribute light nothing', async () => {
      assert.equal((await type('notes', 'Enter')).first, null);
      assert.equal((await type('plain', 'm')).first, null);
    });
    await check('a word that goes to the next line takes its letters with it', async () => {
      const r = await type('notes', [' ', ...'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww', 'm']);
      const all = await browser.eval(() => window.marks.filter((m) => m.length > 1).map((m) => ({ ys: m.map((o) => o.y), xs: m.map((o) => o.x) })));
      // In each frame the marks of one line stand one after the other.
      for (const { xs, ys } of all) {
        for (let i = 1; i < xs.length; i++) assert.ok(ys[i] > ys[i - 1] + 1 || (Math.abs(ys[i] - ys[i - 1]) < 1 && xs[i] > xs[i - 1]), JSON.stringify({ xs, ys }));
      }
      assert.ok(r.first);
    });
    await check('the copy of the text goes with the focus', async () => {
      assert.equal(await browser.eval(() => document.querySelectorAll('html > span').length), 1);
      // A window behind another one (Firefox) has no focus to lose.
      await browser.eval(() => (document.hasFocus() ? document.activeElement.blur()
        : document.activeElement.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))));
      assert.equal(await browser.eval(() => document.querySelectorAll('html > span').length), 0);
    });
  } finally { await browser.close(); }
}

try {
  for (const name of names) await run(name);
} finally { await server.close(); }
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
