// End-to-end checks of the water ([water]), the vessel ([vessel]) and the frame cap (fps) in
// Chrome with WebGPU, on Chrome's own HTML-in-Canvas and on the polyfill.
//   node test/effects-g.browser.mjs            both paths
//   node test/effects-g.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const only = process.argv.includes('--native') ? ['native'] : ['native', 'polyfill'];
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

async function open(browser, url, { reduced = false, noGpu = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  if (noGpu) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
  });
  await page.goto(`${url}test/fixtures/effects-g.html`);
  const renderers = await page.evaluate(() =>
    customElements.whenDefined('loom-stage').then(() => Promise.all([...document.querySelectorAll('loom-stage')].map((s) => s.ready))));
  await page.waitForTimeout(1100); // the boot sweep
  return { page, context, errors, renderers };
}

const framesDuring = (page, ms, id) => page.evaluate(async ({ ms, id }) => {
  const canvas = document.querySelector(`${id} canvas`);
  let n = 0;
  const count = () => n++;
  canvas.addEventListener('effectframe', count);
  await new Promise((r) => setTimeout(r, ms));
  canvas.removeEventListener('effectframe', count);
  return n;
}, { ms, id });

const amount = (page, id) => page.evaluate((id) => document.querySelector(id).behavior('waters').amount, id);
const until = async (what, fn, limit = 9000) => {
  const started = Date.now();
  while (Date.now() - started < limit) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`${what}: not in ${limit} ms`);
};

/** The colour in the middle of the vessel, at a share of its height (0 the bottom, 1 the top). */
async function layerAt(page, share) {
  const b = await page.locator('#tank [vessel]').boundingBox();
  const png = await page.screenshot({ clip: { x: b.x + 30, y: b.y + b.height - 2 - share * (b.height - 12), width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const ctx = new OffscreenCanvas(1, 1).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}
/** The colours of the ring at some shares of its length, clockwise from twelve o'clock, in the middle of it; `at`: 0 its inner edge, 1 its outer. */
async function ringAt(page, shares, at = 0.5) {
  const b = await page.locator('#dial [vessel]').boundingBox();
  const png = await page.screenshot({ clip: b });
  return page.evaluate(async ([b64, shares, at]) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return shares.map((share) => {
      const angle = share * 2 * Math.PI;
      const from = 60 + 30 * at;
      return [...ctx.getImageData(Math.floor(90 + from * Math.sin(angle)), Math.floor(90 - from * Math.cos(angle)), 1, 1).data.slice(0, 3)];
    });
  }, [png.toString('base64'), shares, at]);
}
const near = (a, b, d = 6) => a.every((v, i) => Math.abs(v - b[i]) <= d);
const FISH = [228, 175, 88];
const CORN = [142, 163, 123];
const EGG = [206, 120, 84];

const mix = (page, layers) => page.evaluate((layers) => {
  document.querySelector('#slot').innerHTML = `<div vessel="mix" aria-hidden="true">${layers.map(([key, share, color]) =>
    `<i data-key="${key}" style="--share: ${share}; background: ${color}"></i>`).join('')}</div>`;
}, layers);

async function run(path, browser, url) {
  console.log(`\n${path}`);
  const { page, context, errors, renderers } = await open(browser, url);

  await check(`${path}: every stage is drawn by the compositor, on the right path`, async () => {
    assert.deepEqual(renderers, Array(5).fill('webgpu'));
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('loom-stage')].map((s) => s.dataset.mode)), Array(5).fill(path));
  });

  await check(`${path}: the page's fps caps a stage, and a stage's own wins`, async () => {
    assert.deepEqual(await page.evaluate(() => ['#lake', '#fast'].map((s) => document.querySelector(s).fps)), [30, 60]);
    await page.mouse.move(700, 700);
    await page.mouse.move(702, 702);
    await until('the water moves', async () => (await amount(page, '#lake')) === 1);
    const capped = await framesDuring(page, 2000, '#lake');
    assert.ok(capped >= 40 && capped <= 63, `${capped} frames in 2 s with fps="30"`);
    await page.mouse.move(700, 700);
    await page.evaluate(() => { document.querySelector('#lake').fps = 10; });
    const slower = await framesDuring(page, 2000, '#lake');
    assert.ok(slower >= 12 && slower <= 23, `${slower} frames in 2 s once it is set to 10`);
    await page.evaluate(() => { document.querySelector('#lake').fps = null; });
    assert.equal(await page.evaluate(() => document.querySelector('#lake').fps), 30);
  });

  await check(`${path}: a click under water reaches the button that is shown there`, async () => {
    const b = await page.locator('#b').boundingBox();
    await page.mouse.click(b.x + 12, b.y + 20);
    await page.mouse.click(b.x - 12, b.y + 20);
    assert.deepEqual(await page.evaluate(() => window.__log.splice(0)), ['b', 'a']);
  });

  await check(`${path}: the water calms down when the user does nothing, then no frame is drawn; a move wakes it`, async () => {
    await page.mouse.move(700, 720);
    await until('rest', async () => (await amount(page, '#lake')) === 0);
    await page.waitForTimeout(200);
    assert.equal(await framesDuring(page, 1000, '#lake'), 0);
    await page.mouse.move(690, 710);
    await page.waitForTimeout(400);
    assert.ok((await framesDuring(page, 500, '#lake')) > 5);
  });

  await check(`${path}: water behind a modal dialog and water below the screen draw nothing`, async () => {
    assert.equal(await framesDuring(page, 500, '#deep'), 0, 'below the screen');
    await page.evaluate(() => document.querySelector('#over').showModal());
    await page.waitForTimeout(500);
    await page.mouse.move(600, 600);
    assert.equal(await framesDuring(page, 600, '#lake'), 0, 'behind the dialog');
    await page.evaluate(() => document.querySelector('#over').close());
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(700);
    assert.ok((await framesDuring(page, 500, '#deep')) > 5, 'in sight after a scroll');
    assert.equal(await framesDuring(page, 500, '#lake'), 0, 'and the other one, now above it, rests');
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(300);
  });

  await check(`${path}: a vessel rests on its layers, pours to the new ones and rests again`, async () => {
    assert.equal(await framesDuring(page, 500, '#tank'), 0);
    assert.ok(near(await layerAt(page, 0.4), FISH) && near(await layerAt(page, 0.65), CORN) && near(await layerAt(page, 0.9), EGG));
    await mix(page, [['fish', 20, '#e4af58'], ['corn', 60, '#8ea37b'], ['egg', 20, '#ce7854']]);
    assert.ok(near(await layerAt(page, 0.3), FISH), 'just after the change it still shows the old level');
    assert.ok((await framesDuring(page, 500, '#tank')) > 8, 'it moves');
    await until('the vessel rests', async () => (await framesDuring(page, 250, '#tank')) === 0);
    assert.ok(near(await layerAt(page, 0.3), CORN) && near(await layerAt(page, 0.1), FISH) && near(await layerAt(page, 0.9), EGG));
    await page.evaluate(() => { document.querySelector('#tank [data-key="fish"]').style.setProperty('--share', '60'); document.querySelector('#tank [data-key="corn"]').style.setProperty('--share', '20'); });
    assert.ok((await framesDuring(page, 500, '#tank')) > 8, 'a share set in place pours too');
  });

  await check(`${path}: a new layer falls in as a stream, from the rim, and the vessel is full again`, async () => {
    await until('the vessel rests', async () => (await framesDuring(page, 250, '#tank')) === 0);
    const OIL = [74, 168, 255];
    await mix(page, [['fish', 40, '#e4af58'], ['corn', 10, '#8ea37b'], ['oil', 40, '#4aa8ff'], ['egg', 10, '#ce7854']]);
    // Under the rim there is only air, and the stream: its bluest pixel over a few frames.
    let seen = false;
    for (let i = 0; i < 12 && !seen; i++) {
      const b = await page.locator('#tank [vessel]').boundingBox();
      const png = await page.screenshot({ clip: { x: b.x + 10, y: b.y + 5, width: b.width - 20, height: 1 } });
      seen = await page.evaluate(async ([b64, oil]) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const ctx = new OffscreenCanvas(bitmap.width, 1).getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const { data } = ctx.getImageData(0, 0, bitmap.width, 1);
        let wide = 0;
        for (let i = 0; i < data.length; i += 4) if (oil.every((v, k) => Math.abs(v - data[i + k]) < 60)) wide++;
        return wide >= 4 && wide < 30;
      }, [png.toString('base64'), OIL]);
    }
    assert.ok(seen, 'a stream in the colour of the new layer');
    await until('the vessel rests', async () => (await framesDuring(page, 250, '#tank')) === 0);
    assert.ok(near(await layerAt(page, 0.7), OIL) && near(await layerAt(page, 0.2), FISH) && near(await layerAt(page, 0.95), EGG));
  });

  await check(`${path}: a ring fills clockwise from twelve o'clock, as thick as it says, around what stands in it`, async () => {
    const VOID = (await ringAt(page, [0.9]))[0];
    const colours = await ringAt(page, [0.01, 0.25, 0.48, 0.52, 0.78, 0.82, 0.99]);
    [FISH, FISH, FISH, CORN, CORN, VOID, VOID].forEach((c, i) => assert.ok(near(colours[i], c), `${i}: ${colours[i]}`));
    assert.ok(!near(VOID, FISH, 40) && !near(VOID, CORN, 40), 'the last fifth is empty');
    // Darker there, as a tube is.
    for (const at of [0.1, 0.9]) assert.ok(near((await ringAt(page, [0.25], at))[0], FISH, 40), 'from edge to edge');
    for (const at of [-0.1, 1.1]) assert.ok(!near((await ringAt(page, [0.25], at))[0], FISH, 40), 'and no further');
    await page.locator('#total').click();
    assert.deepEqual(await page.evaluate(() => window.__log.splice(0)), ['total']);
  });

  await check(`${path}: what a ring gains runs down it from twelve o'clock, and it rests full, closed on itself`, async () => {
    await page.evaluate(() => { document.querySelector('#dial [vessel]').insertAdjacentHTML('beforeend', '<i data-key="oil" style="--share: 20; background: #4aa8ff"></i>'); });
    const OIL = [74, 168, 255];
    let fell = false;
    for (let i = 0; i < 14 && !fell; i++) {
      // Where there is only air until the ring is full: the stream is in it, thinner than the ring.
      const across = await Promise.all([0.1, 0.25, 0.37, 0.5, 0.63, 0.75, 0.9].map((at) => ringAt(page, [0.97], at)));
      const blue = across.filter(([c]) => near(c, OIL, 70)).length;
      fell = blue > 0 && blue < 5;
    }
    assert.ok(fell, 'a stream in the colour of the new layer');
    await until('the ring rests', async () => (await framesDuring(page, 250, '#dial')) === 0);
    const colours = await ringAt(page, [0.01, 0.48, 0.52, 0.78, 0.82, 0.99]);
    [FISH, FISH, CORN, CORN, OIL, OIL].forEach((c, i) => assert.ok(near(colours[i], c), `${i}: ${colours[i]}`));
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#dial i')].map((i) => i.style.getPropertyValue('--loom-from'))), ['0', '50', '80']);
  });

  await check(`${path}: a ring is a glass tube, and the drawing and the CSS at rest are the same`, async () => {
    const ring = page.locator('#dial [vessel]');
    // An odd size, half a pixel lower: the middle of the ring is the middle of a pixel, and a row of
    // it had a wrong angle (angleOf, core/shader.js); and the browser paints the box on whole pixels.
    await ring.evaluate((el) => { el.style.setProperty('--side', '181px'); el.style.marginBlock = '0.5px'; });
    await page.waitForTimeout(400);
    const { x, y } = await ring.boundingBox();
    const clip = { x: Math.floor(x + 0.5), y: Math.floor(y + 0.5), width: 181, height: 181 };
    const shot = async () => (await page.screenshot({ clip })).toString('base64');
    const rest = await shot();
    // The compositor draws it once more, with nothing that moves.
    await page.evaluate(async () => {
      const vessels = document.querySelector('#dial').behavior('vessels');
      vessels.flow = () => {};
      for (const state of vessels.states.values()) state.moving = true;
      document.querySelector('#dial').wake();
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    });
    assert.ok((await framesDuring(page, 250, '#dial')) > 4, 'it is drawn');
    const drawn = await shot();
    await page.evaluate(() => {
      const vessels = document.querySelector('#dial').behavior('vessels');
      delete vessels.flow;
      for (const state of vessels.states.values()) state.moving = false;
      Object.assign(document.querySelector('#dial [vessel]').style, { marginBlock: '' }).removeProperty('--side');
    });
    const seen = await page.evaluate(async (shots) => {
      const [rest, drawn] = await Promise.all(shots.map(async (b64) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      }));
      const { width: w, height: h } = rest;
      const [outer, thick] = [w / 2, w / 6]; // see the fixture
      let far = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const [dx, dy] = [x + 0.5 - w / 2, y + 0.5 - h / 2];
        const across = Math.hypot(dx, dy) - outer + thick;
        // Not the edges of the ring, nor where one colour ends and the next begins.
        const turn = ((Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1) * 100;
        if (across < 2 || across > thick - 2 || [0, 50, 80, 100].some((end) => Math.abs(turn - end) < 1.5)) continue;
        for (let c = 0; c < 3; c++) far = Math.max(far, Math.abs(rest.data[(y * w + x) * 4 + c] - drawn.data[(y * w + x) * 4 + c]));
      }
      // The light of the tube on one ray: `at` 0..1 from its inner edge.
      const light = (angle, at) => {
        const r = outer - thick + at * thick;
        const i = (Math.floor(h / 2 - Math.cos(angle) * r) * w + Math.floor(w / 2 + Math.sin(angle) * r)) * 4;
        return (rest.data[i] + rest.data[i + 1] + rest.data[i + 2]) / 3;
      };
      const ray = (angle) => [0.07, 0.5, 0.725, 0.93].map((at) => Math.round(light(angle, at)));
      return { far, lit: ray(-Math.PI / 4), dark: ray((3 * Math.PI) / 4) };
    }, [rest, drawn]);
    console.log(`       drawing and CSS at most ${seen.far} of 255 apart`);
    assert.ok(seen.far <= 6, `no jump when it comes to rest (${seen.far} of 255)`);
    for (const [inner, middle, , rim] of [seen.lit, seen.dark]) assert.ok(inner < middle - 10 && rim < middle - 10, `darker at its edges ${JSON.stringify(seen)}`);
    assert.ok(seen.lit[2] > seen.lit[1] + 25, `a reflection on the upper left ${JSON.stringify(seen)}`);
    assert.ok(Math.abs(seen.dark[2] - seen.dark[1]) < 12, `and none across from it ${JSON.stringify(seen)}`);
  });

  await check(`${path}: a ring gauge has no line across it when its middle is the middle of a pixel`, async () => {
    await page.evaluate(async () => {
      const stage = document.createElement('loom-stage');
      stage.id = 'gauge';
      stage.innerHTML = '<div style="display: flex"><meter ring min="0" max="100" value="60" style="flex: none; min-width: 0; width: 61px; height: 61px"></meter></div>';
      document.querySelector('#dial').after(stage);
      await stage.ready;
      stage.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(1500);
    const png = await page.locator('#gauge meter').screenshot();
    const apart = await page.evaluate(async (b64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const row = (y) => ctx.getImageData(0, y, bitmap.width, 1).data;
      const [above, middle] = [row(29), row(30)];
      return [bitmap.width, bitmap.height, Math.max(...middle.map((v, i) => Math.abs(v - above[i])))];
    }, png.toString('base64'));
    assert.deepEqual(apart.slice(0, 2), [61, 61]);
    assert.ok(apart[2] < 40, `its middle row is like the one above (${apart[2]} of 255 apart)`);
    await page.evaluate(() => document.querySelector('#gauge').remove());
  });

  await check(`${path}: no errors`, async () => assert.deepEqual(errors, []));
  await context.close();

  await check(`${path}: with reduced motion nothing moves, and the vessel is right at once`, async () => {
    const still = await open(browser, url, { reduced: true });
    await still.page.mouse.move(500, 500);
    await still.page.waitForTimeout(300);
    assert.equal(await framesDuring(still.page, 700, '#lake'), 0);
    await mix(still.page, [['corn', 100, '#8ea37b']]);
    await still.page.waitForTimeout(250);
    assert.ok(near(await layerAt(still.page, 0.3), CORN));
    await still.page.evaluate(() => { document.querySelector('#dial i').style.setProperty('--share', '20'); });
    await still.page.waitForTimeout(250);
    const [first, second, empty] = await ringAt(still.page, [0.18, 0.22, 0.52]);
    assert.ok(near(first, FISH) && near(second, CORN) && !near(empty, CORN, 40), 'and so is a ring');
    assert.deepEqual(still.errors, []);
    await still.context.close();
  });

  await check(`${path}: without WebGPU the page is plain HTML with the same layers`, async () => {
    const plain = await open(browser, url, { noGpu: true });
    assert.deepEqual(plain.renderers, Array(5).fill('dom'));
    assert.ok(near(await layerAt(plain.page, 0.4), FISH) && near(await layerAt(plain.page, 0.9), EGG));
    await mix(plain.page, [['corn', 100, '#8ea37b']]);
    await plain.page.waitForTimeout(150);
    assert.ok(near(await layerAt(plain.page, 0.3), CORN));
    await plain.page.evaluate(() => { document.querySelector('#dial i').style.setProperty('--share', '20'); });
    await plain.page.waitForTimeout(150);
    const [first, second, empty] = await ringAt(plain.page, [0.18, 0.22, 0.52]);
    assert.ok(near(first, FISH) && near(second, CORN) && !near(empty, CORN, 40), 'a ring too: its layers follow each other');
    assert.deepEqual(plain.errors, []);
    await plain.context.close();
  });
}

const { server, url } = await startServer();
for (const path of only) {
  const browser = await launch({ polyfill: path === 'polyfill' });
  try {
    await run(path, browser, url);
  } finally {
    await browser.close();
  }
}
await server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
