import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function check(browser, touch, mode, polyfill) {
  const page = await browser.newPage({
    viewport: { width: touch ? 390 : 1024, height: 800 },
    isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 3 : 1,
    reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference',
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    if (mode === 'dom') await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
    await page.goto(url + 'test/fixtures/materials.html');
    const renderer = await page.evaluate(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('loom-stage').ready;
    });
    assert.equal(renderer, mode === 'dom' ? 'dom' : 'webgpu');
    if (renderer === 'webgpu') {
      assert.equal(await page.locator('loom-stage').getAttribute('data-mode'), polyfill ? 'polyfill' : 'native');
    }
    for (const width of [null, touch ? 740 : 480]) {
      if (width) await page.setViewportSize({ width, height: 390 });
      const x = Math.round(Math.min((width || page.viewportSize().width) * .96, 600) * .65 + 8);
      const warped = mode === 'active';
      if (renderer === 'webgpu') {
        await page.waitForFunction(({ x, warped }) => {
          const stage = document.querySelector('loom-stage');
          const mapped = stage.mapPoint({ x, y: 100 });
          return mapped && Math.abs(mapped.x - (warped ? x - 22.74 : x)) < 1;
        }, { x, warped }, { timeout: 8000 });
      }
      const png = await page.screenshot({ scale: 'css', clip: { x, y: 100, width: 2, height: 2 } });
      const [r,,b] = await page.evaluate(async data => {
        const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
        const ctx = new OffscreenCanvas(2, 2).getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      }, png.toString('base64'));
      assert.ok(warped ? r > b + 80 : b > r + 80, JSON.stringify({ x, r, b, mode }));
      if (touch) await page.touchscreen.tap(x, 100);
      else await page.mouse.click(x, 100);
      await page.waitForFunction(() => window.hits.length > 0);
      assert.deepEqual(await page.evaluate(() => window.hits.splice(0)), [warped ? 'red' : 'blue']);
    }
    if (mode === 'active') {
      // The preceding activation also animates the button. Compare two
      // resting frames so that only the elastic field changes the point.
      await page.waitForFunction(() => {
        const stage = document.querySelector('loom-stage');
        return !stage._needsFrames() && !stage.field.active;
      }, null, { timeout: 8000 });
      const result = await page.evaluate(async () => {
        const stage = document.querySelector('loom-stage');
        const canvas = stage.querySelector('canvas');
        const point = { x: canvas.clientWidth * 32.5 / 64, y: 102.5 };
        const before = stage.mapPoint(point).x;
        let peak = 0, frames = 0;
        canvas.addEventListener('effectframe', () => {
          frames++;
          peak = Math.max(peak, Math.abs(stage.mapPoint(point).x - before));
        });
        const behavior = stage.behavior('test-field');
        behavior.excite();
        const start = performance.now();
        while (behavior.grid && performance.now() - start < 8000) {
          await new Promise(requestAnimationFrame);
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        const count = frames;
        await new Promise(resolve => setTimeout(resolve, 300));
        return { peak, idleFrames: frames - count, active: stage.field.active, shift: stage.mapPoint(point).x - before };
      });
      assert.ok(result.peak > .1, JSON.stringify(result));
      assert.equal(result.shift, 0);
      assert.equal(result.active, false);
      assert.equal(result.idleFrames, 0);
    }
    assert.deepEqual(errors, []);
    console.log('ok', touch ? 'touch' : 'mouse', mode);
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const polyfill of process.argv.includes('--native') ? [false] : [false, true]) {
    console.log(polyfill ? 'polyfill' : 'native');
    const browser = await launch({ polyfill });
    try {
      for (const mode of ['active', 'reduced', 'dom']) {
        for (const touch of [false, true]) await check(browser, touch, mode, polyfill);
      }
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
