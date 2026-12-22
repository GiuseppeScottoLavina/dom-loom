// Glass: DOM layers outside the stage (glass-for, ids space separated) bend the
// stage's own picture under their rims. The flat centre shows the picture untouched; reduced motion turns it off.
//   node test/effects-glass.browser.mjs            both paths
//   node test/effects-glass.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

// The lens's pixels, as grey levels, from a screenshot of its box.
async function lens(page, id = 'lens') {
  const box = await page.locator('#' + id).boundingBox();
  const png = await page.screenshot({ scale: 'css', clip: box });
  return page.evaluate(async ([data, w, h]) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    return Array.from({ length: w * h }, (_, i) => (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3);
  }, [png.toString('base64'), Math.round(box.width), Math.round(box.height)]);
}

// Pixels that changed by more than 40 grey levels, on the rim band and in the flat centre.
function changed(a, b, w, h, band) {
  let rim = 0, centre = 0;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) < 40) continue;
    const x = i % w, y = Math.floor(i / w);
    const edge = Math.min(x, w - 1 - x, y, h - 1 - y);
    // The stadium's centre: away from the band on every side, corners included.
    const inside = x > h / 2 + band && x < w - h / 2 - band && y > band + 2 && y < h - band - 2;
    if (edge < band) rim++;
    else if (inside) centre++;
  }
  return { rim, centre };
}

async function fixture(browser, path) {
  const page = await browser.newPage({ viewport: { width: 600, height: 400 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  try {
    await page.goto(url + 'test/fixtures/glass.html');
    const renderer = await page.evaluate(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('loom-stage').ready;
    });
    assert.equal(renderer, 'webgpu', errors.join('\n'));
    assert.equal(await page.locator('loom-stage').getAttribute('data-mode'), path);
    await page.waitForTimeout(300);
    const glass = await lens(page);
    const round = await lens(page, 'dot');
    const stage = page.locator('loom-stage');
    await stage.evaluate(s => s.removeAttribute('glass-for'));
    await page.waitForTimeout(300);
    const flat = await lens(page);
    const flatDot = await lens(page, 'dot');
    const bent = changed(glass, flat, 160, 96, 20);
    // The stripes bend under the rim; the centre is the picture as it is.
    assert.ok(bent.rim > 300 && bent.centre === 0, JSON.stringify(bent));
    // The second layer of the list is a lens too: a disc whose rim is all corner.
    const disc = changed(round, flatDot, 64, 64, 8);
    assert.ok(disc.rim + disc.centre > 150, JSON.stringify(disc));
    // Its flat centre (radius 32, band 22) is the picture as it is.
    const core = round.filter((v, i) => Math.hypot(i % 64 - 31.5, Math.floor(i / 64) - 31.5) < 7 && Math.abs(v - flatDot[i]) >= 40);
    assert.equal(core.length, 0, 'flat centre of the disc');

    // Naming only the second layer leaves the first flat.
    await stage.evaluate(s => s.setAttribute('glass-for', 'dot'));
    await page.waitForTimeout(300);
    assert.equal(changed(await lens(page), flat, 160, 96, 20).rim, 0, 'lens no longer named');
    assert.ok(changed(await lens(page, 'dot'), flatDot, 64, 64, 8).rim > 0, 'dot still named');
    await stage.evaluate(s => s.setAttribute('glass-for', 'lens dot'));
    await page.waitForTimeout(300);
    assert.ok(changed(await lens(page), flat, 160, 96, 20).rim > 300, 'glass-for set again');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(300);
    const still = changed(await lens(page), flat, 160, 96, 20);
    assert.deepEqual(still, { rim: 0, centre: 0 });
    assert.deepEqual(errors, []);
    console.log('ok', path, 'fixture', JSON.stringify(bent));
  } finally { await page.close(); }
}

// The demo's moment: the Archive's arrows are two round glass lenses astride the strip's ends.
async function demo(browser, path) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  try {
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    // The line of light that starts the Archive passes over content that stays shown, and
    // the lenses with it: they stay whole while it starts.
    await page.evaluate(() => {
      window.clips = [];
      const lens = document.getElementById('strip-next');
      const watch = () => {
        window.clips.push(lens.style.clipPath);
        if (window.clips.length < 90) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      document.getElementById('archive').scrollIntoView({ block: 'start' });
    });
    await page.waitForFunction(() => window.clips.length >= 90);
    assert.deepEqual([...new Set(await page.evaluate(() => window.clips))], ['']);
    // Each lens straddles one end of the strip and stays on the panel.
    const [prev, next, strip, panel] = await page.evaluate(() => ['#strip-prev', '#strip-next', '#ops-strip', '#archive'].map(s => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    }));
    const where = JSON.stringify({ prev, next, strip, panel });
    assert.ok(prev[0] < strip[0] && prev[2] > strip[0] && next[0] < strip[2] && next[2] > strip[2], where);
    for (const lens of [prev, next]) assert.ok(lens[0] > panel[0] && lens[2] < panel[2] && lens[1] > strip[1] && lens[3] < strip[3], where);
    const left = () => page.evaluate(() => document.getElementById('ops-strip').scrollLeft);
    const start = await left();
    await page.click('#strip-next');
    await page.waitForFunction(s => document.getElementById('ops-strip').scrollLeft > s + 100, start);
    await page.waitForTimeout(800);
    await page.click('#strip-prev');
    await page.waitForFunction(s => Math.abs(document.getElementById('ops-strip').scrollLeft - s) < 2, start);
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
