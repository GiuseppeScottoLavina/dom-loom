// Portal on the demo's Intel map (Ops): next to the brief, an inset shows the plan around the chosen
// mark, larger, live. When the choice changes, the inset's window pans to the new mark and rests.
// A click in the inset reaches the mark it shows. A press there is drawn where the mark is (and the
// inset shows it); the map's loupe does not open over the inset.
//   node test/effects-portal.browser.mjs            both paths
//   node test/effects-portal.browser.mjs --native   only Chrome's own HTML-in-Canvas
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function open(browser, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#demo-loader', { state: 'detached' });
  await page.evaluate(() => document.querySelector('#ops').scrollIntoView({ block: 'center' }));
  await page.evaluate(() => document.querySelector('#ops').ready);
  await page.waitForTimeout(1200);
  await page.click('#tab-intel');
  // The tab's cut, then the plan's projection.
  await page.waitForFunction(() => !document.querySelector('#ops').behavior('materials').projections.length && !document.querySelector('#ops')._transitioning, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  return { page, errors };
}

/** Where an element of the stage is drawn, in the viewport: the canvas's box and the stage's own rect. */
const box = (page, selector) => page.evaluate((s) => {
  const stage = document.querySelector('#ops');
  const c = stage.querySelector('canvas').getBoundingClientRect();
  const [x, y, width, height] = stage.rectOf(document.querySelector(s));
  return { x: c.x + x, y: c.y + y, width, height };
}, selector);
const clickMark = async (page, n) => {
  const [x, y] = await page.evaluate((i) => {
    const stage = document.querySelector('#ops');
    const c = stage.querySelector('canvas').getBoundingClientRect();
    const r = stage.rectOf(document.querySelectorAll('.recon-map .mark')[i]);
    return [c.x + r[0] + r[2] / 2, c.y + r[1] + r[3] / 2];
  }, n);
  await page.mouse.click(x, y);
};

/** The inset on screen: the share of bright mark-fill pixels in its middle fifth. */
const middle = async (page) => {
  const inset = await box(page, '.recon-inset');
  const clip = { x: inset.x + inset.width * 0.4, y: inset.y + inset.height * 0.4, width: inset.width * 0.2, height: inset.height * 0.2 };
  const png = await page.screenshot({ clip });
  return page.evaluate(async ([data, w, h]) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    let fill = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 200 && d[i + 2] > 200) fill++;
    return fill / (d.length / 4);
  }, [png.toString('base64'), Math.round(clip.width), Math.round(clip.height)]);
};

/** The window's centre (in the map) and where it is going. */
const view = (page) => page.evaluate(() => {
  const v = document.querySelector('#ops').behavior('portals').views.get(document.querySelector('.recon-inset'));
  return v && { x: v.x.x, y: v.y.x, tx: v.x.target, ty: v.y.target };
});
const rested = (page) => page.waitForFunction(() => {
  const v = document.querySelector('#ops').behavior('portals').views.get(document.querySelector('.recon-inset'));
  return v && Math.abs(v.x.x - v.x.target) < 0.1 && Math.abs(v.y.x - v.y.target) < 0.1;
}, null, { timeout: 3000 });
/** Frames in the first quiet half second within two seconds (a loaded machine can lag): 0 once at rest. */
const idleFrames = (page) => page.evaluate(async () => {
  const canvas = document.querySelector('#ops canvas');
  let n = 0;
  for (let i = 0; i < 4; i++) {
    n = 0;
    const count = () => n++;
    canvas.addEventListener('effectframe', count);
    await new Promise((resolve) => setTimeout(resolve, 500));
    canvas.removeEventListener('effectframe', count);
    if (!n) break;
  }
  return n;
});
/** The centre of the chosen mark, in the map. */
const focus = (page) => page.evaluate(() => {
  const stage = document.querySelector('#ops');
  const map = stage.rectOf(document.querySelector('.recon-map'));
  const r = stage.rectOf(document.querySelector('.recon-map .mark[aria-pressed=true]'));
  return { x: r[0] + r[2] / 2 - map[0], y: r[1] + r[3] / 2 - map[1] };
});
const otherMark = (page) => page.evaluate(() => [...document.querySelectorAll('.recon-map .mark')].findIndex((m) => m.getAttribute('aria-pressed') !== 'true'));

async function inset(browser, path) {
  const { page, errors } = await open(browser);
  try {
    // At rest the window is on the chosen mark, and the inset shows the mark's fill in its middle.
    let f = await focus(page);
    let v = await view(page);
    assert.ok(Math.abs(v.x - f.x) < 0.5 && Math.abs(v.y - f.y) < 0.5, `the window is on the mark: ${JSON.stringify([v, f])}`);
    const atStart = await middle(page);
    assert.ok(atStart > 0.15, `the inset shows the mark, larger: ${atStart}`);
    assert.equal(await idleFrames(page), 0, 'no frames at rest');

    // Another mark: the window pans to it, through the places between, and rests there.
    const from = await view(page);
    await clickMark(page, await otherMark(page));
    await page.mouse.move(5, 5);
    await page.waitForFunction(([x0]) => {
      const v = document.querySelector('#ops').behavior('portals').views.get(document.querySelector('.recon-inset'));
      return v && Math.abs(v.x.x - x0) > 2 && Math.abs(v.x.x - v.x.target) > 2;
    }, [from.x]);
    f = await focus(page);
    await rested(page);
    v = await view(page);
    assert.ok(Math.abs(v.x - f.x) < 0.5 && Math.abs(v.y - f.y) < 0.5, `it ends on the new mark: ${JSON.stringify([v, f])}`);
    assert.ok(await middle(page) > 0.15, 'the inset shows the new mark');
    // The click's own ring and the mark's reticle fading out end too.
    await page.waitForTimeout(900);
    assert.equal(await idleFrames(page), 0, 'no frames once it has panned');

    // A click in the middle of the inset reaches the mark shown there; one in its corner, nothing.
    const area = await box(page, '.recon-inset');
    await page.evaluate(() => {
      window.marks = [];
      for (const m of document.querySelectorAll('.recon-map .mark')) m.addEventListener('click', () => window.marks.push(m.getAttribute('aria-pressed')));
    });
    await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
    await page.mouse.click(area.x + 3, area.y + 3);
    await page.waitForTimeout(100);
    assert.deepEqual(await page.evaluate(() => window.marks), ['true'], 'the click reaches the chosen mark, the corner nothing');

    if (path === 'native') {
      // The pointer comes from the map into the inset: the map's loupe closes, it does not follow.
      const map = await box(page, '.recon-map');
      await page.mouse.move(area.x + 40, map.y + map.height - 30);
      await page.waitForTimeout(400);
      const glass = await page.evaluate(() => document.querySelector('#ops').behavior('loupes').snapshot());
      assert.ok(glass?.open > 0.5, `the loupe is open over the map: ${JSON.stringify(glass)} ${JSON.stringify(map)}`);
      await page.mouse.move(area.x + 40, area.y + 30, { steps: 8 });
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.querySelector('#ops').behavior('loupes').snapshot()), null, 'no loupe over the inset');
      // A press in the inset is drawn where the mark is, not where the pointer is.
      await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
      await page.mouse.down();
      const press = await page.evaluate(() => {
        const p = document.querySelector('#ops').behavior('presses').list.at(-1);
        const r = document.querySelector('#ops').rectOf(p.el);
        return { point: p.point, rect: r, mark: p.el.matches('.mark') };
      });
      await page.mouse.up();
      const [x, y, w, h] = press.rect;
      assert.ok(press.mark && press.point[0] >= x && press.point[0] <= x + w && press.point[1] >= y && press.point[1] <= y + h,
        `the press is on the mark: ${JSON.stringify(press)}`);
      await page.mouse.move(5, 5);
    }
    assert.deepEqual(errors, []);
    console.log('ok', path, 'inset', atStart.toFixed(2));
  } finally {
    await page.close();
  }
}

async function reduced(browser, path) {
  const { page, errors } = await open(browser, { reducedMotion: 'reduce' });
  try {
    await clickMark(page, await otherMark(page));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const v = await view(page);
    const f = await focus(page);
    assert.ok(Math.abs(v.x - f.x) < 0.5 && Math.abs(v.y - f.y) < 0.5, `with reduced motion the window jumps: ${JSON.stringify([v, f])}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'reduced');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await inset(browser, path);
      await reduced(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
