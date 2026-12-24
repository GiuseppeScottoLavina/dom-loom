// What a press shows: a tap rings, a finger that scrolls leaves nothing behind, a small
// button sinks without moving its icon. Trusted touches: Chrome cancels them as it scrolls.
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log('  ok  ', name); } catch (error) { failed++; console.log('  FAIL', name, `\n       ${error.message}`); }
}

async function open(browser, url, touch, scale = 1) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale, reducedMotion: 'no-preference' });
  await page.goto(`${url}test/fixtures/press.html`);
  await page.waitForFunction(() => document.querySelector('loom-stage').dataset.renderer === 'webgpu', null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  return page;
}
const middle = async (page, id) => {
  const b = await page.locator(id).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** What the page has seen since the last call. */
const seen = (page) => page.evaluate(() => {
  const log = window.__log.splice(0);
  return {
    shown: log.length, rang: log.some((l) => l.released), deepest: Math.max(0, ...log.map((l) => l.depth)), last: log.at(-1)?.depth,
    lowest: Math.min(0, ...log.map((l) => l.depth)),
    sounds: window.__sounds.splice(0), clicks: window.__clicks.splice(0),
  };
});

async function fingers(browser, url, path) {
  const page = await open(browser, url, true);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const scroll = async (at) => {
    for (let d = 8; d <= 160; d += 8) await touch('touchMove', { x: at.x, y: at.y - d });
    await touch('touchEnd');
    await page.waitForTimeout(700);
    assert.ok(await page.evaluate(() => scrollY) > 40, 'the page scrolled');
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(300);
  };
  try {
    const wide = await middle(page, '#wide');
    await seen(page);
    await check(`${path}: a quick tap dents, rings, sounds and clicks`, async () => {
      await page.touchscreen.tap(wide.x, wide.y);
      await page.waitForTimeout(900);
      const s = await seen(page);
      assert.ok(s.rang && s.deepest > 0.6, JSON.stringify(s));
      assert.deepEqual([s.sounds, s.clicks], [['press', 'release'], ['wide']]);
    });
    await check(`${path}: a finger that scrolls at once shows and plays nothing`, async () => {
      await touch('touchStart', wide);
      await scroll(wide);
      const s = await seen(page);
      assert.deepEqual([s.shown, s.sounds, s.clicks], [0, [], []]);
    });
    await check(`${path}: a finger that rests, then scrolls: the dent comes back up without ring or sound`, async () => {
      await touch('touchStart', wide);
      await page.waitForTimeout(300);
      await scroll(wide);
      const s = await seen(page);
      assert.ok(s.deepest > 0.6 && !s.rang && Math.abs(s.last) < 0.1 && s.lowest > -0.02, JSON.stringify(s));
      assert.deepEqual([s.sounds, s.clicks], [['press'], []]);
    });
    await check(`${path}: a hold charges from the first touch and drains when the finger scrolls`, async () => {
      const at = await middle(page, '#hold');
      await touch('touchStart', at);
      await page.waitForTimeout(300);
      assert.ok(await page.evaluate(() => document.querySelector('loom-stage').behavior('presses').hold.progress) > 0.2);
      await scroll(at);
      const s = await seen(page);
      assert.deepEqual([s.sounds, s.clicks, s.rang], [['press', 'chargeStart', 'chargeStop'], [], false]);
      assert.equal(await page.evaluate(() => document.querySelector('loom-stage').behavior('presses').drain), null);
    });
  } finally { await page.close(); }
}

/** The middle of the green icon, in CSS px. */
async function icon(page) {
  const png = (await page.screenshot({ clip: await page.locator('#small').boundingBox() })).toString('base64');
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    let sum = 0, x = 0, y = 0;
    for (let i = 0; i < px.length; i += 4) {
      const w = Math.max(0, px[i + 1] - Math.max(px[i], px[i + 2]) - 60);
      sum += w;
      x += w * ((i / 4) % bitmap.width);
      y += w * Math.floor(i / 4 / bitmap.width);
    }
    return [x / sum / devicePixelRatio, y / sum / devicePixelRatio];
  }, png);
}

async function mouse(browser, url, path) {
  const page = await open(browser, url, false, 2);
  try {
    await check(`${path}: a small button pressed off centre keeps its icon in place`, async () => {
      const b = await page.locator('#small').boundingBox();
      for (const [fx, fy] of [[0.15, 0.8], [0.9, 0.2]]) {
        await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
        await page.waitForTimeout(400);
        const rest = await icon(page);
        await page.mouse.down();
        await page.waitForTimeout(700);
        const pressed = await icon(page);
        const map = await page.evaluate(() => {
          const stage = document.querySelector('loom-stage');
          const [x, y, w, h] = stage.rectOf(document.querySelector('#small'));
          const m = stage.mapPoint({ x: x + w / 2, y: y + h / 2 });
          return [m.x - x - w / 2, m.y - y - h / 2, stage.behavior('presses').list[0].depth.x];
        });
        await page.mouse.up();
        await page.waitForTimeout(700);
        const moved = [pressed[0] - rest[0], pressed[1] - rest[1]];
        console.log(`       ${path} ${fx}/${fy}: the icon moves ${moved.map((v) => v.toFixed(2))} px`);
        assert.ok(map[2] > 0.95, 'it is pressed');
        assert.ok(moved.every((v) => Math.abs(v) < 0.25), `${moved}`);
        assert.ok(Math.hypot(map[0], map[1]) < 0.01, `the map of the presses agrees: ${map}`);
      }
    });
    await check(`${path}: the mouse dents at once, and a window that loses the focus is no release`, async () => {
      const at = await middle(page, '#wide');
      await page.mouse.move(at.x, at.y);
      await seen(page);
      await page.mouse.down();
      assert.deepEqual((await page.evaluate(() => window.__sounds)), ['press']);
      await page.waitForTimeout(200);
      await page.evaluate(() => dispatchEvent(new Event('blur')));
      await page.waitForTimeout(700);
      const s = await seen(page);
      assert.deepEqual([s.sounds, s.rang, Math.abs(s.last) < 0.1], [['press'], false, true]);
      await page.mouse.up();
      await page.focus('#wide');
      await seen(page);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(700);
      const k = await seen(page);
      assert.deepEqual([k.sounds, k.rang], [['press', 'release'], true], 'the keyboard rings');
    });
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  await Promise.all(['native', 'polyfill'].map(async (path) => {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await fingers(browser, url, path);
      await mouse(browser, url, path);
    } finally { await browser.close(); }
  }));
} finally { await server.close(); }
console.log(`${failed ? `${failed} failed` : 'ok'}`);
process.exit(failed ? 1 : 0);
