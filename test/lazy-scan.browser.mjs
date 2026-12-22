// The boot sweep, here of a lazy stage. Until a stage starts, its content is plain HTML on the
// page. A lazy stage starts within three screens of the view: out of sight even while the page
// scrolls, on screen once scrolling pauses. When it starts before it is seen, the line waits,
// drawing nothing, and crosses the stage as it comes in, however fast the page scrolls toward
// it. When it starts in view, the line passes over its content and never hides it. A stage in
// view for longer than half a second before it could start (a jump into view, then a scroll that
// never paused) starts without a line, since a line then would come late; seen only in passing,
// it keeps the line for the next time it comes in.
//   node test/lazy-scan.browser.mjs            both paths
//   node test/lazy-scan.browser.mjs --native   only Chrome's own HTML-in-Canvas
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const frames = (page, ms) => page.evaluate(async (ms) => {
  const canvas = document.querySelector('#lazy canvas');
  if (!canvas) return 0;
  let n = 0;
  const count = () => n++;
  canvas.addEventListener('effectframe', count);
  await new Promise((r) => setTimeout(r, ms));
  canvas.removeEventListener('effectframe', count);
  return n;
}, ms);

async function fresh(browser) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}test/fixtures/startup.html`);
  await page.evaluate(() => document.querySelector('#eager').ready);
  return { page, errors };
}

async function inView(browser, path) {
  const { page, errors } = await fresh(browser);
  try {
    // The button's light pixels, sampled from screenshots while the stage starts.
    await page.evaluate(() => document.querySelector('#lazy').scrollIntoView({ block: 'center' }));
    const box = await page.locator('#b2').boundingBox();
    const samples = [];
    const states = [];
    const until = Date.now() + 3000;
    let started = 0;
    while (Date.now() < until) {
      const png = await page.screenshot({ clip: box, scale: 'css' });
      samples.push(await page.evaluate(async ([data, w, h]) => {
        const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
        const ctx = new OffscreenCanvas(w, h).getContext('2d');
        ctx.drawImage(image, 0, 0);
        const d = ctx.getImageData(0, 0, w, h).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 360) n++;
        return n;
      }, [png.toString('base64'), Math.round(box.width), Math.round(box.height)]));
      const state = await page.evaluate(() => document.querySelector('#lazy').dataset.renderer);
      states.push(state);
      if (!started && state === 'webgpu') started = samples.length;
      if (started && samples.length - started > 12) break;
    }
    assert.ok(started, 'the lazy stage starts');
    // The label is on screen from the first sample to the last: the line never blanks it.
    // (One sample may fall in the hand-off from the page to the canvas, before the first frame:
    // a few milliseconds that a loaded machine can stretch. Not two in a row.)
    const top = Math.max(...samples);
    const dark = samples.map((n) => n <= top * 0.4);
    assert.ok(top > 20 && dark.filter(Boolean).length <= 1 && !dark.some((d, i) => d && dark[i + 1]),
      JSON.stringify(samples.map((n, i) => `${n}:${states[i]}`)));
    assert.deepEqual(errors, []);
    console.log('ok', path, 'in view', samples.length, 'samples');
  } finally { await page.close(); }
}

async function ahead(browser, path) {
  const { page, errors } = await fresh(browser);
  try {
    // 120 px below the viewport: near enough to start, not seen.
    await page.evaluate(() => {
      const r = document.querySelector('#lazy').getBoundingClientRect();
      window.scrollBy(0, r.top + scrollY - innerHeight - 120 - scrollY);
    });
    await page.waitForFunction(() => document.querySelector('#lazy').dataset.renderer === 'webgpu', null, { timeout: 20000 });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.querySelector('#lazy').getBoundingClientRect().top > innerHeight), true);
    // Out of view the line waits without drawing.
    assert.equal(await frames(page, 500), 0, 'no frames while the line waits');
    await page.evaluate(() => document.querySelector('#lazy').scrollIntoView({ block: 'center' }));
    // In view the line crosses the stage (760 ms in Holo), then the stage rests again.
    const crossing = await frames(page, 600);
    assert.ok(crossing > 8, `frames while the line crosses: ${crossing}`);
    await page.waitForTimeout(800);
    assert.equal(await frames(page, 500), 0, 'at rest after the line');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'ahead of view', crossing, 'frames');
  } finally { await page.close(); }
}

// Scrolls the page a step every 40 ms, which never lets it settle: down by `by` until the stage
// comes into view (until 'seen'), or to and fro by `by` for `until` milliseconds.
const scrolling = (page, by, until) => page.evaluate(([by, until]) => new Promise((resolve) => {
  const stage = document.querySelector('#lazy');
  const inView = () => {
    const r = stage.getBoundingClientRect();
    return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= Math.min(r.height, innerHeight) * 0.3;
  };
  const began = performance.now();
  let seen = false;
  let flip = 1;
  const timer = setInterval(() => {
    seen ||= inView();
    const elapsed = performance.now() - began;
    if ((until === 'seen' ? seen : elapsed > until) || elapsed > 8000) {
      clearInterval(timer);
      resolve({ renderer: stage.dataset.renderer, seen });
      return;
    }
    window.scrollBy(0, until === 'seen' ? by : (flip = -flip) * by);
  }, 40);
}), [by, until]);

async function flick(browser, path) {
  const { page, errors } = await fresh(browser);
  try {
    // From the top, toward the stage without a pause, 1.5 px a millisecond: it starts out of
    // sight on the way, and its line crosses it as it comes in.
    assert.equal(await page.evaluate(() => document.querySelector('#lazy').dataset.renderer), 'dom');
    const atEntry = await scrolling(page, 60, 'seen');
    assert.deepEqual(atEntry, { renderer: 'webgpu', seen: true }, 'ready before it comes into view');
    const crossing = await frames(page, 600);
    assert.ok(crossing > 8, `frames while the line crosses: ${crossing}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'flick', crossing, 'frames');
  } finally { await page.close(); }
}

async function late(browser, path) {
  const { page, errors } = await fresh(browser);
  try {
    // A jump into view, then a scroll that keeps going for a second with the stage in view.
    await page.evaluate(() => document.querySelector('#lazy').scrollIntoView({ block: 'center' }));
    const scrolled = await scrolling(page, 20, 1000);
    assert.equal(scrolled.renderer, 'dom', 'still plain HTML while scrolling');
    // Paused: it starts, without a line.
    await page.waitForFunction(() => document.querySelector('#lazy').dataset.renderer === 'webgpu', null, { timeout: 20000 });
    await page.waitForTimeout(150);
    const after = await frames(page, 600);
    assert.ok(after <= 2, `frames after a late start: ${after}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'late', after, 'frames');
  } finally { await page.close(); }
}

async function passing(browser, path) {
  const { page, errors } = await fresh(browser);
  try {
    // Seen as HTML for a second, then out of view while the page keeps scrolling: it starts out
    // of sight, and its line crosses it when it comes back.
    await page.evaluate(() => document.querySelector('#lazy').scrollIntoView({ block: 'center' }));
    assert.equal((await scrolling(page, 20, 1000)).renderer, 'dom');
    await page.evaluate(() => window.scrollBy(0, -innerHeight * 1.5));
    const away = await scrolling(page, 20, 600);
    assert.deepEqual(away, { renderer: 'webgpu', seen: false }, 'started out of sight');
    await page.evaluate(() => document.querySelector('#lazy').scrollIntoView({ block: 'center' }));
    const crossing = await frames(page, 600);
    assert.ok(crossing > 8, `frames while the line crosses: ${crossing}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'passing', crossing, 'frames');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await inView(browser, path);
      await ahead(browser, path);
      await flick(browser, path);
      await late(browser, path);
      await passing(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
