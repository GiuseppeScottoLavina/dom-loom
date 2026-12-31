// A stepped number turns over like a counter, in every browser there is: the columns that move are
// those of the digits that change, where the browser has put them, and at rest nothing is left.
//   node test/drum.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { server, url } = await startServer();
let passed = 0;
const failures = [];

/**
 * In the page: steps the field, and says which columns of px of it are not the same before and
 * after (`text`), and which moved in the frames between (`moved`, each with how many frames).
 */
async function turn({ id, times = [0] }) {
  const input = document.getElementById(id);
  const button = document.querySelector(`[aria-controls=${id}]`);
  const canvas = document.querySelector('loom-stage canvas');
  const c = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d', { willReadFrequently: true });
  const box = input.getBoundingClientRect();
  const stage = canvas.getBoundingClientRect();
  const k = canvas.width / stage.width;
  const area = [(box.left - stage.left) * k, (box.top - stage.top + 1) * k, box.width * k, (box.height - 3) * k].map(Math.round);
  const read = () => {
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(canvas, 0, 0);
    return c.getImageData(...area).data;
  };
  const columns = (a, b) => {
    const [, , w, h] = area;
    const seen = [];
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
      const i = 4 * (y * w + x);
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) { seen.push(x / k); break; }
    }
    return seen;
  };
  const frames = [];
  const frame = () => new Promise((resolve) => {
    canvas.addEventListener('effectframe', () => resolve(read()), { once: true });
    document.querySelector('loom-stage').wake();
  });
  const before = await frame();
  const onFrame = () => frames.push(read());
  canvas.addEventListener('effectframe', onFrame);
  let last = 0;
  for (const t of times) {
    if (t > last) await new Promise((resolve) => setTimeout(resolve, t - last));
    last = t;
    button.click();
  }
  await new Promise((resolve) => setTimeout(resolve, 1300));
  canvas.removeEventListener('effectframe', onFrame);
  const after = await frame();
  const moved = new Map();
  for (const f of frames) for (const x of columns(before, f)) moved.set(x, (moved.get(x) ?? 0) + 1);
  const xs = [...moved.keys()].sort((a, b) => a - b);
  const text = columns(before, after);
  return { value: input.value, frames: frames.length, moved: xs, text, last: frames.length ? columns(frames.at(-1), after) : [], font: parseFloat(getComputedStyle(input).fontSize) };
}
const span = (xs) => [xs[0], xs.at(-1)];

async function run(name) {
  const browser = await openBrowser(name, { width: 900, height: 600 });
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
  try {
    await browser.goto(`${url}test/fixtures/drum.html`);
    assert.equal(await browser.eval(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('loom-stage').ready;
    }), 'webgpu');
    await sleep(1500);

    /** The wheel of one digit, `width` px, holds what changed of its text, about in its middle. */
    const one = (r, width) => {
      assert.ok(r.frames >= 5, `frames drawn: ${r.frames}`);
      const [from, to] = span(r.moved);
      const [a, b] = span(r.text);
      assert.ok(from <= a + 1 && to >= b - 1, `the digit is inside its wheel: ${a}..${b} in ${from}..${to}`);
      assert.ok(to - from <= width + 2, `nothing else moves: ${from}..${to}, a digit is ${width} px wide`);
      assert.deepEqual(r.last, [], 'the last frame is the page as it is');
    };
    const digit = (id) => browser.eval((id) => {
      const input = document.getElementById(id);
      const css = getComputedStyle(input);
      const span = document.createElement('span');
      span.style.cssText = `position: absolute; font: ${css.fontWeight} ${css.fontSize} ${css.fontFamily}; letter-spacing: ${css.letterSpacing}; font-variant-numeric: ${css.fontVariantNumeric}`;
      span.textContent = '0';
      document.body.append(span);
      const { width } = span.getBoundingClientRect();
      span.remove();
      return width;
    }, id);

    await check('one digit turns, in a centred field', async () => one(await browser.eval(turn, { id: 'centre' }), await digit('centre')));
    await check('three digits turn with the carry, and the first stands still', async () => {
      const r = await browser.eval(turn, { id: 'centre' });
      const width = await digit('centre');
      assert.equal(r.value, '1300');
      const [from, to] = span(r.moved);
      assert.ok(to - from > 2.2 * width && to - from <= 3 * width + 2, `${from}..${to}, a digit is ${width} px wide`);
      assert.deepEqual(r.last, []);
    });
    await check('one digit turns, in a field aligned to the right', async () => one(await browser.eval(turn, { id: 'right' }), await digit('right')));
    await check('digits of different widths turn as far as they reach', async () => {
      const r = await browser.eval(turn, { id: 'left' });
      assert.equal(r.value, '2111');
      const [from, to] = span(r.moved);
      const [a, b] = span(r.text);
      assert.ok(from <= a + 1 && to >= b - 1 && to - from < r.font, `${a}..${b} in ${from}..${to}`);
      assert.deepEqual(r.last, []);
    });
    await check('quick steps end on the last number, and at the end of the range only the last digit gives', async () => {
      const quick = await browser.eval(turn, { id: 'right', times: [0, 60, 120, 180, 240] });
      assert.equal(quick.value, '424');
      assert.deepEqual(quick.last, []);
      const end = await browser.eval(turn, { id: 'centre', times: [0, 700] });
      assert.equal(end.value, '1301');
      const [from, to] = span(end.moved);
      assert.ok(to - from <= await digit('centre') + 2, `${from}..${to}`);
      assert.deepEqual(end.last, []);
    });
    await check('a text field that the page steps by itself turns too (stage.roll), and says whether it has changed', async () => {
      const width = await digit('own');
      const rolled = () => browser.eval(() => window.rolled);
      const step = await browser.eval(turn, { id: 'own' });
      assert.deepEqual([step.value, await rolled()], ['1,49', true]);
      one(step, width);
      const end = await browser.eval(turn, { id: 'own' });
      assert.deepEqual([end.value, await rolled()], ['1,50', true]);
      const limit = await browser.eval(turn, { id: 'own' });
      assert.deepEqual([limit.value, await rolled()], ['1,50', false]);
      const [from, to] = span(limit.moved);
      assert.ok(limit.frames >= 5 && to - from <= width + 2, `at the limit ${limit.frames} frames, ${from}..${to}`);
      assert.deepEqual(limit.last, []);
    });
  } finally {
    await browser.close();
  }
}

try {
  for (const name of names) await run(name);
} finally {
  await server.close();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
