// The demo's Archive strip gets its pictures ready before a finger drags it: only on a touch
// screen and only over the polyfill, once for each time it comes into view, when the page
// has stopped scrolling. The hint is a pointer that comes and goes and does not bubble.
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const { server, url } = await startServer();

async function hints(browser, touch) {
  const context = await browser.newContext({ viewport: { width: 1194, height: 800 }, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.seen = [];
    window.moved = 0;
    addEventListener('scroll', () => { window.moved = performance.now(); }, { capture: true });
    for (const type of ['pointerover', 'pointerout']) {
      addEventListener(type, (e) => {
        if (!e.isTrusted && e.target.id === 'ops-strip') window.seen.push({ type, bubbles: e.bubbles, rest: performance.now() - window.moved });
      }, { capture: true });
    }
  });
  try {
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), touch);
    const visit = async () => {
      await page.evaluate(() => document.querySelector('#archive').scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.waitForFunction(() => document.querySelector('#archive').dataset.renderer === 'webgpu');
      await page.waitForTimeout(1500);
      return page.evaluate(() => window.seen.splice(0));
    };
    const first = await visit();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(500);
    const again = await visit();
    assert.deepEqual(errors, []);
    return [first, again];
  } finally { await context.close(); }
}

try {
  for (const polyfill of [false, true]) {
    const browser = await launch({ polyfill });
    try {
      for (const touch of [true, false]) {
        const name = `${polyfill ? 'polyfill' : 'native'}, ${touch ? 'touch' : 'mouse'}`;
        for (const seen of await hints(browser, touch)) {
          assert.deepEqual(seen.map((e) => e.type), polyfill && touch ? ['pointerover', 'pointerout'] : [], name);
          for (const e of seen) {
            assert.equal(e.bubbles, false, name);
            assert.ok(e.rest >= 190, `${name}: the page is still (${e.rest} ms)`);
          }
        }
        console.log('ok', name);
      }
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
