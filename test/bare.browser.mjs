// A stage with `bare` has no panel: the page shows through it, also while an effect runs. On a page
// where the background, the text and the shapes are all bright, no effect may leave dark pixels:
// each is one the stage has made opaque with no colour in it (a black edge around the text). In
// Chrome with WebGPU, on Chrome's own HTML-in-Canvas and on the polyfill.
//   node test/bare.browser.mjs            both paths
//   node test/bare.browser.mjs --native   only the native path (--polyfill: only the polyfill)
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const only = ['native', 'polyfill'].filter((path, _, all) => !all.some((p) => process.argv.includes(`--${p}`)) || process.argv.includes(`--${path}`));
// (Not the page turn: the sheet that turns shades the letters themselves.)
const SCENES = ['ping', 'melt', 'cut', 'organic', 'discard'];
let failed = 0;

async function check(name, fn) {
  const started = Date.now();
  try {
    await fn();
    console.log(`  ok   ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    failed++;
    console.log(`  FAIL ${name}\n       ${error.message.split('\n').join('\n       ')}`);
  }
}

/** The frames on the screen from `start()` until nothing has changed for 400 ms. */
async function frames(page, start) {
  const cdp = await page.context().newCDPSession(page);
  const shots = [];
  let last = Date.now();
  cdp.on('Page.screencastFrame', (f) => {
    shots.push(f.data);
    last = Date.now();
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await start();
  const end = Date.now() + 5000;
  do await page.waitForTimeout(100); while (Date.now() < end && Date.now() - last < 400);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  return shots;
}

/**
 * The dark pixels of each frame, where the first one shows only the background and nothing next to
 * it does otherwise (`around`: an effect that shades the text itself), or anywhere.
 */
const darkIn = (page, shots, around) => page.evaluate(async ([shots, around]) => {
  const pixels = async (b64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
    c.drawImage(bitmap, 0, 0);
    return c.getImageData(0, 0, bitmap.width, bitmap.height).data;
  };
  const rest = await pixels(shots[0]);
  const counts = [];
  for (const shot of shots) {
    const d = await pixels(shot);
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.max(d[i], d[i + 1], d[i + 2]) > 130) continue;
      if (!around || (rest[i] === 0xec && rest[i + 1] === 0xe6 && rest[i + 2] === 0xd8)) n++;
    }
    counts.push(n);
  }
  return counts;
}, [shots, around]);

const { server, url } = await startServer();
await Promise.all(only.map(async (path) => {
  const browser = await launch({ polyfill: path === 'polyfill' });
  await Promise.all(SCENES.map(async (scene) => {
    const page = await (await browser.newContext({ viewport: { width: 620, height: 320 }, deviceScaleFactor: 1 })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${url}test/fixtures/bare.html`);
    await page.waitForFunction(() => window.show && document.querySelector('#stage').dataset.renderer === 'webgpu', null, { timeout: 20000 });
    await page.evaluate((scene) => window.show(scene), scene);
    await page.waitForTimeout(700);
    await check(`${path}: ${scene} on a bare stage over a bright page leaves no dark pixels`, async () => {
      const shots = await frames(page, () => page.evaluate((scene) => void window.scenes[scene][1](), scene));
      assert.ok(shots.length > 8, `the effect ran (${shots.length} frames)`);
      const dark = await darkIn(page, shots, scene === 'ping');
      assert.ok(Math.max(...dark) <= 40, `at worst ${Math.max(...dark)} dark pixels, in ${dark.filter((n) => n > 40).length} of ${shots.length} frames`);
      assert.deepEqual(errors, []);
    });
    await page.context().close();
  }));
  await browser.close();
}));
await server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
