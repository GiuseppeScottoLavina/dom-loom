// Emissive on the demo's Ping squad (Comms): a press lights the button like a lamp set on the
// panel. Labels near it catch the light on their edges; the rings, farther away, do not change.
// Pressed again and again, the lamp stays lit and never drops; then it dies down and goes.
// With reduced motion nothing lights. flare() lights any element from a script, in its own colour.
//   node test/effects-emissive.browser.mjs            both paths
//   node test/effects-emissive.browser.mjs --native   only Chrome's own HTML-in-Canvas
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function open(browser, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#demo-loader', { state: 'detached' });
  await page.evaluate(() => document.querySelector('#comms').scrollIntoView({ block: 'center' }));
  await page.evaluate(() => document.querySelector('#comms').ready);
  await page.waitForTimeout(1500);
  return { page, errors };
}

/** The mean luminance of an element's box on screen. */
const luma = async (page, selector) => {
  const clip = await page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, selector);
  const png = await page.screenshot({ clip });
  return page.evaluate(async ([data, w, h]) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return sum / (d.length / 4);
  }, [png.toString('base64'), Math.round(clip.width), Math.round(clip.height)]);
};

const lamps = (page) => page.evaluate(() => document.querySelector('#comms').behavior('materials').pings.map((g) => g.level));

async function lamp(browser, path) {
  const { page, errors } = await open(browser);
  try {
    const card = await luma(page, '#intercept');
    const ring = await luma(page, '#signal');
    await page.evaluate(() => document.querySelector('#ping').click());
    await page.waitForFunction(() => document.querySelector('#comms').behavior('materials').pings[0]?.level === 1);
    const lit = await luma(page, '#intercept');
    const ringLit = await luma(page, '#signal');
    assert.ok(lit > card + 4, `the card near the button catches the light: ${card} -> ${lit}`);
    assert.ok(Math.abs(ringLit - ring) < 2.5, `the ring farther away stays as it was: ${ring} -> ${ringLit}`);
    // It dies down and goes.
    await page.waitForFunction(() => !document.querySelector('#comms').behavior('materials').pings.length, null, { timeout: 4000 });
    await page.waitForTimeout(100);
    assert.ok(Math.abs(await luma(page, '#intercept') - card) < 1.5, 'the card is as it was');
    // Pressed again and again: one lamp, and once lit it never drops between presses.
    const levels = await page.evaluate(async () => {
      const behavior = document.querySelector('#comms').behavior('materials');
      const button = document.querySelector('#ping');
      const seen = [];
      let on = true;
      const watch = () => {
        seen.push(behavior.pings.map((g) => g.level));
        if (on) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      for (let i = 0; i < 8; i++) {
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 90));
      }
      on = false;
      return seen;
    });
    assert.ok(levels.every((l) => l.length <= 1), 'one lamp for the button');
    const flat = levels.map((l) => l[0] ?? 0);
    const from = flat.indexOf(1);
    assert.ok(from >= 0, 'the lamp lights');
    assert.ok(Math.min(...flat.slice(from)) > 0.7, `it never drops while pressed: ${Math.min(...flat.slice(from))}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'lamp', card.toFixed(1), '->', lit.toFixed(1), 'ring', ring.toFixed(1), '->', ringLit.toFixed(1));
  } finally { await page.close(); }
}

const flares = (page, selector, color) => page.evaluate(async ([s, c]) => {
  const { flare } = await import('/src/components/material.js');
  return flare(document.querySelector(s), c ? { color: c } : undefined);
}, [selector, color]);

/** A script lights a button that no click lights, once its work is done. */
async function script(browser, path) {
  const { page, errors } = await open(browser);
  try {
    await page.evaluate(() => {
      const done = document.querySelector('#ping').cloneNode();
      done.id = 'done';
      done.textContent = 'Done';
      done.removeAttribute('emissive');
      done.disabled = true;
      document.querySelector('#ping').replaceWith(done);
    });
    await page.waitForTimeout(300);
    const card = await luma(page, '#intercept');
    await page.evaluate(() => { document.querySelector('#done').disabled = false; document.querySelector('#done').click(); });
    assert.deepEqual(await lamps(page), [], 'a click does not light it');
    assert.equal(await flares(page, '#done', '#ff8a3d'), true);
    await page.waitForFunction(() => document.querySelector('#comms').behavior('materials').pings[0]?.level === 1);
    const lit = await luma(page, '#intercept');
    assert.ok(lit > card + 4, `the card near it catches the light: ${card} -> ${lit}`);
    assert.deepEqual(await page.evaluate(() => document.querySelector('#comms').behavior('materials').pings[0].rgb.map((v) => Math.round(v * 255))), [255, 138, 61]);
    await page.waitForFunction(() => !document.querySelector('#comms').behavior('materials').pings.length, null, { timeout: 4000 });
    await page.evaluate(() => { document.querySelector('#done').hidden = true; });
    assert.equal(await flares(page, '#done'), false, 'hidden, it lights nothing');
    assert.equal(await flares(page, 'body'), false, 'nor does what is in no stage');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'from a script', card.toFixed(1), '->', lit.toFixed(1));
  } finally { await page.close(); }
}

async function reduced(browser, path) {
  const { page, errors } = await open(browser, { reducedMotion: 'reduce' });
  try {
    await page.evaluate(() => document.querySelector('#ping').click());
    await page.waitForTimeout(100);
    assert.equal(await flares(page, '#ping'), false);
    assert.deepEqual(await lamps(page), [], 'with reduced motion nothing lights');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'reduced');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await lamp(browser, path);
      await script(browser, path);
      await reduced(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
