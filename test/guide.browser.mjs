// The guide's pages in Chrome with WebGPU, on Chrome's own HTML-in-Canvas and on the
// polyfill: every example starts on the GPU, every example script runs, nothing logs an
// error, the stages rest, and a few examples do what their page says.
// Its links to a part of the page glide there.
//   node test/guide.browser.mjs            both paths
//   node test/guide.browser.mjs --native   only the native path (--polyfill: only the polyfill)
//   node test/guide.browser.mjs materials  only the named pages
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { launch, root, startServer } from './harness.mjs';

const only = ['native', 'polyfill'].filter((path, _, all) => !all.some((p) => process.argv.includes(`--${p}`)) || process.argv.includes(`--${path}`));
const every = readdirSync(`${root}guide`).filter((f) => f.endsWith('.html')).sort();
const named = every.filter((f) => process.argv.includes(f.replace('.html', '')));
const pages = named.length ? named : every;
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

/** Frames drawn by any stage of the page in `ms`. */
const framesDuring = (page, ms) => page.evaluate(async (ms) => {
  let n = 0;
  const count = () => n++;
  const canvases = [...document.querySelectorAll('loom-stage canvas')];
  for (const c of canvases) c.addEventListener('effectframe', count);
  await new Promise((r) => setTimeout(r, ms));
  for (const c of canvases) c.removeEventListener('effectframe', count);
  return n;
}, ms);

/** Brings a stage to the middle of the viewport and waits for it to start. */
async function show(page, selector) {
  const stage = page.locator(selector);
  await stage.evaluate((s) => s.scrollIntoView({ block: 'center' }));
  const renderer = await stage.evaluate((s) => s.ready);
  await page.waitForTimeout(500);
  return renderer;
}

/** A click where an element is drawn (the canvas takes the pointer). */
async function click(page, selector) {
  const b = await page.locator(selector).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

/** Where a section is and what the page says of it, once the page has stopped moving. */
async function landed(page, id) {
  await page.evaluate(() => new Promise((resolve) => {
    let [last, still] = [scrollY, 0];
    const frame = () => {
      still = scrollY === last ? still + 1 : 0;
      last = scrollY;
      if (still > 12) resolve();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }));
  return page.evaluate((id) => ({
    top: Math.round(document.getElementById(id).getBoundingClientRect().top),
    hash: location.hash.slice(1),
    target: document.querySelector(':target')?.id,
    marked: [...document.querySelectorAll('.sections [aria-current]')].find((a) => a.getClientRects().length)?.hash.slice(1),
  }), id);
}

/** Every position the page is at in `ms`, a frame each. */
const film = (page, ms) => page.evaluate((ms) => new Promise((resolve) => {
  const seen = [];
  const start = performance.now();
  const frame = (now) => {
    seen.push(scrollY);
    if (now - start < ms) requestAnimationFrame(frame);
    else resolve(seen);
  };
  requestAnimationFrame(frame);
}), ms);

async function run(path, browser, url) {
  for (const file of pages) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
    });
    try {
      await page.goto(`${url}guide/${file}`);
      await page.waitForTimeout(800);
      await check(`${path}, ${file}: every example starts on the GPU, its script runs, nothing logs an error, and the page rests`, async () => {
        const ids = await page.evaluate(() => [...document.querySelectorAll('.example')].map((e) => e.id));
        for (const id of ids) {
          const stages = await page.locator(`#${id} .live > loom-stage:not([page])`).count();
          for (let i = 0; i < stages; i++) assert.equal(await show(page, `#${id} .live > loom-stage:not([page]) >> nth=${i}`), 'webgpu', `${id} runs on the GPU`);
          // A page stage is plain HTML at rest; the stages inside it run on the GPU.
          if (await page.locator(`#${id} .live > loom-stage[page]`).count()) {
            assert.equal(await page.locator(`#${id} .live > loom-stage[page]`).getAttribute('data-renderer'), 'dom', `${id}: the page stage rests as HTML`);
            const inner = page.locator(`#${id} .live > loom-stage[page] loom-stage`);
            if (await inner.count()) assert.equal(await show(page, `#${id} .live > loom-stage[page] loom-stage`), 'webgpu', `${id}: the stage in the page runs on the GPU`);
          }
        }
        const shown = await page.evaluate(() => [...document.querySelectorAll('.example')].every((e) => e.querySelector('.codes figure.code')));
        assert.ok(shown, 'every example shows its code');
        await page.mouse.move(2, 2);
        await page.waitForTimeout(1200);
        assert.equal(await framesDuring(page, 600), 0, 'the stages rest');
        assert.deepEqual(errors, []);
      });

      if (path === 'native') {
        await check(`${file}: the first frame has the page's own fonts, however late a font file comes`, async () => {
          const late = await browser.newContext({ viewport: { width: 800, height: 900 }, deviceScaleFactor: 1 });
          try {
            const p = await late.newPage();
            await p.route(/\.woff2?(\?(?!.*inline).*)?$/, async (route) => {
              await new Promise((r) => setTimeout(r, 400));
              await route.continue();
            });
            await p.addInitScript(() => {
              const width = (selector) => {
                const range = document.createRange();
                range.selectNodeContents(document.querySelector(selector));
                return Math.round(range.getBoundingClientRect().width * 10) / 10;
              };
              globalThis.__widths = () => ['.mark', '.bar nav', '.menu summary', 'h1'].map((s) => `${s} ${width(s)}`).join(', ');
              const first = () => {
                if (document.body && !document.querySelector('h1')) globalThis.__empty = true;
                if (!document.querySelector('h1')) return requestAnimationFrame(first);
                globalThis.__first = __widths();
                globalThis.__waiting = [...document.fonts].filter((f) => f.status !== 'loaded' && f.status !== 'unloaded').map((f) => `${f.family} ${f.weight}`);
              };
              requestAnimationFrame(first);
            });
            await p.goto(`${url}guide/${file}`);
            await p.waitForTimeout(700);
            const seen = await p.evaluate(() => ({ empty: !!globalThis.__empty, first: __first, waiting: __waiting, last: __widths() }));
            assert.equal(seen.empty, false, 'no frame shows the page empty');
            assert.deepEqual(seen.waiting, [], 'no font is still on its way');
            assert.equal(seen.first, seen.last, 'title, menu and heading keep their shape');
          } finally {
            await late.close();
          }
        });
        await check(`${file}: before any script runs the page has its styles, its code, and its examples at their size`, async () => {
          const measure = (p) => p.evaluate(() => ({
            margin: getComputedStyle(document.body).marginTop,
            codes: document.querySelectorAll('figure.code').length,
            top: document.querySelector('.example .live')?.offsetHeight ?? 0,
            tall: document.documentElement.scrollHeight,
          }));
          const bare = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
          try {
            const [first, whole] = [await bare.newPage(), await bare.newPage()];
            await first.route(/guide\.js/, (route) => route.abort());
            for (const p of [first, whole]) await p.goto(`${url}guide/${file}`);
            await whole.waitForTimeout(500);
            const [a, b] = [await measure(first), await measure(whole)];
            assert.equal(a.margin, '0px', 'styled');
            assert.equal(a.codes, b.codes);
            assert.ok(Math.abs(a.top - b.top) <= 1, `the first example: ${a.top}px, then ${b.top}px`);
            assert.ok(Math.abs(a.tall - b.tall) <= 60, `the page: ${a.tall}px, then ${b.tall}px`);
          } finally {
            await bare.close();
          }
        });
        await check(`${file}: the page is no wider than the screen, from a small phone to a desktop, and with the text at twice its size`, async () => {
          const wide = [];
          for (const [width, size] of [[320, '100%'], [390, '100%'], [390, '200%'], [600, '100%'], [834, '100%'], [900, '100%'], [1160, '100%'], [1280, '200%']]) {
            await page.setViewportSize({ width, height: 900 });
            await page.evaluate((size) => (document.documentElement.style.fontSize = size), size);
            await page.waitForTimeout(100);
            const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
            if (over > 0) wide.push(`${width}px at ${size}: ${over}px too wide`);
          }
          await page.evaluate(() => (document.documentElement.style.fontSize = ''));
          await page.setViewportSize({ width: 1280, height: 900 });
          assert.deepEqual(wide, []);
        });
        await check(`${file}: on a phone the menu covers the page, goes to a section below itself, and shuts`, async () => {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.evaluate(() => scrollTo(0, 0));
          await page.waitForTimeout(500);
          const tall = () => page.evaluate(() => document.documentElement.scrollHeight);
          const before = await tall();
          await page.locator('.menu summary').click();
          assert.equal(await tall(), before, 'the menu moves nothing');
          const link = page.locator('.menu .sections a').nth(1);
          const id = (await link.getAttribute('href')).slice(1);
          await link.click();
          await landed(page, id);
          const [open, top, bar, marked] = await page.evaluate((id) => [document.querySelector('.menu').open, document.getElementById(id).getBoundingClientRect().top,
            document.querySelector('.menu').getBoundingClientRect().bottom, document.querySelector('.menu .sections [aria-current]')?.hash.slice(1)], id);
          assert.equal(open, false);
          assert.ok(top >= bar && top < bar + 40, `the section starts under the bar (${top}, ${bar})`);
          assert.equal(marked, id, 'the section being read is marked');
          await page.setViewportSize({ width: 1280, height: 900 });
        });
      }

      if (file === 'controls.html') {
        await check(`${path}, ${file}: a link to a section glides there, Back returns, and the reader's own scroll stops it`, async () => {
          await page.evaluate(() => scrollTo(0, 0));
          const links = page.locator('.side .sections a');
          const go = async (link) => {
            const id = (await link.getAttribute('href')).slice(1);
            const from = await page.evaluate(() => scrollY);
            const filming = film(page, 1500);
            await link.click();
            const seen = await filming;
            const there = await landed(page, id);
            const to = await page.evaluate(() => scrollY);
            const way = Math.sign(to - from);
            assert.ok(new Set(seen).size > 15, `${id}: ${new Set(seen).size} positions on the way`);
            assert.ok(seen.every((y, i) => !i || (y - seen[i - 1]) * way >= -1), `${id}: never back`);
            assert.deepEqual(there, { top: 24, hash: id, target: id, marked: id });
            return to;
          };
          const first = await go(links.nth(1));
          await go(links.last());
          await page.goBack();
          await page.waitForTimeout(300);
          assert.equal(await page.evaluate(() => scrollY), first, 'Back returns to the section before');
          await links.last().click();
          await page.waitForTimeout(200);
          await page.mouse.wheel(0, -1);
          await page.waitForTimeout(100);
          const stopped = await page.evaluate(() => scrollY);
          await page.waitForTimeout(500);
          assert.equal(await page.evaluate(() => scrollY), stopped, 'the wheel stops it');
          assert.deepEqual(errors, []);
        });
        await check(`${path}, ${file}: with reduced motion a link goes there at once`, async () => {
          await page.emulateMedia({ reducedMotion: 'reduce' });
          await page.evaluate(() => scrollTo(0, 0));
          const link = page.locator('.side .sections a').nth(4);
          const id = (await link.getAttribute('href')).slice(1);
          const filming = film(page, 500);
          await link.click();
          assert.ok(new Set(await filming).size <= 2, 'one jump');
          assert.deepEqual(await landed(page, id), { top: 24, hash: id, target: id, marked: id });
          await page.emulateMedia({ reducedMotion: null });
        });
      }
      if (file === 'materials.html') {
        await check(`${path}, ${file}: every effect draws when it is asked to, and the controls do what they say`, async () => {
          /** Frames that the example's stage draws while `act` runs and just after. */
          const drawn = async (id, act) => {
            await show(page, `#${id}-example loom-stage`);
            await page.mouse.move(2, 2);
            await page.waitForTimeout(400);
            await page.evaluate((id) => {
              window.__drawn = 0;
              document.querySelector(`#${id}-example loom-stage canvas`).addEventListener('effectframe', () => window.__drawn++);
            }, id);
            await act();
            await page.waitForTimeout(900);
            assert.ok(await page.evaluate(() => window.__drawn) > 10, `${id} moves (${await page.evaluate(() => window.__drawn)} frames)`);
          };
          const text = (selector) => page.locator(selector).textContent();
          await drawn('transport', async () => {
            await click(page, '#transport-example input');
            await page.keyboard.type('Rain');
            await page.keyboard.press('Enter');
          });
          assert.match(await text('#transport-example li:last-child'), /Rain/);
          assert.equal(await page.locator('#transport-example input').inputValue(), '');
          await show(page, '#crossing-example .live > loom-stage');
          await click(page, '#open-quay');
          await page.waitForTimeout(900);
          await click(page, '#quay-dialog [value=load]');
          await page.waitForSelector('[data-loom-sky=open]', { state: 'attached', timeout: 1000 });
          await page.waitForSelector('[data-loom-sky=open]', { state: 'detached', timeout: 3000 });
          assert.match(await text('#crossing-example li:last-child'), /Salt, 40 kg/);
          await show(page, '#trail-example .live > loom-stage >> nth=0');
          await click(page, '#trail-example li:nth-child(1) button');
          await click(page, '#trail-example li:nth-child(3) button');
          await page.waitForSelector('[data-loom-sky=open]', { state: 'attached', timeout: 1000 });
          await page.waitForFunction(() => document.querySelector('#to-pay').textContent === '€ 6.15', null, { timeout: 3000 });
          await page.waitForSelector('[data-loom-sky=open]', { state: 'detached', timeout: 3000 });
          await click(page, '#pay');
          assert.equal(await text('#to-pay'), '€ 0.00');
          await drawn('glint', () => click(page, '#raise'));
          assert.deepEqual(await page.locator('.menu-card b').allTextContents(), ['4.73', '3.99', '3.04', '1.68']);
          await drawn('splash', () => click(page, '#rain'));
          assert.equal(await text('#lake-level'), '2.33 m');
          await drawn('splash', () => click(page, '.lake p'));
          const shape = await page.locator('#organic-example path').getAttribute('d');
          await drawn('organic', () => click(page, '#organic-example label:nth-of-type(3)'));
          assert.notEqual(await page.locator('#organic-example path').getAttribute('d'), shape);
          await drawn('glass', () => click(page, '#strip-on'));
          assert.ok(await page.locator('#routes').evaluate((e) => e.scrollLeft) > 200, 'the strip moves on');
          await drawn('magnetic', async () => {
            const b = await page.locator('#magnetic-example [magnetic]').boundingBox();
            await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
          });
          const uplink = () => page.evaluate(() => [document.querySelector('#uplink').value, document.querySelector('#magnetic-example loom-stage output').textContent]);
          for (const [action, value, said] of [['boost', 76, /Signal up/], ['abort', 0, /aborted/], ['boost', 0, /Reopen/], ['reopen', 64, /on the line/]]) {
            await click(page, `#magnetic-example loom-stage [data-do=${action}]`);
            await page.waitForTimeout(300);
            const [now, text] = await uplink();
            assert.equal(now, value, action);
            assert.match(text, said);
          }
          await drawn('heat', () => click(page, '#heat-example [data-hit]'));
          assert.ok(await page.locator('#hull').evaluate((e) => e.value) < 93, 'the hit lands');
          await drawn('emissive', () => click(page, '#emissive-example [emissive]:first-child'));
          await drawn('emissive', async () => {
            await click(page, '#emissive-example [data-send]');
            await page.waitForTimeout(950); // it has gone
          });
          await drawn('hologram', () => click(page, '#hologram-example loom-stage button'));
          assert.equal(await page.locator('#deck-plan').isVisible(), true);
          await drawn('portal', () => click(page, '#sea-chart button:nth-of-type(3)'));
          assert.equal(await text('#sea-chart [aria-pressed=true]'), 'Wreck');
          assert.deepEqual(errors, []);
        });
      }
      if (file === 'effects.html') {
        await check(`${path}, ${file}: the vessel has room for its layers`, async () => {
          const width = await page.locator('#vessel-example [vessel]').evaluate((e) => e.offsetWidth);
          assert.ok(width > 200, `${width}px wide`);
        });
        await check(`${path}, ${file}: the ring of a trip has its total in the middle, and follows what the trip costs`, async () => {
          await show(page, '#ring-example .live > loom-stage');
          const middle = (selector) => page.locator(selector).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
          const [ring, total] = [await middle('#ring-example [vessel]'), await middle('.trip-ring p')];
          assert.ok(Math.hypot(ring[0] - total[0], ring[1] - total[1]) < 2, `${ring} and ${total}`);
          await page.locator('#trip-car').click();
          assert.equal(await page.locator('#trip-total').textContent(), '€ 780');
          await page.locator('#trip-nights').fill('5');
          assert.equal(await page.locator('#trip-total').textContent(), '€ 1180');
          await page.waitForTimeout(400);
          const layers = await page.locator('#ring-example [vessel] i').evaluateAll((list) => list.map((i) => [i.dataset.key, Math.round(i.style.getPropertyValue('--loom-from'))]));
          assert.deepEqual(layers, [['train', 0], ['stay', 15], ['food', 58], ['car', 75]]);
        });
      }
      if (file === 'feedback.html') {
        await check(`${path}, ${file}: a click on the middle of a header sorts the table, and the page hears it`, async () => {
          await show(page, '#table-example .live > loom-stage');
          await click(page, '#table-example th:nth-child(3)');
          await page.waitForTimeout(1300);
          assert.equal(await page.locator('#table-example .live output').textContent(), 'Sorted by Score, ascending.');
          assert.equal(await page.locator('#table-example tbody tr:first-child td').first().textContent(), 'Osei');
        });
      }
      if (file === 'transitions.html') {
        await check(`${path}, ${file}: the cut swaps the views, a scoped cut changes the entry, a discard removes`, async () => {
          await show(page, '#cut-example .live > loom-stage');
          await click(page, '#cut-example .live form button');
          await page.waitForTimeout(1300);
          assert.deepEqual(await page.evaluate(() => [document.querySelector('#cut-example form').hidden, document.querySelector('#cut-example section').hidden]), [true, false]);
          await show(page, '#scope-example .live > loom-stage');
          await click(page, '#scope-example [data-move="1"]');
          await page.waitForTimeout(900);
          assert.match(await page.locator('#scope-example article').textContent(), /Entry 2/);
          await show(page, '#discard-example .live > loom-stage');
          await click(page, '#discard-example [data-do=shatter]');
          await page.waitForTimeout(1900);
          assert.equal(await page.locator('#discard-example li').count(), 2);
          await show(page, '#reveal-example .live > loom-stage');
          await click(page, '#reveal-example .slots button:nth-child(2)');
          assert.equal(await page.locator('#reveal-example .slots button:nth-child(2)').textContent(), 'Two lanterns');
          assert.equal(await page.evaluate(() => document.querySelector('#reveal-example loom-stage').atRest()), true, 'the slot has assembled');
          // The page stage: a click on Stock turns the page, then the stage is HTML again.
          await page.locator('#page-example').evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(400);
          await page.locator('#page-example .page-nav [data-view="2"]').click();
          await page.waitForFunction(() => document.querySelector('#page-example loom-stage[page]').dataset.renderer === 'webgpu', null, { timeout: 4000 });
          await page.waitForFunction(() => document.querySelector('#page-example loom-stage[page]').dataset.renderer === 'dom', null, { timeout: 6000 });
          assert.equal(await page.locator('#page-example [data-morph=title]').textContent(), 'Stock');
          assert.equal(await page.locator('#page-example loom-stage[page] > canvas').count(), 0);
          assert.deepEqual(errors, []);
        });
      }
      if (file === 'overlays.html') {
        await check(`${path}, ${file}: a dialog opens, shuts on Escape with its value, and a menu item reaches the page`, async () => {
          await show(page, '#dialog-example .live > loom-stage');
          await click(page, '#quit');
          await page.waitForTimeout(900);
          assert.equal(await page.evaluate(() => document.querySelector('#quit-dialog').open), true);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(900);
          assert.deepEqual(await page.evaluate(() => [document.querySelector('#quit-dialog').open, document.querySelector('#quit-out').value]), [false, 'Still playing.']);
          await show(page, '#menu-example .live > loom-stage');
          await click(page, '#menu-example .live > loom-stage button');
          await page.waitForTimeout(900);
          await click(page, '#save-game');
          await page.waitForTimeout(800);
          assert.equal(await page.locator('#menu-out').textContent(), 'Game saved.');
          assert.deepEqual(errors, []);
        });
      }
      if (file === 'skins.html') {
        await check(`${path}, ${file}: a behaviour of the page's own answers the pointer`, async () => {
          await show(page, '#behaviour-example .live > loom-stage');
          const [frames] = await Promise.all([framesDuring(page, 1400), click(page, '#behaviour-example .live > loom-stage [echo]')]);
          assert.ok(frames > 40, `it draws for over a second (${frames} frames)`);
        });
        await check(`${path}, ${file}: a skin defined after its stage started draws it`, async () => {
          await show(page, '#define-example .live > loom-stage');
          assert.equal(await page.locator('#define-example .live > loom-stage').evaluate((s) => s.skin?.name), 'ember');
        });
      }
    } finally {
      await context.close();
    }
  }
}

/** From one page of the guide to the next: the text moves the way the reader goes, or just changes. */
async function turns(path, browser, url) {
  const go = async (reducedMotion) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      addEventListener('pagereveal', ({ viewTransition }) => {
        window.__turn = viewTransition ? 'other' : 'none';
        viewTransition?.ready.then(() => { window.__turn = [...viewTransition.types].join() || 'other'; }, (error) => { window.__turn = String(error); });
        viewTransition?.finished.then(() => { window.__turned = true; });
      });
    });
    const turned = async (act, title) => {
      await act();
      await page.waitForFunction((title) => document.title.startsWith(title) && window.__turn && (window.__turn === 'none' || window.__turned), title);
      return page.evaluate(() => window.__turn);
    };
    await page.goto(`${url}guide/controls.html`);
    await page.evaluate(() => scrollTo(0, 1200));
    const link = (name) => page.locator('.side .pages a', { hasText: name });
    const result = [
      await turned(() => link('Material effects').click(), 'Material effects'),
      await page.evaluate(() => scrollY),
      await turned(() => link('Getting started').click(), 'Getting started'),
      await turned(() => page.goBack(), 'Material effects'),
    ];
    await context.close();
    assert.deepEqual(errors, []);
    return result;
  };
  await check(`${path}: the text of the next page comes in from the side it is on`, async () => {
    assert.deepEqual(await go('no-preference'), ['next', 0, 'previous', 'next']);
  });
  await check(`${path}: with reduced motion the page just changes`, async () => {
    assert.deepEqual(await go('reduce'), ['none', 0, 'none', 'none']);
  });
}

const { server, url } = await startServer();
try {
  for (const path of only) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await run(path, browser, url);
      if (pages.includes('index.html')) await turns(path, browser, url);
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
