// Heat on the demo's Hull bar (Ops → Vitals). Every hit that reaches the hull heats the bar:
// hits close together add up to white, hits far apart leave it time to cool. The heat stays on
// the filled part, the bar glows, and at rest nothing draws. With reduced motion nothing heats.
//   node test/effects-heat.browser.mjs            both paths
//   node test/effects-heat.browser.mjs --native   only Chrome's own HTML-in-Canvas
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function open(browser, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Every hit does the same damage, so the two paces differ only in time.
  await page.addInitScript(() => { Math.random = () => 0.5; });
  await page.goto(url);
  await page.waitForSelector('#demo-loader', { state: 'detached' });
  await page.evaluate(() => document.querySelector('#ops').scrollIntoView({ block: 'center' }));
  await page.evaluate(() => document.querySelector('#ops').ready);
  await page.waitForTimeout(1200);
  return { page, errors };
}

/** The mean heat over the filled part of the hull: what builds up hit after hit. */
const body = (page) => page.evaluate(() => {
  const hull = document.querySelector('#hull');
  const f = document.querySelector('#ops').behavior('materials').fields.get(hull);
  const end = Math.round(hull.value / hull.max * (f.T.length - 1));
  return f.T.slice(0, end + 1).reduce((a, b) => a + b) / (end + 1);
});

/** The hull's temperatures, or null when it is cold. */
const field = (page) => page.evaluate(() => {
  const f = document.querySelector('#ops').behavior('materials').fields.get(document.querySelector('#hull'));
  return f ? [...f.T] : null;
});

const hits = async (page, n, gap) => {
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => document.querySelector('#hit').click());
    if (i < n - 1) await page.waitForTimeout(gap);
  }
};

/** The mean red of the Hull bar on screen. */
const redness = (page) => page.evaluate(async () => {
  const r = document.querySelector('#hull').getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}).then(async (clip) => {
  const png = await page.screenshot({ clip });
  return page.evaluate(async ([data, w, h]) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i];
    return sum / (d.length / 4);
  }, [png.toString('base64'), Math.round(clip.width), Math.round(clip.height)]);
});

/** How warm the hull's body is after five hits `gap` ms apart (three on the shield, two on the hull). */
async function peak(browser, gap) {
  const { page, errors } = await open(browser);
  try {
    await hits(page, 5, gap);
    await page.waitForTimeout(100);
    assert.deepEqual(errors, []);
    return body(page);
  } finally { await page.close(); }
}

async function pace(browser, path) {
  // Five hits 1.6 s apart against five hits 150 ms apart: the same damage, in less time.
  const warm = await peak(browser, 1600);
  const { page, errors } = await open(browser);
  try {
    const before = await redness(page);
    await hits(page, 5, 150);
    await page.waitForTimeout(100);
    const hot = await body(page);
    const glow = await redness(page);
    assert.ok(hot > 1, `hits close together add up: ${hot}`);
    assert.ok(warm < hot * 0.75, `hits far apart leave it time to cool: ${warm} against ${hot}`);
    assert.ok(glow > before + 25, `the bar glows: red ${before} -> ${glow}`);
    // The heat stays on what is left of the bar: past its end it has slid back to the end.
    await page.waitForTimeout(1000);
    const [T, filled] = [await field(page), await page.evaluate(() => document.querySelector('#hull').value / 100)];
    const end = Math.round(filled * (T.length - 1));
    const past = Math.max(0, ...T.slice(end + 3));
    assert.ok(past < 0.1 * Math.max(...T.slice(0, end + 1)), `nothing left past the end: ${past}`);
    // It cools down, and at rest nothing draws.
    await page.waitForFunction(() => !document.querySelector('#ops').behavior('materials').fields.size, null, { timeout: 15000 });
    await page.waitForTimeout(600);
    const frames = await page.evaluate(async () => {
      const canvas = document.querySelector('#ops canvas');
      let n = 0;
      const count = () => n++;
      canvas.addEventListener('effectframe', count);
      await new Promise((r) => setTimeout(r, 500));
      canvas.removeEventListener('effectframe', count);
      return n;
    });
    assert.equal(frames, 0, 'no frames at rest');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'pace', hot.toFixed(2), 'against', warm.toFixed(2), 'red', before.toFixed(0), '->', glow.toFixed(0));
  } finally { await page.close(); }
}

async function ends(browser, path) {
  const { page, errors } = await open(browser);
  try {
    // White heat over the whole bar, stepped without the clock: how many seconds it lasts.
    const lasts = await page.evaluate(async () => {
      const { scorch } = await import('/src/components/material.js');
      const hull = document.querySelector('#hull');
      const materials = document.querySelector('#ops').behavior('materials');
      scorch(hull, { at: 0, amount: 9 });
      let t = 0;
      while (materials.fields.has(hull) && t < 30) { materials.stepHeat(1 / 60); t += 1 / 60; }
      return t;
    });
    assert.ok(lasts > 3 && lasts < 6.5, `white heat ends soon after it is out of sight: ${lasts} s`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'ends', lasts.toFixed(1), 's');
  } finally { await page.close(); }
}

async function reduced(browser, path) {
  const { page, errors } = await open(browser, { reducedMotion: 'reduce' });
  try {
    await hits(page, 3, 100);
    assert.equal(await field(page), null, 'with reduced motion nothing heats');
    assert.equal(await page.evaluate(async () => (await import('/src/components/material.js')).scorch(document.querySelector('#hull'))), false);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'reduced');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await pace(browser, path);
      await ends(browser, path);
      await reduced(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
