// The demo page as a page: the panel comes before the suggestions on a phone, nothing is cut
// off, fingers get targets of about 44 px, the start does not shift the layout.
//   node test/demo.browser.mjs            both paths
//   node test/demo.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function check(browser, url, path, [width, height, hasTouch]) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.addInitScript(() => {
      window.shift = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    const seen = await page.evaluate(() => {
      const shown = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('dialog, [popover], [aria-hidden=true]');
      const box = (el) => el.getBoundingClientRect();
      const small = [...document.querySelectorAll('#demo-page :is(a[href], button, input, select, summary)')].filter(shown).map((el) => {
        const target = el.matches('[type=radio], [type=checkbox]') ? el.closest('label') : el;
        return { link: el.matches('nav[aria-label=breadcrumb] a'), name: el.id || el.textContent.trim() || el.name, w: Math.round(box(target).width), h: Math.round(box(target).height) };
      });
      return {
        shift: window.shift,
        over: document.documentElement.scrollWidth - innerWidth,
        table: document.querySelector('.table-wrap').scrollWidth - document.querySelector('.table-wrap').clientWidth,
        // Per section: is the panel over what to try?
        first: [...document.querySelectorAll('.layout')].map((l) => box(l.querySelector('.panel')).bottom <= box(l.querySelector('.more')).top),
        split: [...document.querySelectorAll('h1 span, .pitch span')].filter((s) => box(s).height > 1.5 * parseFloat(getComputedStyle(s).lineHeight)).map((s) => s.textContent),
        keys: [...document.querySelectorAll('.with-keys')].some(shown),
        small,
      };
    });
    assert.ok(seen.shift < 0.1, `layout shift ${seen.shift}`);
    assert.ok(seen.over <= 0, `the page is ${seen.over} px too wide`);
    assert.ok(seen.table <= 0, `the roster is ${seen.table} px too wide`);
    assert.deepEqual(seen.split, [], 'a slanted title stays on one line');
    assert.equal(seen.keys, !hasTouch, 'hints about keys and hover only with a mouse');
    assert.deepEqual([...new Set(seen.first)], [width <= 920], 'on a narrow screen the panel comes before the suggestions');
    // A link in the breadcrumb is as wide as its word.
    const min = hasTouch ? 40 : 24;
    assert.deepEqual(seen.small.filter((t) => t.h < min || t.w < (t.link ? 24 : min)), [], `targets under ${min} px`);

    // The archive's arrows: only the ones with something to show, and the focus is never lost.
    await page.locator('#archive').scrollIntoViewIfNeeded();
    const spent = () => page.evaluate(() => ['strip-prev', 'strip-next'].map((id) => document.getElementById(id).hasAttribute('data-spent')));
    assert.deepEqual(await spent(), [true, false]);
    for (let i = 0; i < 6 && !(await spent())[1]; i++) {
      await page.click('#strip-next');
      await page.waitForTimeout(700);
    }
    assert.deepEqual(await spent(), [false, true]);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'strip-prev');
    assert.deepEqual(errors, []);
    console.log('ok', path, width);
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  await Promise.all((process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']).map(async (path) => {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      for (const size of [[1440, 900, false], [820, 1180, true], [390, 844, true], [320, 640, true]]) await check(browser, url, path, size);
    } finally { await browser.close(); }
  }));
} finally { await server.close(); }
