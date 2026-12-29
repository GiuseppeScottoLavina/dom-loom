// A select's list, in Chrome with WebGPU, on Chrome's own HTML-in-Canvas and on the
// polyfill: with no room under the select in its stage, the list opens over the page in a
// popover anchored to the select (the page does not move), takes clicks where it is seen
// and shuts with motion; with room, it opens inside the stage. A menu shuts with motion.
// What shuts takes no press: the page under it does.
//   node test/select.browser.mjs            both paths
//   node test/select.browser.mjs --native   only the native path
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
    console.log(`  FAIL ${name}\n       ${(error.stack ?? error.message).split('\n').join('\n       ')}`);
  }
}

async function open(browser, url, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1, ...options });
  if (options.noGpu) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
  await page.goto(`${url}test/fixtures/select.html`);
  const renderer = options.noGpu ? 'dom' : 'webgpu';
  await page.waitForFunction((r) => [...document.querySelectorAll('body > loom-stage')].every((s) => s.dataset.renderer === r), renderer, { timeout: 20000 });
  await page.waitForTimeout(300);
  return page;
}

const box = (page, selector) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom };
}, selector);
const float = '#toolbar [data-loom-float]';
const isOpen = (page, selector) => page.evaluate((s) => Boolean(document.querySelector(s)?.matches(':popover-open')), selector);
const frames = (page, host) => page.evaluate((h) => window.__frames.filter((f) => f.host === h), host);
const center = (b) => [b.x + b.width / 2, b.y + b.height / 2];

async function openSort(page) {
  await page.evaluate(() => (window.__frames = []));
  await page.mouse.click(...center(await box(page, '#sort')));
  await page.waitForFunction((s) => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
  await page.waitForTimeout(700);
}

async function checkTouch(path, browser, url, noGpu) {
  await check(`${path}: touch picks a suggestion, suppresses the native picker and follows the first navigation tap`, async () => {
    const touch = await open(browser, url, { hasTouch: true, noGpu });
    try {
      await touch.evaluate(() => {
        window.events = [];
        const select = document.querySelector('#sort');
        select.addEventListener('focus', () => events.push('focus'));
        window.selectInputs = [];
        window.selectChanges = [];
        select.addEventListener('input', () => selectInputs.push(select.value));
        select.addEventListener('change', () => selectChanges.push(select.value));
        const form = document.createElement('form');
        form.id = 'select-form';
        document.body.append(form);
        select.name = 'sort';
        select.setAttribute('form', form.id);
        document.addEventListener('touchend', e => {
          if (e.target === select) events.push(e.defaultPrevented ? 'cancelled' : 'native');
        });
        document.body.insertAdjacentHTML('beforeend', '<a href="#next" style="position:fixed;right:20px;top:20px">Next</a>');
      });
      await touch.fill('#map', 'Har');
      const suggestion = touch.locator('[role=option]:visible').first();
      await suggestion.waitFor({ timeout: 4000 });
      // Reproduce Safari's extra mouse event even on engines that suppress it.
      await suggestion.evaluate(el => {
        el.addEventListener('touchend', () => {
          window.pressCancelled = !el.dispatchEvent(new MouseEvent('mousedown', {
            bubbles: true, cancelable: true, button: 0,
          }));
        }, { once: true });
      });
      await suggestion.tap();
      assert.equal(await touch.evaluate(() => window.pressCancelled), true, 'the compatibility press must not blur the combobox');
      assert.deepEqual(await touch.evaluate(() => window.__changes), ['Harbour']);
      assert.equal(await touch.inputValue('#map'), 'Harbour');
      await touch.waitForFunction(s => !document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      await touch.evaluate(() => document.querySelector('#sort').focus());
      assert.equal(await touch.evaluate(() => document.activeElement.id === 'sort'), false);
      const trigger = touch.locator('#sort + [data-loom-select-trigger]');
      await touch.locator('input[aria-label=Search]').focus();
      await touch.keyboard.press('Tab');
      assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
      await touch.keyboard.press('Enter');
      await touch.waitForFunction(s => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      await touch.keyboard.press('Escape');
      await touch.waitForFunction(s => !document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      // Activate the keyboard list and commit one option through the trigger.
      await touch.keyboard.press('Enter');
      await touch.waitForFunction(s => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      await touch.keyboard.press('ArrowDown');
      await touch.keyboard.press('Enter');
      await touch.waitForFunction(s => !document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      assert.equal(await touch.inputValue('#sort'), 'price-desc');

      // Tap the native select's visible location. A correctly aligned trigger
      // must receive this gesture even though the form control itself is inert.
      const nativeBox = await box(touch, '#sort');
      const triggerBox = await box(touch, '#sort + [data-loom-select-trigger]');
      for (const key of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(nativeBox[key] - triggerBox[key]) <= 1, `touch trigger matches select ${key}`);
      }
      await touch.touchscreen.tap(...center(nativeBox));
      await touch.waitForFunction(s => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      await touch.waitForTimeout(500);
      await touch.locator(`${float} [role=option][data-value=name]`).tap();
      await touch.waitForFunction(s => !document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      assert.equal(await touch.inputValue('#sort'), 'name');
      assert.deepEqual(await touch.evaluate(() => window.selectInputs), ['price-desc', 'name']);
      assert.deepEqual(await touch.evaluate(() => window.selectChanges), ['price-desc', 'name']);
      assert.equal(await touch.evaluate(() => new FormData(document.querySelector('#select-form')).get('sort')), 'name');

      await touch.touchscreen.tap(...center(await box(touch, '#sort')));
      await touch.waitForFunction(s => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      assert.deepEqual(await touch.evaluate(() => window.events), []);
      await touch.tap('a[href="#next"]');
      await touch.waitForURL(url => url.hash === '#next', { timeout: 3000 });
      await touch.waitForFunction(s => !document.querySelector(s)?.matches(':popover-open'), float, { timeout: 3000 });
    } finally {
      await touch.close();
    }
  });
}

/** What a finger presses is a button over the select: many come with a view, and none is laid out alone. */
async function checkPlaces(path, browser, url, noGpu) {
  await check(`${path}: on touch each select has its button exactly over it, wherever it is, and twelve of them do not have the page laid out for each`, async () => {
    const page = await open(browser, url, { hasTouch: true, noGpu });
    try {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;
      const before = await layouts();
      await page.evaluate(() => {
        const select = (id) => `<select id="${id}" aria-label="${id}"><option>One</option><option>Two</option></select>`;
        const box = document.createElement('div');
        box.id = 'places';
        box.innerHTML = `<p>${select('plain')}</p><table><tr><td style="padding:9px;position:relative">${select('cell')}</td></tr></table>
          <div style="transform:scale(.8);transform-origin:0 0">${select('scaled')}</div><div id="shut" hidden>${select('later')}</div>
          ${Array.from({ length: 8 }, (_, i) => `<div style="padding-left:${i * 7}px">${select(`row${i}`)}</div>`).join('')}`;
        document.querySelector('#toolbar .loom-source').prepend(box);
      });
      await page.waitForTimeout(500);
      const count = (await layouts()) - before;
      assert.ok(count < 40, `layouts for twelve selects: ${count}`);
      const off = () => page.evaluate(() => [...document.querySelectorAll('#places select')].map((select) => {
        const trigger = select.nextElementSibling;
        const [a, b] = [select, trigger].map((el) => el.getBoundingClientRect());
        const shown = getComputedStyle(trigger).visibility === 'visible';
        return { id: select.id, trigger: trigger.matches('[data-loom-select-trigger]'), shown, by: Math.max(...['x', 'y', 'width', 'height'].map((side) => Math.abs(a[side] - b[side]))) };
      }));
      const wrong = (list, hidden = []) => list.filter((s) => !s.trigger || s.shown === hidden.includes(s.id) || (s.shown && s.by > 0.6));
      assert.deepEqual(wrong(await off(), ['later']), []);
      await page.evaluate(() => { document.querySelector('#shut').hidden = false; });
      await page.waitForTimeout(300);
      assert.deepEqual(wrong(await off()), [], 'one shown later, and those it moves');
      await page.evaluate(() => document.querySelector('#places').insertAdjacentHTML('afterbegin', '<p style="height:43px">Comes before them</p>'));
      await page.waitForTimeout(300);
      assert.deepEqual(wrong(await off()), [], 'moved by what comes before them');
      // While a row comes in, its filter makes it the one its trigger's place counts from.
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.textContent = '@keyframes come-in { from { filter: blur(3px); transform: translateY(12px); } }';
        document.head.append(style);
        const row = (id, css = '') => `<div style="${css}"><select id="${id}" aria-label="${id}"><option>One</option></select></div>`;
        document.querySelector('#places').insertAdjacentHTML('beforeend', row('styled', 'animation: come-in .4s') + row('scripted') + row('cancelled'));
        const [, cancelled] = ['scripted', 'cancelled'].map((id) => document.getElementById(id).parentElement.animate([{ filter: 'blur(3px)' }, { filter: 'blur(0)' }], 400));
        setTimeout(() => cancelled.cancel(), 200);
      });
      await page.waitForTimeout(900);
      assert.deepEqual(wrong(await off()), [], 'in rows that came in with a filter');
    } finally {
      await page.close();
    }
  });
}

/** Row after row, faster than a list shuts: what a press finds then is what will be there. */
async function checkShutting(path, browser, url) {
  for (const kind of ['touch', 'mouse']) {
    await check(`${path}: ${kind === 'touch' ? 'a tap' : 'a click'} on a list that shuts does not change the value just picked: it opens the select under it`, async () => {
      const page = await open(browser, url, { hasTouch: kind === 'touch' });
      const press = (at) => (kind === 'touch' ? page.touchscreen.tap(...at) : page.mouse.click(...at));
      const option = (n) => box(page, `${float} .loom-listbox:not([hidden]) [role=option]:nth-child(${n})`).then(center);
      const shown = (text) => page.waitForFunction(([s, t]) => {
        const host = document.querySelector(s);
        return host?.matches(':popover-open') && host.querySelector('.loom-listbox:not([hidden]) [role=option]')?.textContent === t;
      }, [float, text], { timeout: 4000 });
      try {
        await page.evaluate(() => {
          const sort = document.querySelector('#sort').getBoundingClientRect();
          const source = document.querySelector('#toolbar').source;
          source.insertAdjacentHTML('beforeend', `<div style="padding:8px 0 0 ${sort.x - source.getBoundingClientRect().x - parseFloat(getComputedStyle(source).paddingLeft)}px"><select id="second" aria-label="Second">${['One', 'Two', 'Three', 'Four', 'Five'].map((o) => `<option>${o}</option>`).join('')}</select></div>`);
        });
        await page.waitForTimeout(400);
        const second = center(await box(page, '#second'));
        for (const gap of [40, 110, 180]) {
          await page.evaluate(() => {
            document.querySelector('#sort').value = 'price';
            document.querySelector('#second').value = 'One';
            window.__changes = [];
          });
          await press(center(await box(page, '#sort')));
          await shown('Price, low to high');
          await page.waitForTimeout(600);
          const list = await box(page, float);
          assert.ok(list.y < second[1] && list.bottom > second[1] && list.x < second[0], 'the list is over the second select');
          await press(await option(4));
          await page.waitForTimeout(gap);
          assert.equal(await isOpen(page, float), true, `still open while it shuts, after ${gap} ms`);
          await press(second);
          assert.deepEqual(await page.evaluate(() => [document.querySelector('#sort').value, window.__changes]), ['weight', ['weight']], `pressed after ${gap} ms`);
          await shown('One');
          await page.waitForTimeout(600);
          await press(await option(3));
          assert.deepEqual(await page.evaluate(() => [document.querySelector('#second').value, window.__changes]), ['Three', ['weight', 'Three']], 'the list that opened takes its press');
          await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
        }
        // A double press on an option: the second one was not for what is under the list.
        await page.evaluate(() => {
          document.querySelector('#sort').value = 'price';
          window.__changes = [];
          window.__under = 0;
          document.querySelector('#form').addEventListener('click', () => window.__under++);
        });
        await press(center(await box(page, '#sort')));
        await shown('Price, low to high');
        await page.waitForTimeout(600);
        const last = await option(4);
        const form = await box(page, '#form');
        assert.ok(last[1] > form.y && last[0] < form.x + form.width, 'the option is over the next stage');
        await press(last);
        await page.waitForTimeout(90);
        await press(last);
        await page.waitForTimeout(700);
        assert.deepEqual(await page.evaluate(() => [document.querySelector('#sort').value, window.__changes, window.__under]), ['weight', ['weight'], 0]);
        await press(last);
        assert.equal(await page.evaluate(() => window.__under), 1, 'a later one is');
      } finally {
        await page.close();
      }
    });
  }

  await check(`${path}: while a list folds in its stage, what was under it takes the presses`, async () => {
    const page = await open(browser, url);
    try {
      await page.evaluate(() => {
        window.__under = 0;
        const button = document.createElement('button');
        button.id = 'under';
        button.textContent = 'Under the list';
        button.style.cssText = 'display:block;margin-top:14px;height:60px;width:200px';
        button.addEventListener('click', () => window.__under++);
        document.querySelector('#form').source.append(button);
      });
      await page.waitForTimeout(300);
      await page.mouse.click(...center(await box(page, '#region')));
      await page.waitForTimeout(500);
      const list = await box(page, '#form .loom-listbox:not([hidden])');
      const under = center(await box(page, '#under'));
      assert.ok(list.y < under[1] && list.bottom > under[1], 'the list is over the button');
      await page.mouse.click(...center(await box(page, '#form .loom-listbox [role=option]:nth-child(3)')));
      await page.waitForFunction(() => document.querySelector('#form .loom-listbox').hidden, null, { polling: 'raf', timeout: 4000 });
      await page.mouse.click(...under);
      assert.deepEqual(await page.evaluate(() => [document.querySelector('#region').value, window.__under]), ['Asia Pacific', 1]);
    } finally {
      await page.close();
    }
  });
}

/** Trusted touches: Chrome cancels the press by itself once the page scrolls. */
async function checkScroll(path, browser, url, noGpu) {
  await check(`${path}: a finger that scrolls from a select or a suggestions field opens no list, a tap does`, async () => {
    const page = await open(browser, url, { hasTouch: true, isMobile: true, noGpu });
    try {
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
      const lists = () => page.evaluate(() => [...document.querySelectorAll('.loom-listbox')].filter((l) => l.checkVisibility()).length);
      for (const [selector, opener] of [['#sort', '#sort + [data-loom-select-trigger]'], ['#map', '#map']]) {
        await page.evaluate(() => { scrollTo({ top: 0, behavior: 'instant' }); document.activeElement?.blur(); });
        await page.waitForTimeout(200);
        const [x, y] = center(await box(page, selector));
        await touch('touchStart', [{ x, y }]);
        await page.waitForTimeout(150);
        assert.equal(await lists(), 0, `${selector}: the finger is down, nothing opens`);
        for (let d = 8; d <= 160; d += 8) await touch('touchMove', [{ x, y: y - d }]);
        await touch('touchEnd', []);
        await page.waitForTimeout(400);
        assert.ok(await page.evaluate(() => scrollY) > 40, `${selector}: the page scrolled`);
        assert.equal(await lists(), 0, `${selector}: still closed after the scroll`);
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await page.waitForTimeout(400);
        await page.touchscreen.tap(x, y);
        await page.waitForFunction((s) => document.querySelector(s).getAttribute('aria-expanded') === 'true', opener, { timeout: 4000 });
        await page.waitForTimeout(500);
        assert.equal(await lists(), 1);
        // A second tap shuts a select's list; a field keeps its own while the caret moves.
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(600);
        assert.equal(await page.getAttribute(opener, 'aria-expanded'), String(selector === '#map'));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(600);
        assert.equal(await lists(), 0);
      }
    } finally { await page.close(); }
  });
  await check(`${path}: a select opens as the mouse presses, a suggestions field on a click, typing or an arrow, not on focus alone`, async () => {
    const page = await open(browser, url, { noGpu });
    try {
      const expanded = () => page.getAttribute('#map', 'aria-expanded');
      await page.focus('#map');
      await page.waitForTimeout(200);
      assert.equal(await expanded(), 'false', 'focus alone');
      await page.keyboard.press('ArrowDown');
      assert.equal(await expanded(), 'true', 'an arrow');
      await page.keyboard.press('Escape');
      assert.equal(await expanded(), 'false');
      await page.click('#map');
      assert.equal(await expanded(), 'true', 'a click on the field that already has the focus');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      const shown = () => page.evaluate(() => [...document.querySelectorAll('[data-for-select]')].filter((l) => l.checkVisibility()).length);
      await page.mouse.move(...center(await box(page, '#sort')));
      await page.mouse.down();
      assert.equal(await shown(), 1, 'the press opens it');
      await page.mouse.up();
      await page.waitForTimeout(500);
      assert.equal(await shown(), 1, 'its release leaves it open');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'sort');
    } finally { await page.close(); }
  });
}

async function run(path, browser, url) {
  console.log(`\n${path}`);
  const page = await open(browser, url);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await check(`${path}: with no room in its stage, the list opens over the page and nothing moves`, async () => {
    const stage = await box(page, '#toolbar');
    const below = await box(page, '#form');
    await openSort(page);
    assert.deepEqual(await box(page, '#toolbar'), stage, 'the stage keeps its size');
    assert.deepEqual(await box(page, '#form'), below, 'the content under it stays where it is');
    const select = await box(page, '#sort');
    const host = await box(page, float);
    assert.ok(Math.abs(host.y - (select.bottom + 6)) < 1.5, `anchored under the select (${host.y} for ${select.bottom})`);
    assert.ok(host.width >= select.width - 0.5, `at least as wide as the select (${host.width} for ${select.width})`);
    assert.equal(await page.evaluate((s) => document.querySelector(s).querySelectorAll('[role=option]').length, float), 5);
    const opening = await frames(page, 'float');
    assert.ok(opening.filter((f) => f.open > 0.02 && f.open < 0.98).length > 3, `it opens with motion (${opening.length} frames)`);
    assert.ok(opening.every((f) => f.from === 3), 'from the edge next to the select');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sort', 'the select keeps the focus');
  });

  await check(`${path}: a click on an option where it is seen picks it, and the list shuts with motion`, async () => {
    await page.evaluate(() => { window.__frames = []; window.__changes = []; });
    const option = await page.evaluate((s) => {
      const r = document.querySelector(s).querySelectorAll('[role=option]')[2].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, float);
    await page.mouse.move(option.x, option.y);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.up();
    assert.equal(await page.evaluate(() => document.querySelector('#sort').value), 'name');
    assert.deepEqual(await page.evaluate(() => window.__changes), ['name']);
    assert.equal(await isOpen(page, float), true, 'still open while it shuts');
    await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
    const closing = (await frames(page, 'float')).filter((f) => f.closing);
    assert.ok(closing.length > 3, `closing frames: ${closing.length}`);
  });

  for (const how of ['Escape', 'a click outside']) {
    await check(`${path}: ${how} shuts the list with motion`, async () => {
      await openSort(page);
      await page.evaluate(() => (window.__frames = []));
      if (how === 'Escape') await page.keyboard.press('Escape');
      else await page.mouse.click(900, 650);
      assert.equal(await isOpen(page, float), true, 'still open while it shuts');
      await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
      assert.ok((await frames(page, 'float')).filter((f) => f.closing).length > 3, 'closing frames');
    });
  }

  await check(`${path}: while a list shuts, the page under it takes the presses`, async () => {
    await openSort(page);
    const seen = await page.evaluate((s) => new Promise((resolve) => {
      const host = document.querySelector(s);
      const r = host.getBoundingClientRect();
      const under = document.createElement('button');
      under.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`;
      document.body.append(under);
      const at = (k) => document.elementFromPoint(r.x + r.width / 2, r.y + r.height * k);
      const open = [0.1, 0.9].map((k) => host.contains(at(k)));
      window.__frames = [];
      const look = () => {
        const { open: k, closing } = window.__frames.at(-1) ?? {};
        if (!closing || k > 0.7) return requestAnimationFrame(look);
        const shutting = { shown: at(k / 2) === under, gone: at(k + 0.15) === under, open: host.matches(':popover-open') };
        host.addEventListener('toggle', () => {
          under.remove();
          resolve({ open, shutting });
        }, { once: true });
      };
      document.querySelector(s).querySelectorAll('[role=option]')[1].click();
      look();
    }), float);
    assert.deepEqual(seen.open, [true, true], 'open, the list takes every press');
    assert.deepEqual(seen.shutting, { shown: true, gone: true, open: true });
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate((s) => document.querySelector(s).style.pointerEvents, float), '', 'nothing of it is left');
  });

  await check(`${path}: opened again while it shuts, it opens back`, async () => {
    await openSort(page);
    const select = center(await box(page, '#sort'));
    await page.mouse.click(...select);
    await page.waitForTimeout(40);
    await page.mouse.click(...select);
    await page.waitForTimeout(900);
    assert.equal(await isOpen(page, float), true);
    const last = (await frames(page, 'float')).at(-1);
    assert.ok(!last || last.open > 0.98, `open (${last?.open})`);
    await page.keyboard.press('Escape');
    await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
  });

  await check(`${path}: with room under the select, the list opens inside its stage`, async () => {
    const stage = await box(page, '#form');
    await page.mouse.click(...center(await box(page, '#region')));
    await page.waitForTimeout(500);
    const inside = await page.evaluate(() => {
      const list = [...document.querySelectorAll('#form .loom-listbox')].find((l) => !l.hidden);
      return Boolean(list) && document.querySelector('#form').source.contains(list);
    });
    assert.ok(inside, 'the list is in the stage');
    assert.equal(await page.evaluate(() => document.querySelector('#form [data-loom-float]')), null, 'no popover');
    assert.deepEqual(await box(page, '#form'), stage);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  });

  await check(`${path}: choosing a menu item shuts the menu with motion`, async () => {
    await page.mouse.click(...center(await box(page, '#menu-button')));
    await page.waitForFunction(() => document.querySelector('#menu').matches(':popover-open'), null, { timeout: 4000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => (window.__frames = []));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(30);
    assert.equal(await isOpen(page, '#menu'), true, 'still open while it shuts');
    await page.waitForFunction(() => !document.querySelector('#menu').matches(':popover-open'), null, { timeout: 4000 });
    assert.ok((await frames(page, 'menu')).filter((f) => f.closing).length > 3, 'closing frames');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-button', 'the focus is back on the button');
  });

  await check(`${path}: a double click on a menu item does it once, and presses nothing under it`, async () => {
    await page.evaluate(() => {
      window.__saved = window.__under = 0;
      document.querySelector('#menu-save').addEventListener('click', () => window.__saved++);
    });
    let item;
    for (const [gap, times] of [[0, 1], [60, 2], [140, 3]]) {
      await page.mouse.click(...center(await box(page, '#menu-button')));
      await page.waitForFunction(() => document.querySelector('#menu').matches(':popover-open'), null, { timeout: 4000 });
      await page.waitForTimeout(800);
      item = center(await box(page, '#menu-save'));
      await page.evaluate(([x, y]) => {
        document.querySelector('#under-menu')?.remove();
        const under = document.createElement('button');
        under.id = 'under-menu';
        under.style.cssText = `position:fixed;left:${x - 40}px;top:${y - 30}px;width:80px;height:60px`;
        under.addEventListener('click', () => window.__under++);
        document.body.append(under);
      }, item);
      await page.mouse.click(...item);
      await page.waitForTimeout(gap);
      await page.mouse.click(...item);
      await page.waitForFunction(() => !document.querySelector('#menu').matches(':popover-open'), null, { timeout: 4000 });
      assert.deepEqual(await page.evaluate(() => [window.__saved, window.__under]), [times, 0], `the second click ${gap} ms after the first`);
      await page.waitForTimeout(400);
    }
    await page.mouse.click(...item);
    assert.equal(await page.evaluate(() => window.__under), 1, 'what is under it takes a press again');
    await page.evaluate(() => document.querySelector('#under-menu').remove());
  });

  await check(`${path}: in a list that scrolls, the keys scroll it to the option, and the light stays inside it`, async () => {
    await page.evaluate(() => { const s = document.querySelector('#sort'); for (let i = 0; i < 12; i++) s.add(new Option(`Extra ${i}`, `x${i}`)); });
    await openSort(page);
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(400);
    await page.evaluate(() => (window.__options = []));
    await page.waitForTimeout(100);
    const seen = await page.evaluate((s) => {
      const list = document.querySelector(s).querySelector('.loom-listbox');
      const option = list.querySelectorAll('[role=option]')[9];
      const l = list.getBoundingClientRect();
      const o = option.getBoundingClientRect();
      return { scrollTop: list.scrollTop, inside: o.top >= l.top - 0.5 && o.bottom <= l.bottom + 0.5 };
    }, float);
    assert.ok(seen.scrollTop > 0 && seen.inside, `the option is in view (${JSON.stringify(seen)})`);
    // The list scrolls the option half away: the light follows it and stops at the list's edge.
    await page.evaluate(() => (window.__options = []));
    // Half of the option under the list's bottom edge.
    await page.evaluate((s) => {
      const list = document.querySelector(s).querySelector('.loom-listbox');
      const option = list.querySelectorAll('[role=option]')[9];
      list.scrollTop = option.offsetTop + option.offsetHeight / 2 - list.clientHeight;
    }, float);
    await page.waitForTimeout(400);
    const drawn = await page.evaluate((s) => {
      const list = document.querySelector(s).querySelector('.loom-listbox');
      const canvas = document.querySelector(`${s} canvas`).getBoundingClientRect();
      const l = list.getBoundingClientRect();
      const bottom = l.top - canvas.top + list.clientTop + list.clientHeight;
      return { bottom, past: window.__options.filter((o) => o.float && o.rect[1] + o.rect[3] > bottom + 0.5).length, frames: window.__options.length };
    }, float);
    assert.ok(drawn.frames > 0, 'the light is drawn on the half that shows');
    assert.equal(drawn.past, 0, `no light past the list's edge (${JSON.stringify(drawn)})`);
    await page.keyboard.press('Escape');
    await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
    await page.evaluate(() => { const s = document.querySelector('#sort'); while (s.options.length > 5) s.remove(5); });
  });

  await check(`${path}: a combobox's list with no room opens over the page, picks with the keys, shuts with motion`, async () => {
    const stage = await box(page, '#toolbar');
    await page.evaluate(() => { window.__frames = []; window.__changes = []; });
    await page.click('#map');
    await page.keyboard.type('a');
    await page.waitForFunction((s) => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
    await page.waitForTimeout(700);
    assert.deepEqual(await box(page, '#toolbar'), stage, 'the stage keeps its size');
    const shown = await page.evaluate((s) => [...document.querySelector(s).querySelectorAll('.loom-listbox:not([hidden]) [role=option]')].map((o) => o.textContent), float);
    assert.deepEqual(shown, ['Harbour', 'Glacier']);
    assert.equal(await page.evaluate(() => document.querySelector('#map').getAttribute('aria-expanded')), 'true');
    assert.ok((await frames(page, 'float')).filter((f) => f.open > 0.02 && f.open < 0.98).length > 3, 'it opens with motion');
    await page.evaluate(() => (window.__frames = []));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.querySelector('#map').value), 'Glacier');
    assert.equal(await isOpen(page, float), true, 'still open while it shuts');
    await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
    assert.ok((await frames(page, 'float')).filter((f) => f.closing).length > 3, 'closing frames');
    assert.equal(await page.evaluate(() => document.querySelector('#map').getAttribute('aria-expanded')), 'false');
  });

  await check(`${path}: an option pressed and released in place is picked also when its list moves in between`, async () => {
    const optionAt = (index) => page.evaluate(([s, i]) => {
      const r = document.querySelector(s).querySelectorAll('.loom-listbox:not([hidden]) [role=option]')[i].getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2, r.height];
    }, [float, index]);
    const shift = (px) => page.evaluate(([s, y]) => (document.querySelector(s).style.translate = y ? `0 ${y}px` : ''), [float, px]);
    const shut = () => page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
    const openMap = async () => {
      await page.fill('#map', '');
      await page.click('#map');
      await page.keyboard.type('a');
      await page.waitForFunction((s) => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
      await page.waitForTimeout(700);
    };
    const clicks = () => page.evaluate(() => (window.__clicked ??= (addEventListener('click', (e) => window.__clicked.push(Boolean(e.target.closest('[role=option]'))), true), [])).splice(0));

    await openMap();
    await clicks();
    let [x, y, height] = await optionAt(1);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await shift(height);
    await page.mouse.up();
    assert.deepEqual(await clicks(), [false], 'the click itself misses the option');
    assert.equal(await page.evaluate(() => document.querySelector('#map').value), 'Glacier', 'the combobox takes the pressed option');
    await shut();
    await shift(0);

    // A pointer that leaves the option before its release picks nothing.
    await openMap();
    [x, y, height] = await optionAt(0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + height);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => document.querySelector('#map').value), 'a', 'released on another option');
    await page.keyboard.press('Escape');
    await shut();

    await page.evaluate(() => (document.querySelector('#sort').selectedIndex = 0));
    await openSort(page);
    [x, y, height] = await optionAt(2);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await shift(height);
    await page.mouse.up();
    assert.equal(await page.evaluate(() => document.querySelector('#sort').value), 'name', 'the select takes the pressed option');
    await shut();
    await shift(0);
  });

  await check(`${path}: an option whose press the renderer sent to the empty part around the list is picked`, async () => {
    // As for a frame or two after the list has shrunk: the picture is still the old one, and what it
    // shows at that point is around the list. The renderer prevents the press and clicks there.
    const press = (to, travel = 0) => page.evaluate(async ([s, where, by]) => {
      const input = document.querySelector('#map');
      input.focus();
      input.value = 'a';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 700));
      const option = document.querySelector(s).querySelectorAll('.loom-listbox:not([hidden]) [role=option]')[1];
      const r = option.getBoundingClientRect();
      const at = { bubbles: true, composed: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: 'mouse', button: 0, detail: 1, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
      addEventListener('pointerdown', (e) => e.preventDefault(), { capture: true, once: true });
      option.dispatchEvent(new PointerEvent('pointerdown', { ...at, buttons: 1 }));
      option.dispatchEvent(new PointerEvent('pointerup', { ...at, clientY: at.clientY + by }));
      const target = where === 'around' ? option.closest('.loom-source') : document.querySelector(where);
      target.dispatchEvent(new MouseEvent('click', { ...at, clientY: at.clientY - 30 }));
      return input.value;
    }, [float, to, travel]);
    assert.equal(await press('around'), 'Glacier', 'picked');
    await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
    assert.equal(await press('around', 30), 'a', 'a press that travelled picks nothing');
    assert.equal(await press('#toolbar h2, #toolbar label'), 'a', 'nor one sent to something else');
    await page.keyboard.press('Escape');
    await page.waitForFunction((s) => !document.querySelector(s).matches(':popover-open'), float, { timeout: 4000 });
  });

  await check(`${path}: nothing throws`, async () => {
    assert.deepEqual(errors, []);
  });
  await page.close();

  await checkTouch(path, browser, url, false);
  await checkPlaces(path, browser, url, false);
  await checkScroll(path, browser, url, false);
  await checkShutting(path, browser, url);

  await check(`${path}: without WebGPU, the list opens over the page and closes at once`, async () => {
    const plain = await open(browser, url, { noGpu: true });
    await plain.mouse.click(...center(await box(plain, '#sort')));
    await plain.waitForFunction((s) => document.querySelector(s)?.matches(':popover-open'), float, { timeout: 4000 });
    const option = await plain.evaluate((s) => {
      const r = document.querySelector(s).querySelectorAll('[role=option]')[1].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, float);
    await plain.mouse.click(option.x, option.y);
    assert.equal(await plain.evaluate(() => document.querySelector('#sort').value), 'price-desc');
    assert.equal(await isOpen(plain, float), false);
    await plain.close();
  });
}

const { server, url } = await startServer();
try {
  const touchOnly = process.argv.includes('--touch-only');
  for (const path of touchOnly ? ['dom'] : only) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      if (touchOnly) {
        await checkTouch(path, browser, url, true);
        await checkPlaces(path, browser, url, true);
        await checkScroll(path, browser, url, true);
      }
      else await run(path, browser, url);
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
