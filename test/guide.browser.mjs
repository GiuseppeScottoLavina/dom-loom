// The guide's pages in Chrome with WebGPU, on Chrome's own HTML-in-Canvas and on the
// polyfill: every example starts on the GPU, every example script runs, nothing logs an
// error, the stages rest, and a few examples do what their page says.
//   node test/guide.browser.mjs            both paths
//   node test/guide.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { launch, root, startServer } from './harness.mjs';

const only = process.argv.includes('--native') ? ['native'] : ['native', 'polyfill'];
const pages = readdirSync(`${root}guide`).filter((f) => f.endsWith('.html')).sort();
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
          if (stages) assert.equal(await show(page, `#${id} .live > loom-stage:not([page])`), 'webgpu', `${id} runs on the GPU`);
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
          await page.waitForTimeout(300);
          const [open, top, bar, marked] = await page.evaluate((id) => [document.querySelector('.menu').open, document.getElementById(id).getBoundingClientRect().top,
            document.querySelector('.menu').getBoundingClientRect().bottom, document.querySelector('.menu .sections [aria-current]')?.hash.slice(1)], id);
          assert.equal(open, false);
          assert.ok(top >= bar && top < bar + 40, `the section starts under the bar (${top}, ${bar})`);
          assert.equal(marked, id, 'the section being read is marked');
          await page.setViewportSize({ width: 1280, height: 900 });
        });
      }

      if (file === 'effects.html') {
        await check(`${path}, ${file}: the vessel has room for its layers`, async () => {
          const width = await page.locator('#vessel-example [vessel]').evaluate((e) => e.offsetWidth);
          assert.ok(width > 200, `${width}px wide`);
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
