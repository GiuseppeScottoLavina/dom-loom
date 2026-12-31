// A page with a strict Content-Security-Policy, the one the README gives: nothing is refused, and
// the picture is the one of the same page without a policy. The page is built, as a site is.
//   node test/csp.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { build } from 'vite';
import { available, openBrowser } from './browsers.mjs';
import { root } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The policy as it is written for the people who use DomLoom.
const POLICY = readFileSync(join(root, 'README.md'), 'utf8').match(/^Content-Security-Policy: (.+)$/m)[1];
assert.ok(POLICY.includes("img-src 'self' data:"));
const TRUSTED = `${POLICY}; require-trusted-types-for 'script'`;

const dist = mkdtempSync(join(tmpdir(), 'domloom-csp-'));
await build({ root: join(root, 'test/fixtures/csp'), configFile: false, base: './', logLevel: 'error', build: { outDir: dist, emptyOutDir: true, assetsInlineLimit: 0, target: 'es2022' } });

// Loaded before all the rest: what the policy refuses, from the first thing on.
const WATCH = `window.refused = [];
document.addEventListener('securitypolicyviolation', (e) => window.refused.push([e.effectiveDirective, e.blockedURI.slice(0, 80), e.target.localName].filter(Boolean).join(' ')));`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const servers = [];
const serve = (policy) => new Promise((resolve) => {
  const server = createServer(async (request, response) => {
    const path = request.url === '/' ? '/index.html' : request.url.split('?')[0];
    if (policy) response.setHeader('content-security-policy', policy);
    response.setHeader('content-type', TYPES[extname(path)] ?? 'text/plain');
    if (path === '/watch.js') return response.end(WATCH);
    try {
      const body = await readFile(join(dist, path));
      response.end(path === '/index.html' ? String(body).replace('<head>', '<head><script src="./watch.js"></script>') : body);
    } catch {
      response.statusCode = 404;
      response.end();
    }
  });
  servers.push(server);
  server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}/`));
});

/** In the page: its first stage at rest, as the mean light of small squares. */
async function look() {
  const stage = document.querySelector('#main');
  const canvas = stage.querySelector('canvas');
  await new Promise((resolve) => { canvas.addEventListener('effectframe', resolve, { once: true }); stage.wake(); });
  const [w, h] = [64, 64];
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  c.drawImage(canvas, 0, 0, w, h);
  const { data } = c.getImageData(0, 0, w, h);
  return Array.from({ length: w * h }, (_, i) => data[4 * i] + data[4 * i + 1] + data[4 * i + 2]);
}

let passed = 0;
const failures = [];
async function run(name) {
  const check = async (what, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS ${name}: ${what}`);
    } catch (error) {
      failures.push(what);
      console.log(`FAIL ${name}: ${what}\n     ${error.message}`);
    }
  };
  /** The page under a policy: how it looks, what it does, what was refused. */
  const visit = async (policy) => {
    const browser = await openBrowser(name, { width: 700, height: 800 });
    try {
      await browser.goto(await serve(policy));
      // However long it takes to start: four browsers at once are slow.
      await browser.eval(async () => {
        await customElements.whenDefined('loom-stage');
        await Promise.race([document.querySelector('#main').ready, new Promise((resolve) => setTimeout(resolve, 15000))]);
      });
      await sleep(1500);
      const drawn = await browser.eval(() => document.querySelector('#main').dataset.renderer);
      const seen = await browser.eval(look);
      await browser.eval(async () => {
        await window.change();
        document.querySelector('#more').click();
        document.querySelector('#ask').click();
        await new Promise((resolve) => setTimeout(resolve, 900));
      });
      const after = await browser.eval(look);
      return { drawn, seen, after, ...await browser.eval(() => ({
        refused: window.refused, dose: document.querySelector('#dose').value, turned: Boolean(document.querySelector('h2')),
        asked: document.querySelector('#window loom-stage').dataset.renderer,
      })) };
    } finally { await browser.close(); }
  };
  /** The colour a stage draws where the page shows a picture that it has made itself (blob:). */
  const picture = async (policy) => {
    const browser = await openBrowser(name, { width: 700, height: 800 });
    try {
      await browser.goto(await serve(policy));
      await sleep(2000);
      return await browser.eval(() => window.picture());
    } finally { await browser.close(); }
  };
  const same = (a, b) => {
    const off = a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 60 ? 1 : 0), 0);
    assert.ok(off <= 8, `${off} of ${a.length} squares are not the same`);
  };
  const [free, strict, trusted] = name === 'safari'
    ? [await visit(''), await visit(POLICY), await visit(TRUSTED)]
    : await Promise.all([visit(''), visit(POLICY), visit(TRUSTED)]);
  await check('the page draws and turns without a policy', () => {
    assert.deepEqual([free.drawn, free.asked, free.dose, free.turned], ['webgpu', 'webgpu', '299', true]);
  });
  for (const [what, page] of [["the README's policy", strict], ['the same with Trusted Types', trusted]]) {
    await check(`${what} refuses nothing, and the page looks the same`, () => {
      // Safari 27 reports one for a <select> as it reads the page, without DomLoom too.
      assert.deepEqual(page.refused.filter((line) => name !== 'safari' || line !== 'style-src-attr inline select'), []);
      assert.deepEqual([page.drawn, page.asked, page.dose, page.turned], ['webgpu', 'webgpu', '299', true]);
      same(free.seen, page.seen);
      same(free.after, page.after);
    });
  }
  await check('a picture the page makes is drawn with blob: in img-src and connect-src', async () => {
    const shown = POLICY.replace('data:', 'data: blob:');
    const green = ([r, g, b]) => g > 200 && r < 60 && b < 60;
    const both = await picture(shown.replace("connect-src 'self'", "connect-src 'self' blob:"));
    assert.ok(green(both), `drawn: ${both}`);
    if (name === 'chrome') return;
    // In its place there is nothing, or (Safari) its alternative text.
    const without = await picture(shown);
    assert.ok(!green(without), 'and the polyfill needs the second');
  });
  // That this test would see it: the polyfill draws through data: images.
  if (name !== 'chrome') await check('without data: images the page goes back to plain HTML at once, says why, and works', async () => {
    const browser = await openBrowser(name, { width: 700, height: 800 });
    try {
      await browser.goto(await serve(POLICY.replace(' data:', '')));
      const got = await browser.eval(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const errors = [];
        document.addEventListener('loom-fallback', (e) => errors.push(e.detail.error.message));
        await customElements.whenDefined('loom-stage');
        const main = document.querySelector('#main');
        const ready = await Promise.race([main.ready, wait(2500)]);
        // Longer than a stage waits for its first picture.
        await wait(4000);
        await window.change();
        document.querySelector('#more').click();
        document.querySelector('#ask').click();
        await wait(900);
        const asked = document.querySelector('#window loom-stage');
        const canvas = main.querySelector('canvas');
        return { ready, errors, drawn: main.dataset.renderer, canvas: Boolean(canvas), asked: [asked.dataset.renderer, getComputedStyle(asked).opacity], dose: document.querySelector('#dose').value, turned: Boolean(document.querySelector('h2')), tries: window.refused.filter((line) => line.startsWith('img-src')).length };
      });
      assert.ok(got.tries >= 1 && got.tries < 6, `refused ${got.tries} times`);
      assert.deepEqual([got.ready, got.drawn, got.canvas, got.asked, got.dose, got.turned], ['dom', 'dom', false, ['dom', '1'], '299', true]);
      assert.ok(got.errors[0]?.includes('add data: to img-src'), `${got.errors}`);
    } finally { await browser.close(); }
  });
}

try {
  for (const name of names) await run(name);
} finally {
  for (const server of servers) server.close();
  rmSync(dist, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
