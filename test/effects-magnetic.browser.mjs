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
      await page.mouse.move(150, 50);
      await page.waitForFunction(() => mapX(210, 50) < 185);
      assert.ok(await pixel(210, 50) > 80);
      await page.mouse.move(210, 50);
      await page.mouse.down();
      await page.mouse.move(212, 50);
      await page.mouse.up();
      await expectHit('b');
      await page.mouse.move(350, 350);
      await page.waitForFunction(() => mapX(210, 50) === 210);
      await page.keyboard.press('Tab');
      await page.evaluate(() => document.getElementById('b').focus());
      await page.waitForFunction(() => mapX(210, 50) < 185);
      await page.keyboard.press('Enter');
      await expectHit('b');
    } else {
      await page.evaluate(() => {
        window.peak = 0;
        stage.querySelector('canvas').addEventListener('effectframe', () => {
          window.peak = Math.max(peak, 210 - mapX(210, 50));
        });
      });
      await click(150, 50);
      await expectHit('b');
      await page.waitForFunction(() => peak > 5 && mapX(210, 50) === 210);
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

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      for (const touch of [false, true]) await run(browser, path, touch);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
