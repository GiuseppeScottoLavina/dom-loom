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

// Every suggestion can be done as it says, and ticks itself: only the one just done.
async function tries(browser, url, path) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const centre = async (selector) => {
    const box = await page.locator(selector).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const drag = async (selector, dx) => {
    const [x, y] = await centre(selector);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, { steps: 8 });
    await page.mouse.up();
  };
  const hold = async (selector) => {
    await page.mouse.move(...await centre(selector));
    await page.mouse.down();
    await page.waitForTimeout(1200);
    await page.mouse.up();
  };
  const at = (id) => page.locator(id).evaluate((el) => { el.scrollIntoView({ block: 'center' }); return el.ready; });
  const steps = {
    empty: () => hold('#loadout button[type=submit]'),
    type: () => page.locator('[name=callsign]').pressSequentially('Nightjar'),
    role: () => page.click('.segments label:nth-child(3)'),
    tab: () => page.keyboard.press('Tab'),
    altitude: async () => {
      const box = await page.locator('#altitude').boundingBox();
      await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2);
    },
    hold: async () => { await page.click('.consent'); await hold('#loadout button[type=submit]'); },
    hit: async () => { await at('#ops'); await page.click('#hit'); },
    heat: async () => { for (let i = 0; i < 3; i++) await page.click('#hit'); },
    uplink: () => page.click('#link'),
    tabs: async () => { await page.click('#tab-vitals'); await page.keyboard.press('ArrowRight'); },
    intel: () => page.click('#tab-intel'),
    abort: async () => {
      await page.click('#tab-vitals');
      await page.waitForTimeout(600);
      await page.click('#abort');
      await page.waitForTimeout(900);
      await hold('#abort-dialog button[value=abort]');
    },
    html: async () => {
      await page.waitForTimeout(1200);
      await page.click('#redeploy');
      await page.click('#hit');
      const hull = () => page.evaluate(() => [document.querySelector('#hull').value, document.querySelectorAll('#ops canvas').length, document.querySelector('#ops').dataset.renderer]);
      const [before] = await hull();
      await page.check('#drawn [value=html]');
      assert.deepEqual(await hull(), [before, 0, 'dom'], 'plain HTML at once, with its values');
      await page.click('#hit');
      assert.ok((await hull())[0] < before, 'and it works');
      await page.check('#drawn [value=gpu]');
    },
    page: async () => { await at('#roster'); await page.click('[data-page="2"]'); },
    sort: async () => { for (let i = 0; i < 2; i++) { await page.click('#roster-table th:nth-child(5) button'); await page.waitForTimeout(900); } },
    header: async () => { await page.focus('#roster-table th:nth-child(3) button'); await page.keyboard.press('Enter'); },
    crates: async () => { await at('#req'); await page.click('[aria-controls=crates][data-step="1"]'); },
    exfil: async () => { await page.locator('[name=exfil]').pressSequentially('ra'); await page.keyboard.press('Escape'); },
    add: async () => { await page.locator('#tag-input').pressSequentially('Thermite'); await page.keyboard.press('Enter'); },
    remove: async () => { await page.waitForTimeout(1200); await page.click('#tags li:first-child button'); },
    file: () => page.setInputFiles('[name=intel]', { name: 'map.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }),
    ping: async () => { await at('#comms'); await page.click('#ping'); },
    alarm: () => page.click('#breach'),
    decrypt: () => page.click('#decrypt'),
    replay: async () => { await at('#archive'); await page.click('#ops-strip article:first-child .replay'); },
    arrows: async () => {
      await page.click('#strip-next');
      const spent = await page.evaluate(() => {
        const next = document.querySelector('#strip-next');
        for (let i = 0; i < 12; i++) next.click();
        const at = document.querySelector('#ops-strip');
        return [next.hasAttribute('data-spent'), at.scrollLeft < at.scrollWidth - at.clientWidth - 8];
      });
      assert.deepEqual(spent, [true, true], 'the arrow goes with the click that leads to the end, before the strip gets there');
      await page.waitForTimeout(900);
      const end = await page.evaluate(() => { const s = document.querySelector('#ops-strip'); return s.scrollWidth - s.clientWidth - s.scrollLeft; });
      assert.ok(Math.abs(end) <= 1, `it stops at its end: ${end}`);
      await page.evaluate(() => document.querySelector('#ops-strip').scrollTo({ left: 0, behavior: 'instant' }));
    },
    swipe: async () => { await page.waitForTimeout(700); await drag('#ops-strip', -160); },
    split: () => drag('#archive [split] > hr', -400),
  };
  try {
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    await page.waitForTimeout(800);
    const done = () => page.evaluate(() => [...document.querySelectorAll('[data-try][data-done]')].map((li) => li.dataset.try));
    const all = await page.evaluate(() => [...document.querySelectorAll('[data-try]')].map((li) => li.dataset.try));
    assert.deepEqual([...all].sort(), Object.keys(steps).sort());
    const expected = [];
    for (const [name, act] of Object.entries(steps)) {
      await act();
      await page.waitForSelector(`[data-try="${name}"][data-done]`, { state: 'attached', timeout: 8000 }).catch(() => assert.fail(`${name} did not tick`));
      expected.push(name);
      assert.deepEqual((await done()).sort(), [...expected].sort(), `after ${name}`);
    }
    assert.match(await page.textContent('#tried'), new RegExp(`^All ${all.length} tried`));
    assert.deepEqual(errors, []);
    console.log('ok', path, 'every suggestion ticks');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  await Promise.all((process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']).map(async (path) => {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      for (const size of [[1440, 900, false], [820, 1180, true], [390, 844, true], [320, 640, true]]) await check(browser, url, path, size);
      await tries(browser, url, path);
    } finally { await browser.close(); }
  }));
} finally { await server.close(); }
