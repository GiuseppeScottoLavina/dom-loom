// Organic morph: a keyed shape flows to its new place and form as one silhouette.
// No box travels with it and no copy stays behind at either end.
//   node test/effects-organic.browser.mjs            both paths
//   node test/effects-organic.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

// Mean brightness of 10 × 10 px at the old and new centres (the stage's padding is 32 px).
async function sample(page) {
  const png = await page.screenshot({ scale: 'css', clip: { x: 0, y: 0, width: 400, height: 300 } });
  return page.evaluate(async data => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(400, 300).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const at = (x, y) => {
      const d = ctx.getImageData(32 + x - 5, 32 + y - 5, 10, 10).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      return sum / (d.length / 4);
    };
    // Bright pixels of the box away from both ends: the shape on its (curved) way.
    const box = ctx.getImageData(32, 32, 300, 200).data;
    let between = 0;
    for (let i = 0; i < box.length; i += 4) {
      const x = (i / 4) % 300, y = Math.floor(i / 4 / 300);
      const nearEnd = (x < 95 && y < 95) || (x > 205 && y > 105);
      if (!nearEnd && (box[i] + box[i + 1] + box[i + 2]) / 3 > 150) between++;
    }
    return { old: at(50, 50), mid: between, next: at(250, 150) };
  }, png.toString('base64'));
}

async function fixture(browser, path) {
  const page = await browser.newPage({ viewport: { width: 600, height: 400 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  try {
    await page.goto(url + 'test/fixtures/organic.html');
    const renderer = await page.evaluate(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('loom-stage').ready;
    });
    assert.equal(renderer, 'webgpu', errors.join('\n'));
    assert.equal(await page.locator('loom-stage').getAttribute('data-mode'), path);
    await page.waitForTimeout(300);
    const rest = await sample(page);
    assert.ok(rest.old > 200 && rest.mid === 0 && rest.next < 60, JSON.stringify(rest));

    await page.evaluate(() => { window.done = false; go().then(() => { window.done = true; }); });
    const frames = [];
    while (!(await page.evaluate(() => done)) && frames.length < 40) frames.push(await sample(page));
    // Somewhere in flight the shape is between its ends, and neither end shows it.
    assert.ok(frames.some(f => f.mid > 400 && f.old < 90 && f.next < 90), JSON.stringify(frames));
    await page.waitForTimeout(200);
    const after = await sample(page);
    assert.ok(after.next > 200 && after.old < 60 && after.mid === 0, JSON.stringify(after));
    assert.deepEqual(errors, []);
    console.log('ok', path, 'fixture', frames.length, 'frames');
  } finally { await page.close(); }
}

// The demo's moment: choosing a role, the insignia flows into the new one.
async function demo(browser, path) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  try {
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    assert.equal(await page.evaluate(() => document.getElementById('loadout').ready), 'webgpu');
    const shape = () => page.getAttribute('#insignia path', 'd');
    const scout = await shape();
    await page.click('.segments label:has(input[value=Medic])');
    // The new insignia arrives in the transition's update, after the old picture is kept.
    await page.waitForFunction(s => document.querySelector('#insignia path').getAttribute('d') !== s, scout);
    assert.equal(await page.evaluate(() => document.querySelector('#loadout-form').elements.role.value), 'Medic');
    await page.waitForTimeout(1200);
    await page.click('#loadout-form button[type=reset]');
    await page.waitForFunction(s => document.querySelector('#insignia path').getAttribute('d') === s, scout);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'demo');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await fixture(browser, path);
      await demo(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
