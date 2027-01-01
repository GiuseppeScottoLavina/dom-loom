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

// Between two stages: from a dialog that shuts to a row of the page, on a canvas of the flight's own.
async function crossing(browser, path) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (/DomLoom could not/.test(m.text()) || (m.type() === 'error' && !m.text().includes('404'))) errors.push(m.text()); });
  const SKY = '[data-loom-sky=open]';
  // How much bright ink there is in a rect of the page.
  const ink = async clip => {
    const png = await page.screenshot({ scale: 'css', clip });
    return page.evaluate(async data => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      const d = ctx.getImageData(0, 0, image.width, image.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] > 330) n++;
      return n;
    }, png.toString('base64'));
  };
  const add = async (many, { ms, during } = {}) => {
    await page.evaluate(async ([many, ms]) => {
      window.__ms = ms;
      const dialog = document.querySelector('dialog');
      for (const row of [...document.querySelectorAll('.row')].slice(1)) row.remove();
      window.flights.length = 0;
      dialog.showModal();
      await dialog.querySelector('loom-stage').ready;
      await new Promise(r => setTimeout(r, 900));
      dialog.querySelector('select').selectedIndex = many ? 1 : 0;
      dialog.querySelector('#add').click();
    }, [many, ms]);
    const seen = await during?.();
    const ends = await page.evaluate(async () => (await Promise.all(window.flights)).map(([ok]) => ok));
    await page.waitForTimeout(700);
    return { seen, ends, left: await page.locator(SKY).count() };
  };
  try {
    await page.goto(url + 'test/fixtures/crossing.html');
    assert.equal(await page.evaluate(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('#recipe').ready;
    }), 'webgpu');
    await page.waitForTimeout(600);

    // Halfway: the dialog has gone, the grains are over the page, the row is there and not seen.
    const one = await add(false, { ms: 3000, during: async () => {
      await page.waitForTimeout(1000);
      const state = await page.evaluate(sky => {
        const canvas = document.querySelector(sky);
        const c = canvas.getBoundingClientRect();
        const text = document.querySelector('.row:last-child span').getBoundingClientRect();
        return {
          open: document.querySelector('dialog').open, over: canvas.matches(':popover-open'), box: [c.x, c.y, c.width, c.height],
          under: document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2) !== canvas,
          text: { x: Math.round(text.x), y: Math.round(text.y), width: 90, height: Math.round(text.height) },
        };
      }, SKY);
      const [x, y, width, height] = state.box;
      return { ...state, flying: await ink({ x, y, width, height }), row: await ink({ ...state.text, x: state.text.x + 330 }) };
    } });
    assert.deepEqual(one.ends, [true]);
    assert.deepEqual([one.seen.open, one.seen.over, one.seen.under, one.left], [false, true, true, 0]);
    assert.ok(one.seen.box[2] < 1000 && one.seen.box[3] < 700, `the canvas is as large as the way: ${one.seen.box}`);
    assert.ok(one.seen.flying > 300, `grains over the page: ${one.seen.flying}`);
    assert.ok(await ink(one.seen.text) > 60, 'the row has assembled');

    // Several share one canvas and all land.
    const six = await add(true, { during: async () => {
      await page.waitForTimeout(250);
      return page.locator(SKY).count();
    } });
    assert.deepEqual(six, { seen: 1, ends: Array(6).fill(true), left: 0 });

    // The page scrolls on the way: the flight goes on to where the row is now.
    await page.addStyleTag({ content: 'main { padding-bottom: 900px }' });
    const scrolled = await add(false, { ms: 900, during: () => page.evaluate(async () => {
      await new Promise(r => setTimeout(r, 250));
      scrollTo({ top: 60, behavior: 'instant' });
    }) });
    assert.deepEqual([scrolled.ends, scrolled.left], [[true], 0]);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

    // Its row is out of sight when it is told, and comes in while the flight waits for its turn;
    // still out of sight when it leaves, there is no flight.
    for (const comes of [true, false]) {
      await page.evaluate(() => {
        window.__delay = 400;
        document.querySelector('#list').style.marginTop = '800px';
      });
      const waited = await add(false, { ms: 600, during: () => page.evaluate(async comes => {
        const out = document.querySelector('.row:last-child').getBoundingClientRect().top > innerHeight;
        await new Promise(r => setTimeout(r, 150));
        if (comes) document.querySelector('.row:last-child').scrollIntoView({ block: 'center', behavior: 'instant' });
        return out;
      }, comes) });
      assert.deepEqual(waited, { seen: true, ends: [comes], left: 0 });
      await page.evaluate(() => {
        window.__delay = 0;
        document.querySelector('#list').style.marginTop = '';
        scrollTo({ top: 0, behavior: 'instant' });
      });
    }

    // Stopped, or its row out of sight: it says so, and the row is there.
    const stopped = await add(false, { ms: 3000, during: () => page.evaluate(async () => {
      await new Promise(r => setTimeout(r, 300));
      scrollTo({ top: 600, behavior: 'instant' });
    }) });
    assert.deepEqual([stopped.ends, stopped.left], [[false], 0]);
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.evaluate(() => { window.__stop = new AbortController(); window.__signal = window.__stop.signal; });
    const aborted = await add(false, { ms: 3000, during: async () => {
      await page.waitForTimeout(300);
      await page.evaluate(() => window.__stop.abort());
    } });
    assert.deepEqual([aborted.ends, aborted.left], [[false], 0]);
    assert.equal(await page.evaluate(() => document.querySelector('#recipe').atRest()), true, 'nothing waits any more');
    await page.evaluate(() => { window.__signal = undefined; });

    // The focus goes into the row before it lands: the row shows at once.
    const focused = await add(false, { ms: 3000, during: () => page.evaluate(async () => {
      await new Promise(r => setTimeout(r, 900));
      const t = performance.now();
      document.querySelector('.row:last-child button').focus();
      const rest = await document.querySelector('#recipe').atRest();
      return [rest, performance.now() - t < 1500];
    }) });
    assert.deepEqual(focused.seen, [true, true]);

    // To an element outside any stage; and none at all with reduced motion.
    assert.deepEqual(await page.evaluate(async () => {
      const cart = Object.assign(document.createElement('p'), { textContent: 'Cart' });
      const early = transfer(document.querySelector('#open'), cart, { duration: 300 }); // before it is in the page
      document.querySelector('main').append(cart);
      const first = await early;
      return [first, await transfer(document.querySelector('#open'), cart, { duration: 300 }), document.querySelectorAll('[data-loom-sky=open], [data-loom-sky]:popover-open').length];
    }), [true, true, 0]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const still = await add(false);
    assert.deepEqual([still.ends, still.left], [[false], 0]);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'crossing');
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
      await crossing(browser, path);
      await demo(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
