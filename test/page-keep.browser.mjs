// A page stage over the polyfill (Chrome with WebGPU): its view stays on screen as HTML until the
// canvas has its picture, and the canvas with its effect host is kept, paused, for the next
// transition. No frame between the two is empty or old; a press, a field, a scroll or another
// change of view in the wait are not lost; the host is made again when it has to be, and let go
// of at rest; fifty transitions leave nothing behind.
//   node test/page-keep.browser.mjs
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const results = [];
const errors = [];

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

async function open(browser, url, { clock = false, vendor = null, rest = 1200 } = {}) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  if (vendor) await page.addInitScript((v) => Object.defineProperty(Navigator.prototype, 'vendor', { get: () => v }), vendor);
  await page.addInitScript(() => {
    // The canvases the page stage takes; the devices of the page; a picture that takes its time.
    window.__taken = [];
    window.__devices = [];
    window.__slow = 0;
    addEventListener('DOMContentLoaded', () => {
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if (n.localName === 'canvas') window.__taken.push(n);
      }).observe(document.querySelector('#view'), { childList: true });
    });
    const request = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await request.apply(this, args);
      window.__devices.push(device);
      return device;
    };
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () {
      await decode.call(this);
      if (window.__slow) await new Promise((resolve) => setTimeout(resolve, window.__slow));
    };
    // A change of view of the fixture; its promise is window.__turn.
    window.turnTo = (make, options) => {
      const view = document.querySelector('#view');
      window.__done = false;
      window.__updated = false;
      return (window.__turn = view.transition(() => {
        window.__updated = true;
        view.querySelector('section').replaceWith(make());
      }, options).then(() => (window.__done = true)));
    };
  });
  if (clock) await page.clock.install();
  await page.goto(`${url}test/fixtures/page.html`);
  await page.waitForFunction(() => document.querySelector('#inner').dataset.renderer === 'webgpu', null, { timeout: 20000 });
  await page.waitForTimeout(rest);
  return page;
}

const distinct = (page) => page.evaluate(() => new Set(window.__taken).size);
const entered = (page) => page.waitForFunction(() => document.querySelector('#view > canvas') && document.querySelector('#view > .loom-source') === null, null, { timeout: 5000, polling: 'raf' });
const done = (page) => page.waitForFunction(() => window.__done, null, { timeout: 8000 });

/** Pixels that differ between two screenshots. */
const differ = (page, a, b) => page.evaluate(async (shots) => {
  const [one, two] = await Promise.all(shots.map(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    c.getContext('2d').drawImage(bitmap, 0, 0);
    return c.getContext('2d').getImageData(0, 0, bitmap.width, bitmap.height).data;
  }));
  let n = 0;
  for (let i = 0; i < one.length; i += 4) if (Math.abs(one[i] - two[i]) + Math.abs(one[i + 1] - two[i + 1]) + Math.abs(one[i + 2] - two[i + 2]) > 48) n++;
  return n;
}, [a, b]);

async function frames(browser, url) {
  await check('a transition that changes nothing: every frame, from the request to the HTML back, is the still page (new host, kept host, another size, margins, other content)', async () => {
    const page = await open(browser, url, { clock: true });
    const atInner = () => page.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 130));
    const shot = async () => (await page.screenshot()).toString('base64');
    const cases = {
      'new host': atInner,
      'kept host': null,
      'another size': async () => {
        await page.setViewportSize({ width: 760, height: 520 });
        await atInner();
      },
      // The margin of the first element of this view would leave the stage, at rest only.
      'a view that starts with a margin': () => page.evaluate(() => document.querySelector('#title-lab').insertAdjacentHTML('beforebegin', '<p style="margin: 40px 0">First</p>')) .then(atInner),
      // The canvas comes back over a page laid out in another way: its last picture must not show.
      'other content': () => page.evaluate(() => document.querySelector('#inner').insertAdjacentHTML('beforebegin', '<p style="background: #c33; padding: 20px">A new row</p>')),
    };
    for (const [name, change] of Object.entries(cases)) {
      await change?.();
      await page.waitForTimeout(1000);
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 50));
      await page.waitForTimeout(80);
      const still = await shot();
      await page.evaluate(() => {
        window.__done = false;
        document.querySelector('#view').transition(() => {}, { cut: false, stay: true, morph: [] }).then(() => (window.__done = true));
      });
      let after = 0;
      let drawn = 0;
      for (let i = 0; i < 90 && after < 6; i++) {
        await page.clock.runFor(16);
        await page.waitForTimeout(5);
        const state = await page.evaluate(() => [window.__done, document.querySelector('#view').dataset.renderer]);
        if (state[0]) after++;
        else if (state[1] === 'webgpu') drawn++;
        const pixels = await differ(page, still, await shot());
        assert.ok(pixels <= 20, `${name}: frame ${i} (${state.join(', ')}) differs in ${pixels} px`);
      }
      assert.ok(after >= 6 && drawn > 2, `${name}: the transition ran (${drawn} frames in the canvas) and ended`);
      await page.clock.resume();
      await page.waitForTimeout(300);
    }
    assert.equal(await distinct(page), 1, 'one canvas for all of them');
    await page.close();
  });
}

async function waits(browser, url) {
  await check('a click on the old view while its picture is made lands, and the view changes after it', async () => {
    const page = await open(browser, url);
    const r = [];
    // The first transition makes the host, the second one finds it kept.
    for (const [from, id] of [['recipes', 'open'], ['stock', 'restock']]) {
      await page.evaluate((from) => window.turnTo(window[from]), from);
      await done(page);
      const at = await page.evaluate((id) => { const b = document.querySelector(`#${id}`).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, id);
      await page.evaluate((id) => {
        window.__slow = 500;
        window.__button = document.querySelector(`#${id}`);
        void window.turnTo(id === 'open' ? window.stock : window.recipes);
      }, id);
      await entered(page);
      await page.mouse.click(...at);
      const early = await page.evaluate(() => ({ n: window.__button.dataset.n, updated: window.__updated }));
      await page.evaluate(() => (window.__slow = 0));
      await done(page);
      r.push({ ...early, view: await page.evaluate(() => document.querySelector('#view section').id) });
    }
    assert.deepEqual(r, [{ n: '1', updated: false, view: 'stock' }, { n: '1', updated: false, view: 'recipes' }]);
    await page.close();
  });

  // Safari on iPadOS sends the click of a tap 100 to 160 ms after its pointerup, to what is under
  // the point by then: the new view's button, when the view has changed meanwhile.
  await check('a tap whose click comes late lands on the old view; one without a click holds the view for a moment only', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => window.turnTo(window.recipes));
    await done(page);
    const r = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const view = document.querySelector('#view');
      const tap = async (selector, click) => {
        window.__slow = 400;
        const turned = window.turnTo(view.querySelector('section').id === 'recipes' ? window.stock : window.recipes);
        while (document.querySelector('#view > .loom-source')) await sleep(5);
        const target = document.querySelector(selector);
        const b = target.getBoundingClientRect();
        const at = { clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, bubbles: true, composed: true };
        const pointer = { ...at, pointerId: 7, pointerType: 'touch', isPrimary: true };
        target.dispatchEvent(new PointerEvent('pointerdown', pointer));
        window.__slow = 0;
        await sleep(600);
        const held = !window.__updated;
        target.dispatchEvent(new PointerEvent('pointerup', pointer));
        const up = performance.now();
        await sleep(click ? 150 : 0);
        const early = window.__updated;
        if (click) document.elementFromPoint(at.clientX, at.clientY).dispatchEvent(new MouseEvent('click', at));
        while (!window.__updated) await sleep(5);
        const after = performance.now() - up;
        await turned;
        return { held, early, n: target.dataset.n ?? null, soon: after < 450 };
      };
      return [await tap('#open', true), await tap('#title-stock', false)];
    });
    assert.deepEqual(r, [{ held: true, early: false, n: '1', soon: true }, { held: true, early: false, n: null, soon: true }]);
    await page.close();
  });

  // Safari on iPadOS drops the click of a tap when the page changes under it: the second of two
  // taps on a nav was lost.
  await check('a press on the nav holds the view until its click, or for a second at most', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => document.querySelector('header').insertAdjacentHTML('beforeend', '<button type="button" id="nav">Stock</button>'));
    const press = async (make, ms) => {
      await page.evaluate((make) => {
        window.__slow = 250;
        document.querySelector('#nav').onclick = () => (window.__early = window.__updated);
        void window.turnTo(window[make]);
      }, make);
      const b = await page.locator('#nav').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      await page.mouse.up();
      await page.evaluate(() => (window.__slow = 0));
      await done(page);
      return page.evaluate(() => [window.__early, document.querySelector('#view section').id]);
    };
    assert.deepEqual([await press('recipes', 800), await press('stock', 2200)], [[false, 'recipes'], [true, 'stock']]);
    await page.close();
  });

  await check('a press that outlasts the wait keeps its click; one held for long does not hold the view for ever', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => window.turnTo(window.recipes));
    await done(page);
    const press = async (ms) => {
      const at = await page.evaluate(() => { const b = document.querySelector('#view button').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      await page.evaluate(() => {
        window.__slow = 250;
        window.__button = document.querySelector('#view button');
        void window.turnTo(window.__button.id === 'open' ? window.stock : window.recipes);
      });
      await entered(page);
      await page.mouse.move(...at);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      const updated = await page.evaluate(() => window.__updated);
      await page.mouse.up();
      await page.evaluate(() => (window.__slow = 0));
      await done(page);
      return { updated, n: await page.evaluate(() => window.__button.dataset.n ?? null) };
    };
    assert.deepEqual(await press(800), { updated: false, n: '1' }, 'the view waits for the release');
    assert.deepEqual(await press(2600), { updated: true, n: null }, 'a second at most');
    await page.close();
  });

  await check('a field of the old view takes the focus and what is typed while its picture is made', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => {
      document.querySelector('#title-lab').insertAdjacentHTML('afterend', '<input id="name" style="width: 200px">');
      window.__slow = 600;
      const view = document.querySelector('#view');
      window.__done = false;
      view.transition(() => { window.__typed = document.querySelector('#name').value; }, { stay: true, cut: false }).then(() => (window.__done = true));
    });
    await entered(page);
    await page.click('#name');
    await page.keyboard.type('Scopex');
    await page.evaluate(() => (window.__slow = 0));
    await done(page);
    const r = await page.evaluate(() => ({ typed: window.__typed, value: document.querySelector('#name').value, focus: document.activeElement.id }));
    assert.deepEqual(r, { typed: 'Scopex', value: 'Scopex', focus: 'name' });
    await page.close();
  });

  await check('the page scrolls while the picture is made: the view follows it, and does not jump at the change', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 300));
    await page.waitForTimeout(300);
    const top = () => page.evaluate(() => Math.round(document.querySelector('#inner').getBoundingClientRect().top));
    const [before, y] = [await top(), await page.evaluate(() => scrollY)];
    await page.evaluate(() => {
      window.__slow = 500;
      window.__done = false;
      document.querySelector('#view').transition(() => { window.__updated = true; }, { stay: true, cut: false, morph: [] }).then(() => (window.__done = true));
    });
    await entered(page);
    await page.mouse.move(450, 300);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction((y) => scrollY === y + 120, y, { timeout: 2000 });
    const during = { top: await top(), updated: await page.evaluate(() => Boolean(window.__updated)), canvas: await page.evaluate(() => !!document.querySelector('#view > canvas')) };
    await page.evaluate(() => (window.__slow = 0));
    await done(page);
    const after = { top: await top(), y: await page.evaluate(() => scrollY) };
    assert.deepEqual({ during, after }, { during: { top: before - 120, updated: false, canvas: true }, after: { top: before - 120, y: y + 120 } });
    await page.close();
  });

  await check('a change of view asked for while another one waits comes after it: the last one asked for stays', async () => {
    const page = await open(browser, url);
    const r = await page.evaluate(async () => {
      const view = document.querySelector('#view');
      const order = [];
      window.__slow = 300;
      const to = (name) => view.transition(() => {
        order.push(name);
        view.querySelector('section').replaceWith(window[name]());
      });
      const first = to('recipes');
      await new Promise((resolve) => setTimeout(resolve, 60));
      const second = to('stock');
      // Asked for from inside an update: it must not wait for the update it is in.
      await Promise.all([first, second]);
      window.__slow = 0;
      await view.transition(async () => {
        order.push('outer');
        await view.transition(() => { order.push('inner'); });
      });
      return { order, view: view.querySelector('section').id, canvas: !!view.querySelector(':scope > canvas') };
    });
    assert.deepEqual(r, { order: ['recipes', 'stock', 'outer', 'inner'], view: 'stock', canvas: false });
    await page.close();
  });
}

async function keeps(browser, url) {
  await check('the canvas is kept from one transition to the next, and made again for another density', async () => {
    const page = await open(browser, url);
    const turn = async (make) => { await page.evaluate((make) => window.turnTo(window[make]), make); await done(page); return distinct(page); };
    const seen = [await turn('recipes'), await turn('stock')];
    await page.evaluate(() => document.querySelector('#view').setAttribute('transition-dpr', '0.5'));
    seen.push(await turn('recipes'), await turn('stock'));
    assert.deepEqual(seen, [1, 1, 2, 2]);
    await page.close();
  });

  await check('a page whose GPUDevice is lost while the host is at rest, or in a transition, goes on with a new one', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => window.turnTo(window.recipes));
    await done(page);
    const turn = async (make, during) => {
      await page.evaluate((make) => {
        window.__moving = 0;
        const view = document.querySelector('#view');
        const step = view._step;
        // Frames of the cut: the transition is drawn, not only done.
        view._step = function (...args) {
          const frame = step.apply(this, args);
          if (frame.uniforms[8] > 0.5 && frame.uniforms[9] > 0) window.__moving++;
          return frame;
        };
        void window.turnTo(window[make]).then(() => delete view._step);
      }, make);
      await during?.();
      await done(page);
      return page.evaluate(() => ({ moving: window.__moving > 5, view: document.querySelector('#view section').id, html: !document.querySelector('#view > canvas') }));
    };
    const lose = () => page.evaluate(() => window.__devices.at(-1).destroy());
    const count = () => page.evaluate(() => window.__devices.length);
    const devices = await count();
    await lose();
    await page.waitForTimeout(600);
    assert.deepEqual(await turn('stock'), { moving: true, view: 'stock', html: true }, 'after a loss at rest');
    assert.ok(await count() > devices, 'a new device');
    const lost = await turn('recipes', async () => { await entered(page); await lose(); });
    assert.deepEqual([lost.view, lost.html], ['recipes', true], 'the view changes all the same');
    await page.waitForTimeout(600);
    assert.deepEqual(await turn('stock'), { moving: true, view: 'stock', html: true }, 'and the next one is drawn');
    await page.close();
  });

  await check('a kept host that fails is let go of: in a transition the view goes back to the page', async () => {
    const page = await open(browser, url);
    await page.evaluate(() => window.turnTo(window.recipes));
    await done(page);
    const r = await page.evaluate(async () => {
      const view = document.querySelector('#view');
      const fallbacks = [];
      view.addEventListener('loom-fallback', (e) => fallbacks.push(e.detail.error.message));
      const fail = () => window.__taken.at(-1).dispatchEvent(new CustomEvent('effecterror', { detail: { error: new Error('test') } }));
      fail(); // at rest: nobody needs to know
      const atRest = fallbacks.length;
      const turned = window.turnTo(window.stock);
      while (!window.__updated) await new Promise((resolve) => setTimeout(resolve, 2));
      fail();
      const html = !document.querySelector('#view > canvas') && !!document.querySelector('#view > .loom-source');
      await turned;
      const second = view.querySelector('section').id;
      await window.turnTo(window.recipes);
      return { atRest, fallbacks, html, second, third: view.querySelector('section').id, canvases: new Set(window.__taken).size, renderer: view.dataset.renderer };
    });
    assert.deepEqual(r, { atRest: 0, fallbacks: ['test'], html: true, second: 'stock', third: 'recipes', canvases: 3, renderer: 'dom' });
    await page.close();
  });

  await check('a page stage in the view of another one keeps its own host to itself', async () => {
    const page = await open(browser, url);
    const r = await page.evaluate(async () => {
      const outer = document.querySelector('#view');
      outer.querySelector('section').insertAdjacentHTML('afterbegin', '<loom-stage page id="nested"><section><h2>One</h2></section></loom-stage>');
      const nested = document.querySelector('#nested');
      const taken = new Set();
      new MutationObserver((records) => { for (const m of records) for (const n of m.addedNodes) if (n.localName === 'canvas') taken.add(n); }).observe(nested, { childList: true });
      const turn = (text) => nested.transition(() => { nested.querySelector('h2').textContent = text; });
      await turn('Two');
      await outer.transition(() => {}, { stay: true });
      await turn('Three');
      return { canvases: taken.size, text: nested.textContent.trim(), html: !document.querySelector('#view > canvas, #nested > canvas') };
    });
    assert.deepEqual(r, { canvases: 1, text: 'Three', html: true });
    await page.close();
  });

  await check('in Safari the copy over a stage goes once the stage has drawn, and nothing of it is left', async () => {
    const page = await open(browser, url, { vendor: 'Apple Computer, Inc.' });
    await page.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 130));
    const r = await page.evaluate(async () => {
      const inner = document.querySelector('#inner');
      const seen = { in: 0, out: 0, late: null };
      new MutationObserver((records) => {
        for (const m of records) {
          for (const n of m.addedNodes) seen.in += n.className === 'loom-cover';
          for (const n of m.removedNodes) if (n.className === 'loom-cover') { seen.out++; seen.late = !document.querySelector('#view > canvas'); }
        }
      }).observe(inner, { childList: true });
      await document.querySelector('#view').transition(() => {}, { stay: true });
      await new Promise((resolve) => setTimeout(resolve, 500));
      return { ...seen, opacity: inner.querySelector('canvas').style.opacity, renderer: inner.dataset.renderer };
    });
    assert.deepEqual(r, { in: 1, out: 1, late: true, opacity: '', renderer: 'webgpu' });
    await page.close();
  });
}

async function leaves(browser, url) {
  await check('fifty transitions leave no host, canvas, listener or GPU resource behind; at rest the host goes after a while', async () => {
    const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      const held = (window.__held = { textures: new Set(), buffers: new Set(), listeners: new Set() });
      for (const [make, kind] of [['createTexture', 'textures'], ['createBuffer', 'buffers']]) {
        const create = GPUDevice.prototype[make];
        GPUDevice.prototype[make] = function (descriptor) {
          const made = create.call(this, descriptor);
          const { destroy } = made;
          held[kind].add(made);
          made.destroy = function () { held[kind].delete(made); return destroy.call(made); };
          return made;
        };
      }
      // The listeners on the window and the document that somebody has to take away.
      const ids = new WeakMap();
      let id = 0;
      const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
      const key = (target, type, f, o) => `${target === window} ${type} ${ids.get(f) ?? (ids.set(f, ++id), id)} ${Boolean(o?.capture ?? o)}`;
      EventTarget.prototype.addEventListener = function (type, f, o) {
        if (f && (this === window || this === document) && !o?.signal?.aborted && !o?.once) {
          const k = key(this, type, f, o);
          held.listeners.add(k);
          if (o?.signal) add.call(o.signal, 'abort', () => held.listeners.delete(k));
        }
        return add.call(this, type, f, o);
      };
      EventTarget.prototype.removeEventListener = function (type, f, o) {
        if (f && (this === window || this === document)) held.listeners.delete(key(this, type, f, o));
        return remove.call(this, type, f, o);
      };
      // The kept host goes after 30 s: here the page can make it sooner.
      const timeout = window.setTimeout;
      window.setTimeout = (f, ms, ...args) => timeout(f, ms === 30000 && window.__soon ? 50 : ms, ...args);
    });
    await page.goto(`${url}test/fixtures/page.html`);
    await page.waitForFunction(() => document.querySelector('#inner').dataset.renderer === 'webgpu', null, { timeout: 20000 });
    await page.waitForTimeout(1000);
    const turns = (n, moving = true) => page.evaluate(async ([n, moving]) => {
      const view = document.querySelector('#view');
      for (let i = 0; i < n; i++) await view.transition(() => view.querySelector('section').replaceWith(i % 2 ? window.recipes() : window.stock()), moving ? { style: i % 3 ? null : 'curl' } : { cut: false, morph: [] });
    }, [n, moving]);
    const held = () => page.evaluate(async () => {
      // The polyfill takes its own marker away in the frame after its last canvas has gone.
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      return {
        textures: window.__held.textures.size, buffers: window.__held.buffers.size, listeners: window.__held.listeners.size,
        canvases: document.querySelectorAll('canvas').length, hosted: window[Symbol.for('hic.installed')].report().canvases.length,
        nodes: document.querySelectorAll('*').length,
      };
    });
    await turns(6);
    // The first view's stage is gone: the polyfill forgets its canvas after some seconds.
    await page.waitForTimeout(7000);
    await turns(2);
    const few = await held();
    // Most without motion: what is kept, paused and given back is the same.
    await turns(8);
    await turns(42, false);
    assert.deepEqual(await held(), few, 'the same after 50 more');
    await page.evaluate(() => (window.__soon = true));
    await turns(2);
    await page.waitForTimeout(400);
    const rest = await held();
    assert.deepEqual([rest.textures, rest.buffers], [0, 0], `the kept host is let go of at rest: ${JSON.stringify({ few, rest })}`);
    await page.evaluate(() => (window.__soon = false));
    await turns(2);
    await page.evaluate(() => document.querySelector('#view').remove());
    await page.waitForTimeout(200);
    const gone = await held();
    assert.deepEqual([gone.textures, gone.buffers], [0, 0], 'and with the stage');
    await page.close();
  });
}

const { server, url } = await startServer();
try {
  // Each group in a browser of its own, side by side.
  await Promise.all([frames, waits, keeps, leaves].map(async (group) => {
    const browser = await launch({ polyfill: true });
    try {
      await group(browser, url);
    } finally {
      await browser.close();
    }
  }));
  await check('nothing throws', async () => assert.deepEqual(errors, []));
} finally {
  await server.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
