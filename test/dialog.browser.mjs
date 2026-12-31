// Overlays in dialogs, in Chrome with WebGPU, on Chrome's own HTML-in-Canvas and on the
// polyfill: an overlay born in a closed dialog opens on a picture of its own size, and
// overlay="zoom" opens and closes at scale, with clicks that land where they are seen.
//   node test/dialog.browser.mjs            both paths
//   node test/dialog.browser.mjs --native   only the native path (or --polyfill)
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const only = process.argv.includes('--native') ? ['native'] : process.argv.includes('--polyfill') ? ['polyfill'] : ['native', 'polyfill'];
const results = [];

async function check(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`  FAIL ${name}\n       ${error.message.split('\n').join('\n       ')}`);
  }
}

async function open(browser, url, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1, ...options });
  if (options.noGpu) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
  await page.goto(`${url}test/fixtures/dialog.html`);
  const renderer = options.noGpu ? 'dom' : 'webgpu';
  await page.waitForFunction((r) => [...document.querySelectorAll('loom-stage')].every((s) => s.dataset.renderer === r), renderer, { timeout: 20000 });
  await page.waitForTimeout(300);
  return page;
}

const frames = (page, dialog) => page.evaluate((d) => window.__frames.filter((f) => f.dialog === d), dialog);

async function run(path, browser, url) {
  console.log(`\n${path}`);
  const page = await open(browser, url);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await check(`${path}: an overlay born in a closed dialog opens on a picture of its own size`, async () => {
    assert.deepEqual(await page.evaluate(() => { const c = document.querySelector('#line canvas'); return [c.width, c.height]; }), [1, 1], 'closed, the canvas has no size');
    await page.evaluate(() => { window.__frames = []; document.querySelector('#line').showModal(); });
    await page.waitForTimeout(1200);
    const opening = (await frames(page, 'line')).filter((f) => f.open > 0.001);
    assert.ok(opening.length > 5, `opening frames: ${opening.length}`);
    const wrong = opening.filter((f) => Math.abs(f.canvas[0] - f.content[0]) > 1 || Math.abs(f.canvas[1] - f.content[1]) > 1);
    assert.deepEqual(wrong.map((f) => `${f.open.toFixed(3)}: ${f.canvas} for ${f.content}`), [], 'no frame of the opening at another size');
    assert.ok(opening[0].content[0] > 400, `the content has its width (${opening[0].content})`);
    await page.evaluate(() => document.querySelector('#line').close());
  });

  await check(`${path}: overlay="zoom" opens at scale, and a click during the zoom lands on the control shown there`, async () => {
    await page.evaluate(() => { window.__frames = []; document.querySelector('#zoom').showModal(); });
    // A frame in the middle of the opening.
    await page.waitForFunction(() => { const f = window.__frames.at(-1); return f && f.from === 5 && f.open > 0.15 && f.open < 0.8; }, null, { timeout: 4000 });
    const probe = await page.evaluate(() => {
      const stage = document.querySelector('#zoom loom-stage');
      const s = 0.94 + 0.06 * window.__frames.at(-1).open;
      const c = stage.querySelector('canvas').getBoundingClientRect();
      const b = document.querySelector('#zoom-ok').getBoundingClientRect();
      // The right end of the button, where the zoom moves it most: where it is seen now.
      const at = { x: b.right - 6 - c.left, y: b.top + b.height / 2 - c.top };
      const seen = { x: c.width / 2 + (at.x - c.width / 2) * s, y: c.height / 2 + (at.y - c.height / 2) * s };
      const mapped = stage.mapPoint(seen);
      return { s, at, seen, mapped, page: { x: seen.x + c.left, y: seen.y + c.top } };
    });
    assert.ok(probe.s < 0.99, `mid-zoom (scale ${probe.s})`);
    assert.ok(probe.mapped && Math.hypot(probe.mapped.x - probe.at.x, probe.mapped.y - probe.at.y) < 3,
      `the mapper sends the point seen (${probe.seen.x.toFixed(1)}, ${probe.seen.y.toFixed(1)}) to the control (${JSON.stringify(probe.mapped)} for ${probe.at.x.toFixed(1)}, ${probe.at.y.toFixed(1)})`);
    const all = await frames(page, 'zoom');
    assert.ok(all.every((f) => f.from === 5), 'drawn as a zoom');
    // A real click where the button is seen: it submits the form, which closes at scale.
    await page.mouse.click(probe.page.x, probe.page.y);
    await page.waitForFunction(() => !document.querySelector('#zoom').open, null, { timeout: 4000 });
    assert.equal(await page.evaluate(() => document.querySelector('#zoom').returnValue), 'ok');
    assert.ok((await frames(page, 'zoom')).some((f) => f.closing && f.open < 0.5), 'it closed at scale');
  });

  for (const how of ['requestClose', 'Escape']) {
    await check(`${path}: overlay="zoom" closes at scale on ${how}, then the dialog closes`, async () => {
      await page.evaluate(() => { window.__frames = []; document.querySelector('#zoom').showModal(); });
      await page.waitForTimeout(900);
      await page.evaluate(() => (window.__frames = []));
      if (how === 'Escape') await page.keyboard.press('Escape');
      else await page.evaluate(() => document.querySelector('#zoom').requestClose());
      await page.waitForTimeout(60);
      assert.equal(await page.evaluate(() => document.querySelector('#zoom').open), true, 'still open while it closes');
      await page.waitForFunction(() => !document.querySelector('#zoom').open, null, { timeout: 4000 });
      // The opening may still settle in its last frames; from the first closing frame on, all close at scale.
      const all = await frames(page, 'zoom');
      const closing = all.slice(all.findIndex((f) => f.closing));
      assert.ok(closing.length > 3, `closing frames: ${closing.length}`);
      // (The last one, shut, is drawn between the end of the motion and the dialog's close.)
      assert.ok(closing.every((f) => f.from === 5 && (f.closing || f.open < 0.02)), 'every frame after it closes at scale');
      assert.ok(closing.at(-1).open < 0.1, `it shut before the dialog closed (${closing.at(-1).open})`);
    });
  }

  await check(`${path}: a double click on the button that closes a dialog submits its form once`, async () => {
    await page.evaluate(() => {
      window.__submits = 0;
      document.querySelector('#zoom form').addEventListener('submit', () => window.__submits++);
      document.querySelector('#zoom').showModal();
    });
    await page.waitForTimeout(900);
    const ok = await page.evaluate(() => {
      const r = document.querySelector('#zoom-ok').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
    await page.mouse.click(...ok);
    await page.waitForTimeout(60);
    assert.equal(await page.evaluate(() => document.querySelector('#zoom').open), true, 'still open while it closes');
    await page.mouse.click(...ok);
    await page.waitForFunction(() => !document.querySelector('#zoom').open, null, { timeout: 4000 });
    assert.equal(await page.evaluate(() => window.__submits), 1);
    // The second press is over: a click of the page's own code is not part of it.
    assert.equal(await page.evaluate(() => {
      const button = document.body.appendChild(document.createElement('button'));
      let clicks = 0;
      button.addEventListener('click', () => clicks++);
      button.click();
      button.remove();
      return clicks;
    }), 1, 'a script can click right after');
  });

  await check(`${path}: stage.reopen() opens a dialog back while it shuts, with what was put in it, and does nothing to one that is open or closed`, async () => {
    const got = await page.evaluate(async () => {
      const dialog = document.querySelector('#line');
      const stage = dialog.querySelector('loom-stage');
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const until = async (test) => { const end = performance.now() + 4000; while (!test() && performance.now() < end) await new Promise(requestAnimationFrame); };
      let closes = 0;
      dialog.addEventListener('close', () => closes++);
      const closed = stage.reopen();
      dialog.showModal();
      await wait(900);
      const open = stage.reopen();
      window.__frames = [];
      dialog.requestClose('first');
      await until(() => window.__frames.some((f) => f.closing && f.open < 0.7));
      const at = window.__frames.at(-1).open;
      const input = dialog.querySelector('input');
      input.value = 'Squid';
      const back = stage.reopen();
      const passes = dialog.style.pointerEvents;
      const from = window.__frames.length;
      await wait(1200);
      const after = window.__frames.slice(from);
      const still = [dialog.open, input.value, closes, dialog.returnValue];
      // Its next press counts, and it closes as ever.
      dialog.querySelector('button').click();
      await until(() => !dialog.open);
      await wait(50);
      return { closed, open, at, back, passes, first: after[0]?.open, lowest: Math.min(...after.map((f) => f.open)), closing: after.filter((f) => f.closing).length, still, end: [dialog.open, dialog.returnValue, closes] };
    });
    assert.deepEqual([got.closed, got.open, got.back], [false, false, true], 'whether it was shutting');
    assert.ok(got.at > 0.05 && got.at < 0.7, `called while it shut (${got.at})`);
    assert.ok(got.lowest > got.at - 0.25 && got.lowest > 0.02, `from where it was (${got.at}, then no lower than ${got.lowest})`);
    assert.equal(got.closing, 0, 'no more shutting');
    assert.equal(got.passes, '', 'it takes presses');
    assert.deepEqual(got.still, [true, 'Squid', 0, ''], 'open, with the new content, and never closed');
    assert.deepEqual(got.end, [false, 'saved', 1], 'then it closes once');
  });

  await check(`${path}: a finger that came down in a dialog and lifts after it has closed presses nothing of the page`, async () => {
    const touched = await open(browser, url, { hasTouch: true });
    const cdp = await touched.context().newCDPSession(touched);
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touched.evaluate(() => {
      window.__under = 0;
      document.body.insertAdjacentHTML('beforeend', '<button id="under" style="position: fixed; inset: 0; width: 100%; height: 100%">Under</button>');
      document.querySelector('#under').addEventListener('click', () => window.__under++);
    });
    const at = await touched.evaluate(async () => {
      document.querySelector('#zoom').showModal();
      await new Promise((resolve) => setTimeout(resolve, 900));
      const r = document.querySelector('#zoom-ok').getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });
    // On a button, and beside the panel; closed at once by a script, and with its motion.
    for (const [name, point, how] of [['a button, close()', at, 'close'], ['beside it, close()', { x: 20, y: 20 }, 'close'], ['a button, requestClose()', at, 'requestClose']]) {
      await touched.evaluate(async () => {
        const dialog = document.querySelector('#zoom');
        if (!dialog.open) dialog.showModal();
        await new Promise((resolve) => setTimeout(resolve, 700));
      });
      await touch('touchStart', point);
      await touched.evaluate((call) => document.querySelector('#zoom')[call](), how);
      await touched.waitForFunction(() => !document.querySelector('#zoom').open, null, { timeout: 4000 });
      await touch('touchEnd');
      await touched.waitForTimeout(200);
      assert.equal(await touched.evaluate(() => window.__under), 0, `${name}: the page took the click`);
      // The next tap is one of its own.
      await touched.touchscreen.tap(point.x, point.y);
      await touched.waitForTimeout(100);
      assert.equal(await touched.evaluate(() => { const n = window.__under; window.__under = 0; return n; }), 1, `${name}: the next tap reaches the page`);
    }
    await touched.close();
  });

  await check(`${path}: nothing throws`, async () => {
    assert.deepEqual(errors, []);
  });
  await page.close();

  // What each frame shows of an overlay, from the call that opens it: whether it can be seen, who
  // draws it, and how far it is open (the last frame the skin drew).
  const watch = (p, id, ms) => p.evaluate(async ([id, ms]) => {
    const host = document.querySelector(id);
    const stage = host.querySelector('loom-stage');
    const seen = [];
    window.__frames = [];
    const from = performance.now();
    if (host.localName === 'dialog') host.showModal();
    else document.querySelector(`[popovertarget="${host.id}"]`).click();
    while (performance.now() - from < ms) {
      await new Promise(requestAnimationFrame);
      seen.push({ at: Math.round(performance.now() - from), seen: getComputedStyle(stage).opacity !== '0', renderer: stage.dataset.renderer, open: window.__frames.at(-1)?.open ?? null });
    }
    return seen;
  }, [id, ms]);
  const lazyPage = async (init) => {
    const p = await browser.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
    if (init) await p.addInitScript(init);
    await p.goto(`${url}test/fixtures/dialog-lazy.html`);
    await p.waitForTimeout(400);
    return p;
  };

  for (const id of ['#lazy', '#menu']) {
    await check(`${path}: a lazy ${id === '#lazy' ? 'dialog' : 'popover'} opens once, the first time and the second: nothing shows before it`, async () => {
      // Compiled once, so that the start is quick.
      const warm = await open(browser, url);
      await warm.close();
      const p = await lazyPage();
      for (const time of ['first', 'second']) {
        const all = await watch(p, id, 1500);
        const shown = all.filter((f) => f.seen);
        assert.ok(shown.length > 10, `${time}: it shows`);
        assert.deepEqual(shown.filter((f) => f.renderer !== 'webgpu').slice(0, 3), [], `${time}: never as HTML`);
        assert.ok(shown[0].open !== null && shown[0].open < 0.3, `${time}: from shut (${JSON.stringify(shown[0])})`);
        const back = shown.findIndex((f, i) => i && f.open < shown[i - 1].open - 0.05);
        assert.equal(back, -1, `${time}: it only opens (${JSON.stringify(shown.slice(Math.max(0, back - 1), back + 2))})`);
        await p.evaluate((sel) => { const host = document.querySelector(sel); host.close ? host.close() : host.hidePopover(); }, id);
        await p.waitForTimeout(200);
      }
      await p.close();
    });
  }

  await check(`${path}: a lazy dialog whose GPU is slow shows as HTML, works, and does not open again`, async () => {
    const p = await lazyPage(() => {
      const make = GPUDevice.prototype.createRenderPipelineAsync;
      GPUDevice.prototype.createRenderPipelineAsync = async function (desc) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return make.call(this, desc);
      };
    });
    const all = await watch(p, '#lazy', 1200);
    const first = all.find((f) => f.seen);
    assert.ok(first && first.at < 900, `seen after ${first?.at} ms`);
    assert.equal(first.renderer, 'dom');
    await p.waitForFunction(() => document.querySelector('#lazy loom-stage').dataset.renderer === 'webgpu', null, { timeout: 20000 });
    await p.waitForTimeout(500);
    assert.deepEqual((await frames(p, 'lazy')).filter((f) => f.open < 0.999), [], 'no opening once it is there');
    await p.click('#save');
    await p.waitForTimeout(900);
    assert.deepEqual(await p.evaluate(() => { const d = document.querySelector('#lazy'); return [d.open, d.returnValue]; }), [false, 'saved']);
    await p.close();
  });

  await check(`${path}: with reduced motion, overlay="zoom" opens at once`, async () => {
    const reduced = await open(browser, url, { reducedMotion: 'reduce' });
    await reduced.evaluate(() => { window.__frames = []; document.querySelector('#zoom').showModal(); });
    await reduced.waitForTimeout(600);
    const moving = (await frames(reduced, 'zoom')).filter((f) => f.open > 0.001 && f.open < 0.999);
    assert.deepEqual(moving, [], 'no frame of an animation');
    assert.equal(await reduced.evaluate(() => document.querySelector('#zoom').open), true);
    await reduced.close();
  });

  await check(`${path}: without WebGPU, overlay="zoom" fades in`, async () => {
    const plain = await open(browser, url, { noGpu: true });
    const fade = await plain.evaluate(() => {
      document.querySelector('#zoom').showModal();
      const cs = getComputedStyle(document.querySelector('#zoom loom-stage'));
      return { property: cs.transitionProperty, opacity: Number(cs.opacity) };
    });
    assert.equal(fade.property, 'opacity');
    await plain.waitForTimeout(400);
    assert.equal(await plain.evaluate(() => Number(getComputedStyle(document.querySelector('#zoom loom-stage')).opacity)), 1);
    // It closes at once there: nothing to open back.
    assert.deepEqual(await plain.evaluate(() => {
      const dialog = document.querySelector('#zoom');
      const before = dialog.querySelector('loom-stage').reopen();
      dialog.requestClose();
      return [before, dialog.open, dialog.querySelector('loom-stage').reopen()];
    }), [false, false, false]);
    await plain.close();
  });
}

const { server, url } = await startServer();
try {
  for (const path of only) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await run(path, browser, url);
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
