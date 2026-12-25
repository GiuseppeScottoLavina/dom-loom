// A GPU that is missing, late, or lost half way: the page is the HTML it is, and everything goes on.
// A device lost is simulated with device.destroy(); the adapter asked for next answers null or never.
//   node test/lost.browser.mjs            both paths (Chrome's HTML-in-Canvas and the polyfill)
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const { server, url } = await startServer();
let passed = 0;
let failed = 0;

/** What the page's GPU answers: `ok`, `null`, `never`, `late` (null after 4 s). `lose(next)` ends its devices. */
function gpu(mode) {
  const devices = [];
  const { requestAdapter } = GPU.prototype;
  const { requestDevice } = GPUAdapter.prototype;
  let now = mode;
  GPU.prototype.requestAdapter = async function (...args) {
    if (now === 'null') return null;
    if (now === 'never') return new Promise(() => {});
    if (now === 'late') return new Promise((resolve) => setTimeout(resolve, 4000, null));
    return requestAdapter.apply(this, args);
  };
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await requestDevice.apply(this, args);
    devices.push(device);
    return device;
  };
  window.lose = (next) => {
    now = next;
    for (const device of devices.splice(0)) device.destroy();
  };
}

async function run(path, browser) {
  const check = async (name, mode, fn) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    page.setDefaultTimeout(15000);
    try {
      await page.addInitScript(gpu, mode);
      await page.goto(`${url}test/fixtures/lost.html`);
      await page.waitForFunction(() => window.ready);
      if (mode === 'ok') await page.waitForFunction(() => document.querySelector('#s').dataset.renderer === 'webgpu');
      await page.waitForTimeout(mode === 'ok' ? 1200 : 400);
      await fn(page);
      passed += 1;
      console.log(`  ok   ${path}: ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`  FAIL ${path}: ${name}\n       ${error.message}`);
    } finally {
      await page.close();
    }
  };
  /** Changes view, `times` times: when each update ran (ms), and whether its promise settled. */
  const views = (page, times) => page.evaluate(async (times) => {
    const out = [];
    for (let i = 0; i < times; i++) {
      const start = performance.now();
      let ran = null;
      const done = document.querySelector('#view').transition(() => { ran = Math.round(performance.now() - start); }).then(() => true);
      const settled = await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 6500, false))]);
      out.push([ran, settled]);
    }
    return out;
  }, times);

  for (const mode of ['never', 'late']) {
    await check(`an adapter that answers ${mode === 'never' ? 'never' : 'null, late'}: a view changes within about a second, the next one at once`, mode, async (page) => {
      const [first, second] = await views(page, 2);
      assert.ok(first[1] && first[0] !== null && first[0] < 1600, `the first: ${first}`);
      assert.ok(second[1] && second[0] !== null && second[0] < 300, `the second: ${second}`);
    });
  }

  await check('a font that never comes does not hold a change of view', 'ok', async (page) => {
    await page.route(/hang\.woff2/, () => {});
    await page.evaluate(() => {
      document.head.insertAdjacentHTML('beforeend', '<style>@font-face { font-family: Hang; src: url(/hang.woff2) } h1 { font-family: Hang }</style>');
      document.body.offsetWidth;
    });
    const [[ran, settled]] = await views(page, 1);
    assert.ok(settled && ran < 1600, `${ran}, ${settled}`);
  });

  await check('an update that throws rejects the transition with its error, and is no fallback', 'ok', async (page) => {
    const result = await page.evaluate(async () => {
      let runs = 0;
      const message = await document.querySelector('#view').transition(async () => { runs += 1; throw new Error('mine'); }).then(() => 'resolved', (error) => error.message);
      return [message, runs, window.fallbacks, !!document.querySelector('#view > .loom-source #one')];
    });
    assert.deepEqual(result, ['mine', 1, [], true]);
  });

  for (const next of ['null', 'never']) {
    await check(`the device is lost during a change of view (then ${next}): the view comes back to the page`, 'ok', async (page) => {
      const result = await page.evaluate(async (next) => {
        const view = document.querySelector('#view');
        const done = view.transition(() => { view.querySelector('h1').textContent = 'two'; }).then(() => true);
        setTimeout(() => window.lose(next), 330);
        const settled = await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 9000, false))]);
        return [settled, !!view.querySelector('canvas .loom-source, canvas #one'), view.querySelector('h1').textContent];
      }, next);
      assert.deepEqual(result, [true, false, 'two']);
    });
  }

  await check('the device is lost: a range and a ring show their values as HTML, and a hold still fires', 'ok', async (page) => {
    await page.evaluate(() => {
      const range = document.querySelector('#range');
      range.value = 90;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#ring').value = 90;
      window.held = 0;
      document.querySelector('#hold').addEventListener('click', () => { window.held += 1; });
    });
    await page.waitForTimeout(400);
    const box = await page.locator('#hold').boundingBox();
    await page.mouse.move(box.x + 12, box.y + 12);
    await page.mouse.down();
    await page.evaluate(() => window.lose('null'));
    await page.waitForTimeout(2200);
    await page.mouse.up();
    const [renderer, fill, value, held] = await page.evaluate(() => [
      document.querySelector('#s').dataset.renderer, document.querySelector('#range').style.getPropertyValue('--loom-fill'),
      document.querySelector('#ring').style.getPropertyValue('--loom-value'), window.held,
    ]);
    assert.equal(renderer, 'dom');
    assert.ok(Math.abs(parseFloat(fill) - (fill.endsWith('%') ? 90 : 0.9)) < 0.02, `the range: ${fill}`);
    assert.ok(Math.abs(parseFloat(value) - 0.9) < 0.02, `the ring: ${value}`);
    assert.equal(held, 1, 'the hold');
  });

  await check('the device is lost while a dialog closes: it closes', 'ok', async (page) => {
    await page.evaluate(() => document.querySelector('#dialog').showModal());
    await page.waitForTimeout(1800);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.lose('null'));
    await page.waitForTimeout(2500);
    assert.equal(await page.evaluate(() => document.querySelector('#dialog').open), false);
  });

  await check('the device is lost while a stage starts: it is HTML, and says so', 'ok', async (page) => {
    const result = await page.evaluate(async () => {
      const stage = Object.assign(document.createElement('loom-stage'), { id: 'late', innerHTML: '<button>Pay</button>' });
      document.querySelector('main').append(stage);
      while (stage.dataset.renderer !== 'loading') await new Promise((resolve) => requestAnimationFrame(resolve));
      window.lose('null');
      const ready = await Promise.race([stage.ready, new Promise((resolve) => setTimeout(resolve, 9000, 'pending'))]);
      return [ready, stage.dataset.renderer, !!stage.querySelector('canvas'), window.fallbacks.includes('late')];
    });
    assert.deepEqual(result, ['dom', 'dom', false, true]);
  });

  for (const mode of ['ok', 'null']) {
    await check(`a popover hidden and shown again in one task is seen (adapter: ${mode})`, mode, async (page) => {
      await page.evaluate(() => document.querySelector('#menu').showPopover());
      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        document.querySelector('#menu').hidePopover();
        document.querySelector('#menu').showPopover();
      });
      await page.waitForTimeout(1200);
      assert.equal(await page.evaluate(() => document.querySelector('#menu loom-stage').checkVisibility({ opacityProperty: true })), true);
    });
  }

  await check('without the GPU a list shows which option the keys are on', 'null', async (page) => {
    await page.locator('#pick').click();
    await page.waitForTimeout(300);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(200);
    const colours = await page.evaluate(() => [...document.querySelectorAll('.loom-listbox:not([hidden]) [role=option]')].map((option) => getComputedStyle(option).boxShadow !== 'none'));
    assert.deepEqual(colours, [false, true, false]);
  });
}

try {
  for (const path of ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await run(path, browser);
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
