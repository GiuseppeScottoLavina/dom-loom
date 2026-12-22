// Magnetic space: over a [magnetic] control the space around it falls in, the control
// stays rigid and every click lands on what is shown. Also the in-stage [glass] bevel.
//   node test/effects-magnetic.browser.mjs            both paths
//   node test/effects-magnetic.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function run(browser, path, touch) {
  const page = await browser.newPage({
    viewport: { width: touch ? 390 : 960, height: 700 },
    hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 3 : 1,
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.setDefaultTimeout(9000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
  });
  try {
    await page.goto(url + 'test/fixtures/magnetic.html');
    const renderer = await page.evaluate(async () => {
      await customElements.whenDefined('loom-stage');
      window.stage = document.querySelector('loom-stage');
      window.mapX = (x, y) => stage.mapPoint({ x, y })?.x;
      return stage.ready;
    });
    assert.equal(renderer, 'webgpu', errors.join('\n'));
    assert.equal(await page.locator('loom-stage').getAttribute('data-mode'), path);
    await page.waitForFunction(() => mapX(16, 230) > 20);
    // At x=16 the flat red button ends three pixels to the right.
    // The bevel must already show the adjacent blue button here.
    const pixel = async (x, y) => {
      const png = await page.screenshot({ scale: 'css', clip: { x, y, width: 2, height: 2 } });
      return page.evaluate(async data => {
        const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
        const ctx = new OffscreenCanvas(2, 2).getContext('2d');
        ctx.drawImage(image, 0, 0);
        const [r,,b] = ctx.getImageData(0, 0, 1, 1).data;
        return r - b;
      }, png.toString('base64'));
    };
    assert.ok(await pixel(16, 200) < -80);
    const click = (x, y) => touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
    const expectHit = async id => {
      await page.waitForFunction(() => hits.length);
      assert.deepEqual(await page.evaluate(() => hits.splice(0)), [id]);
    };
    // The rectangular rim reaches across the red/blue boundary. After
    // rounding, that same point is outside the arc and must stay red.
    assert.ok(await pixel(16, 178) < -80);
    await page.evaluate(() => {
      document.querySelector('[glass]').style.borderRadius = '80px';
      stage.wake();
    });
    await page.waitForFunction(() => Math.abs(mapX(16, 178) - 16) < .02);
    assert.ok(await pixel(16, 178) > 80);
    await click(16, 178);
    await expectHit('d');
    await click(16, 230);
    await expectHit('e');
    if (!touch) {
      // Over B the space falls toward it: 10 px right of B shows C from farther out.
      await page.mouse.move(150, 50);
      await page.waitForFunction(() => mapX(210, 50) > 220);
      // B itself is rigid: its pixels and its targets stay where the layout has them.
      assert.equal(await page.evaluate(() => mapX(150, 50)), 150);
      assert.equal(await page.evaluate(() => mapX(199, 50)), 199);
      assert.ok(await pixel(150, 50) > 80);
      assert.ok(await pixel(210, 50) < -80);
      await page.mouse.move(150, 50);
      await page.mouse.down();
      await page.mouse.move(152, 50);
      await page.mouse.up();
      await expectHit('b');
      await page.mouse.click(210, 50);
      await expectHit('c');
      await page.mouse.move(350, 350);
      await page.waitForFunction(() => mapX(210, 50) === 210);
      await page.keyboard.press('Tab');
      await page.evaluate(() => document.getElementById('b').focus());
      await page.waitForFunction(() => mapX(210, 50) > 220);
      await page.keyboard.press('Enter');
      await expectHit('b');
    } else {
      await page.evaluate(() => {
        window.peak = 0;
        stage.querySelector('canvas').addEventListener('effectframe', () => {
          window.peak = Math.max(peak, mapX(210, 50) - 210);
        });
      });
      await click(150, 50);
      await expectHit('b');
      await page.waitForFunction(() => window.peak > 5 && mapX(210, 50) === 210);
      const cdp = await page.context().newCDPSession(page);
      const send = (type, y) => cdp.send('Input.dispatchTouchEvent', {
        type, touchPoints: y ? [{ x: 150, y, id: 1 }] : [],
      });
      await send('touchStart', 90);
      for (const y of [65, 40, 15]) await send('touchMove', y);
      await send('touchEnd');
      await page.waitForFunction(() => scrollY > 0);
      assert.deepEqual(await page.evaluate(() => hits), []);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => mapX(16, 230) === 16 && mapX(210, 50) === 210);
    assert.deepEqual(errors, []);
    console.log('ok', path, touch ? 'touch' : 'mouse');
  } finally { await page.close(); }
}

// The demo's moment: over Abort mission, the Ops panel falls toward the heaviest action.
async function demo(browser, path) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  try {
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    await page.evaluate(() => document.getElementById('ops').scrollIntoView({ block: 'center' }));
    assert.equal(await page.evaluate(() => document.getElementById('ops').ready), 'webgpu');
    const abort = page.locator('#abort');
    assert.equal(await abort.getAttribute('magnetic'), '');
    // Stage px: how far the centre of Abort, and a point 12 px above it (the gap to the
    // row of actions), are moved.
    const probe = () => page.evaluate(() => {
      const stage = document.getElementById('ops');
      const [x, y, w, h] = stage.rectOf(document.getElementById('abort'));
      const centre = stage.mapPoint({ x: x + w / 2, y: y + h / 2 });
      return { centre: centre.y - (y + h / 2), gap: stage.mapPoint({ x: x + w / 2, y: y - 12 }).y - (y - 12) };
    });
    assert.deepEqual(await probe(), { centre: 0, gap: 0 });
    const box = await abort.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    // The gap shows what lies farther up: the row above is drawn toward Abort.
    await page.waitForFunction(async () => {
      const stage = document.getElementById('ops');
      const [x, y, w] = stage.rectOf(document.getElementById('abort'));
      return stage.mapPoint({ x: x + w / 2, y: y - 12 }).y < y - 18;
    });
    assert.equal((await probe()).centre, 0);
    await page.mouse.move(1400, 40, { steps: 4 });
    await page.waitForFunction(() => {
      const stage = document.getElementById('ops');
      const [x, y, w] = stage.rectOf(document.getElementById('abort'));
      return stage.mapPoint({ x: x + w / 2, y: y - 12 }).y === y - 12;
    });
    assert.deepEqual(errors, []);
    console.log('ok', path, 'demo');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      for (const touch of [false, true]) await run(browser, path, touch);
      await demo(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
