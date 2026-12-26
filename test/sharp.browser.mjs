// The text of a stage is as sharp as the page's own, on Chrome's own HTML-in-Canvas: photographs of the
// same page with WebGPU and without it, at the densities of real screens (a phone's 2.625, Windows at
// 125 %), with sizes that are no whole pixels. And the content is as many whole pixels as its canvas,
// also after a change of the text, of the window, of the density.
//   node test/sharp.browser.mjs [density...]
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const wanted = process.argv.slice(2).map(Number).filter(Boolean);
const DENSITIES = wanted.length ? wanted : [1, 1.25, 1.5, 2, 2.625, 3];
const { server, url } = await startServer();
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}

const settle = (page) => page.evaluate(async () => {
  const stages = [...document.querySelectorAll('loom-stage')];
  await Promise.all(stages.map((stage) => stage.ready));
  await new Promise((resolve) => setTimeout(resolve, 900));
  return stages.map((stage) => stage.dataset.mode ?? stage.dataset.renderer);
});

/** How much each pixel of a stage differs from the next one, across and down: less in a blurred picture. */
const edges = async (page) => page.evaluate(async (png) => {
  const photo = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const context = new OffscreenCanvas(photo.width, photo.height).getContext('2d');
  context.drawImage(photo, 0, 0);
  return Object.fromEntries([...document.querySelectorAll('loom-stage')].map((stage) => {
    const r = stage.querySelector('p').getBoundingClientRect();
    const [x, y, w, h] = [r.x, r.y, r.width, r.height].map((v) => Math.round(v * devicePixelRatio));
    const { data } = context.getImageData(x, y - 1, w, h + 2);
    let across = 0;
    let down = 0;
    for (let i = 0; i < data.length - w * 4 - 4; i += 4) {
      across += (data[i + 1] - data[i + 5]) ** 2;
      down += (data[i + 1] - data[i + w * 4 + 1]) ** 2;
    }
    return [stage.id, { across, down }];
  }));
}, (await page.screenshot()).toString('base64'));

/** The stages whose content is not as many pixels as the canvas, or whose canvas is no whole number of the screen's. */
const uneven = (page) => page.evaluate(() => [...document.querySelectorAll('loom-stage')].flatMap((stage) => {
  const canvas = stage.querySelector('canvas');
  const box = canvas.getBoundingClientRect();
  const content = canvas.getElementImageDefaultSize(stage.querySelector('.loom-source'));
  const sizes = [[box.width * devicePixelRatio, content.width, canvas.width], [box.height * devicePixelRatio, content.height, canvas.height]];
  return sizes.some(([onScreen, drawn, bitmap]) => Math.abs(onScreen - bitmap) > 0.02 || Math.abs(drawn - bitmap) > 0.05)
    ? [`${stage.id}: ${sizes.map((s) => s.map((v) => +v.toFixed(3)).join(' / ')).join(', ')}`] : [];
}));

async function run(density) {
  // A real density. An emulated one puts a canvas on whole CSS pixels, not on the screen's.
  const browser = await launch({ args: [`--force-device-scale-factor=${density}`, '--window-size=700,700', '--hide-scrollbars'] });
  try {
    const context = await browser.newContext({ viewport: null, reducedMotion: 'reduce' });
    const [plain, page] = [await context.newPage(), await context.newPage()];
    await plain.goto(`${url}test/fixtures/sharp.html?html`);
    await settle(plain);
    const html = await edges(plain);
    await page.goto(`${url}test/fixtures/sharp.html`);
    const modes = await settle(page);
    assert.ok(modes.every((mode) => mode.startsWith('native')), `the stages have not started: ${modes}`);
    assert.equal(await page.evaluate(() => devicePixelRatio), density);
    const gpu = await edges(page);
    await check(`density ${density}: text as sharp as the page's own`, async () => {
      // Down, a line of text is on whole pixels in both; across it may start at another fraction of one
      // (blurred, it had 50 to 70 % both ways).
      const least = { across: 0.85, down: 0.95 };
      const soft = Object.keys(html).flatMap((id) => ['across', 'down'].map((way) => [id, way, gpu[id][way] / html[id][way]])).filter(([, way, k]) => !(k > least[way]));
      assert.deepEqual(soft.map(([id, way, k]) => `${id} ${way}: ${Math.round(k * 100)}%`), []);
    });
    await check(`density ${density}: the content has the pixels of its canvas`, async () => assert.deepEqual(await uneven(page), []));
    await check(`density ${density}: also after another text, and in a taller parent`, async () => {
      await page.evaluate(() => {
        for (const p of document.querySelectorAll('loom-stage p:first-child')) p.textContent += ' And some more words in it.';
        document.querySelector('.tall').style.height = '157.7px';
      });
      await page.waitForTimeout(600);
      assert.deepEqual(await uneven(page), []);
    });
    if (density !== 2) return;
    // As a page zoomed in or out. One of the stages keeps its size.
    const cdp = await context.newCDPSession(page);
    for (const [width, deviceScaleFactor] of [[1120, 1.25], [467, 3], [533, 2.625]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 700, deviceScaleFactor, mobile: false });
      await page.waitForTimeout(700);
      await check(`from density 2 to ${deviceScaleFactor}, ${width} px wide`, async () => {
        assert.equal(await page.evaluate(() => devicePixelRatio), deviceScaleFactor);
        assert.deepEqual(await uneven(page), []);
      });
    }
  } finally {
    await browser.close();
  }
}

// Three browsers at a time.
const queue = [...DENSITIES];
await Promise.all([1, 2, 3].map(async () => {
  while (queue.length) {
    const density = queue.shift();
    await run(density).catch((error) => {
      failed += 1;
      console.log(`FAIL density ${density}\n     ${error.message}`);
    });
  }
}));
await server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
