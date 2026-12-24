// What a press shows: a tap rings, a finger that scrolls leaves nothing behind, a small
// button sinks without moving its icon. Trusted touches: Chrome cancels them as it scrolls.
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log('  ok  ', name); } catch (error) { failed++; console.log('  FAIL', name, `\n       ${error.message}`); }
}

async function open(browser, url, touch, scale = 1, query = '') {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: scale, reducedMotion: 'no-preference' });
  await page.goto(`${url}test/fixtures/press.html${query}`);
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
    await check(`${path}: a finger's hold that submits an empty field focuses it without its keyboard, until it is tapped`, async () => {
      const at = await middle(page, '#send');
      const state = () => page.evaluate(() => {
        const { empty, other } = document.querySelector('#form').elements;
        return [document.activeElement.name ?? '', empty.getAttribute('inputmode'), other.getAttribute('inputmode')];
      });
      await touch('touchStart', at);
      await page.waitForTimeout(700);
      assert.deepEqual(await state(), ['empty', 'none', null], 'under the finger');
      await touch('touchEnd');
      await page.waitForTimeout(400);
      const field = await middle(page, '[name=empty]');
      await page.touchscreen.tap(field.x, field.y);
      await page.waitForTimeout(200);
      assert.deepEqual(await state(), ['empty', 'email', null], 'tapped, it has its own keyboard again');
      await page.evaluate(() => document.activeElement.blur());
      await page.waitForTimeout(900); // the button has come back up
      await seen(page);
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

/** A page that does not scroll: a finger that moves away ends in a pointerup, with no click. */
async function away(browser, url, path) {
  const page = await open(browser, url, true, 1, '?still');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const move = async (at, dx, dy) => {
    for (let k = 1; k <= 6; k++) await touch('touchMove', { x: at.x + (dx * k) / 6, y: at.y + (dy * k) / 6 });
  };
  await page.evaluate(() => {
    window.__ends = [];
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => window.__ends.push(type), true);
  });
  const ends = () => page.evaluate(() => window.__ends.splice(0));
  try {
    const small = await middle(page, '#small');
    const wide = await middle(page, '#wide');
    await seen(page);
    await check(`${path}: a finger that moves off a button at once and lifts shows and plays nothing`, async () => {
      await touch('touchStart', small);
      await move(small, 0, 90);
      await touch('touchEnd');
      await page.waitForTimeout(700);
      assert.deepEqual(await ends(), ['pointerup']);
      const s = await seen(page);
      assert.deepEqual([s.shown, s.sounds, s.clicks], [0, [], []]);
    });
    await check(`${path}: a finger that rests, then moves off: the dent comes back up as it leaves, in silence`, async () => {
      await touch('touchStart', small);
      await page.waitForTimeout(120);
      await move(small, 0, 90);
      await page.waitForTimeout(500);
      const s = await seen(page);
      assert.ok(s.deepest > 0.3 && !s.rang && Math.abs(s.last) < 0.1 && s.lowest > -0.02, `still down: ${JSON.stringify(s)}`);
      await touch('touchEnd');
      await page.waitForTimeout(700);
      assert.deepEqual(await ends(), ['pointerup']);
      const after = await seen(page);
      assert.deepEqual([s.sounds, after.shown, after.sounds, after.clicks], [['press'], 0, [], []]);
    });
    await check(`${path}: a tap that wobbles rings once if it clicks, and never otherwise`, async () => {
      for (const [d, rest] of [[3, 0], [9, 0], [9, 120], [25, 0], [25, 120]]) {
        await touch('touchStart', wide);
        await page.waitForTimeout(rest);
        await move(wide, d, 0);
        await touch('touchEnd');
        await page.waitForTimeout(900);
        const s = await seen(page);
        assert.equal(s.sounds.filter((x) => x === 'release').length, s.clicks.length, `${d} px after ${rest} ms: ${JSON.stringify(s)}`);
        assert.equal(s.rang, s.clicks.length === 1);
        if (d === 3) assert.deepEqual([s.sounds, s.clicks], [['press', 'release'], ['wide']]);
      }
    });
    await check(`${path}: a finger held 500 ms rings once if it clicks`, async () => {
      await touch('touchStart', wide);
      await page.waitForTimeout(500);
      await touch('touchEnd');
      await page.waitForTimeout(900);
      const s = await seen(page);
      assert.deepEqual(s.sounds, s.clicks.length ? ['press', 'release'] : ['press'], JSON.stringify(s));
      assert.equal(s.rang, s.clicks.length === 1);
    });
    await check(`${path}: a click that comes late, 150 ms after the finger has left, still rings once`, async () => {
      // As Safari on an iPad sends it.
      await page.evaluate(async () => {
        const el = document.querySelector('#wide');
        const r = el.getBoundingClientRect();
        const send = (type) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: r.x + 40, clientY: r.y + 20 }));
        send('pointerdown');
        send('pointerup');
        await new Promise((resolve) => setTimeout(resolve, 150));
        el.click();
      });
      await page.waitForTimeout(900);
      const s = await seen(page);
      assert.deepEqual([s.sounds, s.clicks, s.rang], [['press', 'release'], ['wide'], true]);
    });
    await check(`${path}: a click whose handler stops it and removes the button plays the release, without errors`, async () => {
      const at = await middle(page, '#gone');
      await page.touchscreen.tap(at.x, at.y);
      await page.waitForTimeout(700);
      const s = await seen(page);
      assert.deepEqual([s.sounds, s.clicks, await page.locator('#gone').count()], [['press', 'release'], ['gone'], 0]);
      assert.deepEqual(await page.evaluate(() => window.__errors), []);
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
    await check(`${path}: a mouse that leaves the button before it lets go rings nothing; back on it, it does`, async () => {
      const at = await middle(page, '#wide');
      await page.mouse.move(at.x, at.y);
      await seen(page);
      await page.mouse.down();
      await page.waitForTimeout(150);
      await page.mouse.move(at.x, at.y + 150, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(700);
      const s = await seen(page);
      assert.deepEqual([s.sounds, s.clicks, s.rang, Math.abs(s.last) < 0.1], [['press'], [], false, true]);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x, at.y + 150, { steps: 4 });
      await page.mouse.move(at.x, at.y, { steps: 4 });
      await page.mouse.up();
      await page.waitForTimeout(700);
      const back = await seen(page);
      assert.deepEqual([back.sounds, back.clicks, back.rang], [['press', 'release'], ['wide'], true]);
    });
    await check(`${path}: a mouse that drags a carousel by a button rings nothing`, async () => {
      const at = await middle(page, '#slide');
      await page.mouse.move(at.x, at.y);
      await seen(page);
      await page.mouse.down();
      await page.mouse.move(at.x - 60, at.y, { steps: 6 });
      assert.ok(await page.evaluate(() => document.querySelector('[carousel]').scrollLeft) > 20, 'the strip moved');
      await page.mouse.up();
      await page.waitForTimeout(700);
      const s = await seen(page);
      assert.deepEqual([s.sounds.filter((x) => x !== 'swipe'), s.rang], [['press'], false]);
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
      await away(browser, url, path);
      await mouse(browser, url, path);
    } finally { await browser.close(); }
  }));
} finally { await server.close(); }
console.log(`${failed ? `${failed} failed` : 'ok'}`);
process.exit(failed ? 1 : 0);
