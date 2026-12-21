// Pixel transport: the source's own pixels fly to a destination that assembles under them.
//   node test/effects-transport.browser.mjs            both paths
//   node test/effects-transport.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

// Bright pixels in the empty corridor between source and destination, and the mean
// brightness of the destination, from one screenshot of the stage.
async function measure(page) {
  const png = await page.screenshot({ scale: 'css', clip: { x: 0, y: 0, width: 800, height: 364 } });
  return page.evaluate(async data => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(800, 364).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const lum = (x, y, w, h) => {
      const d = ctx.getImageData(x, y, w, h).data, out = [];
      for (let i = 0; i < d.length; i += 4) out.push((d[i] + d[i + 1] + d[i + 2]) / 3);
      return out;
    };
    // The panel's padding puts the source at 72–232 and the chip at 632–800, 232–292.
    const corridor = lum(260, 0, 340, 364).filter(v => v > 110).length;
    const dest = lum(680, 245, 110, 40);
    return { corridor, dest: dest.reduce((a, b) => a + b, 0) / dest.length };
  }, png.toString('base64'));
}

async function fixture(browser, path) {
  const page = await browser.newPage({ viewport: { width: 800, height: 400 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  try {
    await page.goto(url + 'test/fixtures/transport.html');
    const renderer = await page.evaluate(async () => {
      await customElements.whenDefined('loom-stage');
      window.stage = document.querySelector('loom-stage');
      return stage.ready;
    });
    assert.equal(renderer, 'webgpu', errors.join('\n'));
    assert.equal(await page.locator('loom-stage').getAttribute('data-mode'), path);
    await page.waitForTimeout(300);
    const rest = await measure(page);
    assert.ok(rest.corridor < 5, `corridor at rest: ${rest.corridor}`);

    // In flight: the corridor glows and the new chip waits, hidden, for the particles.
    await page.evaluate(() => { window.flight = go(3000); window.t0 = performance.now(); });
    await page.waitForFunction(() => performance.now() - t0 > 650);
    const mid = await measure(page);
    assert.ok(mid.corridor > 60, `particles in the corridor: ${mid.corridor}`);
    assert.ok(mid.dest < 90, `destination held during the flight: ${mid.dest}`);
    assert.equal(await page.evaluate(() => flight), true);
    await page.waitForTimeout(900);
    const after = await measure(page);
    assert.ok(after.corridor < 5, `corridor after landing: ${after.corridor}`);
    assert.ok(after.dest > 200, `destination assembled: ${after.dest}`);

    // A new flight replaces the running one, which reports false.
    assert.deepEqual(await page.evaluate(async () => {
      const first = go(800);
      await new Promise(r => requestAnimationFrame(r));
      return Promise.all([first, go(400)]);
    }), [false, true]);

    // Reduced motion: no flight, the chip is still added and shown.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.evaluate(() => go(800)), false);
    await page.waitForTimeout(700);
    assert.ok((await measure(page)).dest > 200);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'fixture');
  } finally { await page.close(); }
}

// The demo's moment: a typed tag leaves the field and becomes the chip, once per Enter.
async function demo(browser, path) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    await page.evaluate(() => document.getElementById('tag-input').scrollIntoView({ block: 'center' }));
    assert.equal(await page.evaluate(() => document.getElementById('req').ready), 'webgpu');
    const before = await page.locator('#tags > li').count();
    await page.click('#tag-input');
    await page.keyboard.type('Fog');
    await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(() => document.getElementById('req').behavior('transfers').flight));
    await page.waitForFunction(() => !document.getElementById('req').behavior('transfers').flight);
    assert.equal(await page.locator('#tags > li').count(), before + 1);
    assert.equal(await page.locator('#tags > li').last().evaluate(li => li.firstChild.textContent), 'Fog');
    assert.equal(await page.inputValue('#tag-input'), '');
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
