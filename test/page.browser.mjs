// A page stage (<loom-stage page>) around an app's views, in Chrome with WebGPU, on Chrome's
// own HTML-in-Canvas and on the polyfill: plain HTML at rest; a transition draws only the
// visible part of a tall view, keeps the stages inside it in the picture, flies a title,
// takes clicks on the new view during the cut, and gives the page back where it was shown.
// It says it is drawn by WebGPU before its view goes into the canvas (a later write threw
// the first picture away), and when its compositor cannot start, the view changes as HTML.
//   node test/page.browser.mjs            both paths
//   node test/page.browser.mjs --native   only the native path (--polyfill: only the polyfill)
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const only = ['native', 'polyfill'].filter((path, _, all) => !all.some((p) => process.argv.includes(`--${p}`)) || process.argv.includes(`--${path}`));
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

async function open(browser, url, options = {}) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1, ...options });
  if (options.noAdapter) await page.addInitScript(() => { GPU.prototype.requestAdapter = async () => null; });
  if (options.noGpu) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
  if (options.vendor) await page.addInitScript((vendor) => Object.defineProperty(Navigator.prototype, 'vendor', { get: () => vendor }), options.vendor);
  // Reads of a WebGPU canvas: in Safari each holds the page until the GPU has finished.
  await page.addInitScript(() => {
    window.__gpuCanvasReads = 0;
    const gpu = new WeakSet();
    const { getContext, toDataURL, toBlob } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      if (kind === 'webgpu') gpu.add(this);
      return getContext.call(this, kind, ...args);
    };
    const { drawImage } = CanvasRenderingContext2D.prototype;
    window.__drawImage = drawImage;
    // DomLoom's own reads: the polyfill copies a stage's canvas into the picture of a view.
    const own = () => /\/src\/core\//.test(new Error().stack.split('\n').slice(2, 4).join());
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
      if (gpu.has(source) && own()) window.__gpuCanvasReads++;
      return drawImage.call(this, source, ...args);
    };
    for (const [name, read] of Object.entries({ toDataURL, toBlob })) {
      HTMLCanvasElement.prototype[name] = function (...args) {
        if (gpu.has(this) && own()) window.__gpuCanvasReads++;
        return read.apply(this, args);
      };
    }
  });
  // Every canvas the page stage takes, and every change of its renderer.
  await page.addInitScript(() => {
    window.__canvases = 0;
    addEventListener('DOMContentLoaded', () => {
      const view = document.querySelector('#view');
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if (n.localName === 'canvas') window.__canvases++;
      }).observe(view, { childList: true });
    });
  });
  await page.goto(`${url}test/fixtures/page.html`);
  await page.waitForFunction((gpu) => !gpu || document.querySelector('#inner').dataset.renderer === 'webgpu', !options.noGpu && !options.noAdapter, { timeout: 20000 });
  await page.waitForTimeout(1500); // the inner stage's boot sweep, and the page stage's idle warm-up
  return page;
}

async function run(path, browser, url) {
  console.log(`\n${path}`);
  const page = await open(browser, url);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await check(`${path}: at rest a page stage is plain HTML, and a change of its view takes no capture`, async () => {
    const rest = await page.evaluate(() => ({
      renderer: document.querySelector('#view').dataset.renderer,
      canvas: !!document.querySelector('#view > canvas'),
      source: getComputedStyle(document.querySelector('#view > .loom-source')).paddingTop,
    }));
    assert.deepEqual(rest, { renderer: 'dom', canvas: false, source: '0px' }, 'no canvas, no skin');
    await page.evaluate(() => {
      for (let i = 0; i < 20; i++) document.querySelector('#title-lab').textContent = `Laboratory ${i}`;
    });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.__canvases), 0, 'never a canvas');
    await page.evaluate(() => (document.querySelector('#title-lab').textContent = 'Laboratory'));
  });

  await check(`${path}: a transition on a 6000 px view scrolled to its middle draws only the visible part, with the stage inside it`, async () => {
    // Halfway down the laboratory, where its inner stage is.
    await page.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 150));
    await page.waitForTimeout(400);
    const height = await page.evaluate(() => document.querySelector('#view').offsetHeight);
    assert.ok(height > 5800, `the view is ${height} px tall`);
    const clip = await page.evaluate(() => {
      const r = document.querySelector('#inner').getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    });
    // The frames the page shows (a screenshot would render the page again, not what is seen).
    const cdp = await page.context().newCDPSession(page);
    const frames = [];
    cdp.on('Page.screencastFrame', (f) => {
      frames.push({ at: Date.now(), data: Buffer.from(f.data, 'base64') });
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await page.waitForTimeout(300);
    const started = Date.now();
    await page.evaluate(() => {
      window.__innerLog = [];
      new MutationObserver(() => window.__innerLog.push(document.querySelector('#inner')?.dataset.renderer)).observe(document.querySelector('#inner'), { attributes: true, attributeFilter: ['data-renderer'] });
      // Whether a view transition holds the screen when the canvas comes in (it shows nothing yet).
      window.__held = [];
      new MutationObserver((records) => {
        if (records.some((r) => [...r.addedNodes].some((n) => n.localName === 'canvas'))) window.__held.push(Boolean(document.activeViewTransition || document.querySelector('#view').activeViewTransition));
      }).observe(document.querySelector('#view'), { childList: true });
      window.__done = false;
      // From right to left: the inner stage, on the left, is the old page the longest.
      document.querySelector('#view').transition(() => {
        window.__innerAtUpdate = [...window.__innerLog];
        document.querySelector('#lab').replaceWith(window.recipes());
      }, { direction: -1 }).then(() => (window.__done = true));
    });
    await page.waitForFunction(() => document.querySelector('#view').dataset.renderer === 'webgpu', null, { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => window.__held), [path === 'native'],
      'over the browser\'s own HTML-in-Canvas a view transition holds the screen while the canvas comes in; over the polyfill the view stays there as HTML');
    const canvas = await page.evaluate(() => {
      const c = document.querySelector('#view > canvas');
      return { css: c.getBoundingClientRect().height, buffer: c.height, view: innerHeight };
    });
    assert.ok(canvas.css <= canvas.view && canvas.buffer <= Math.min(8192, canvas.view * 2), `the canvas is the visible part (${JSON.stringify(canvas)})`);
    await page.waitForTimeout(400);
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
    const crop = (png) => page.evaluate(async ([b64, clip]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(clip.width, clip.height);
      c.getContext('2d').drawImage(bitmap, -clip.x, -clip.y);
      const d = c.getContext('2d').getImageData(0, 0, clip.width, clip.height).data;
      return [...d.filter((_, i) => i % 4 === 1)];
    }, [png.toString('base64'), clip]);
    const reference = await crop(frames.filter((f) => f.at < started).at(-1).data);
    // The first 250 ms of the transition: the blade has not reached the left yet.
    const early = frames.filter((f) => f.at > started + 40 && f.at < started + 250);
    assert.ok(early.length > 2, `frames in the transition: ${early.length}`);
    for (const f of early) {
      const g = await crop(f.data);
      const d = g.reduce((sum, v, i) => sum + Math.abs(v - reference[i]), 0) / g.length;
      assert.ok(d < 10, `the inner stage shows in the old picture as it was seen (drift ${d.toFixed(1)} at ${f.at - started} ms)`);
    }
    await page.waitForFunction(() => window.__done, null, { timeout: 8000 });
    assert.deepEqual(await page.evaluate(() => window.__innerAtUpdate), [], 'the inner stage moved into the canvas without restarting');
  });

  await check(`${path}: after the transition the page has its HTML back, and the new view is where it was shown`, async () => {
    const after = await page.evaluate(() => ({
      renderer: document.querySelector('#view').dataset.renderer,
      canvas: !!document.querySelector('#view > canvas'),
      height: document.querySelector('#view').style.height,
      scrollY,
      title: Math.round(document.querySelector('#title-recipes').getBoundingClientRect().top),
    }));
    assert.deepEqual(after, { renderer: 'dom', canvas: false, height: '', scrollY: 0, title: 60 });
  });

  await check(`${path}: a title flies from the old view to the new one, and a click on the new view lands during the cut`, async () => {
    await page.evaluate(() => {
      window.__done = false;
      window.__flight = [];
      const view = document.querySelector('#view');
      // A page turn from the right: the button, on the right, is uncovered first.
      view.transition(() => document.querySelector('#recipes').replaceWith(window.stock()), { direction: -1, style: 'curl' }).then(() => (window.__done = true));
    });
    // The title on its way: where the stage shows it is not yet its place.
    await page.waitForFunction(() => {
      const view = document.querySelector('#view');
      const title = document.querySelector('#title-stock');
      if (!title || !view.querySelector('canvas')) return false;
      const shown = view.rectOf(title)[1];
      const s = view.querySelector('.loom-source').getBoundingClientRect();
      const placed = title.getBoundingClientRect().top - s.top;
      window.__flight.push(shown - placed);
      return Math.abs(shown - placed) > 20;
    }, null, { timeout: 4000, polling: 'raf' });
    // A click on the new view's button while the cut runs, once the point shows the button
    // itself (uncovered by the cut, and no flying title over it).
    const at = await page.evaluate(() => {
      const r = document.querySelector('#restock').getBoundingClientRect();
      return [r.right - 20, r.y + r.height / 2];
    });
    await page.waitForFunction(([x, y]) => {
      const view = document.querySelector('#view');
      const c = view.querySelector('canvas')?.getBoundingClientRect();
      const m = c && view.mapPoint({ x: x - c.left, y: y - c.top });
      return m && Math.abs(m.x - (x - c.left)) < 2 && Math.abs(m.y - (y - c.top)) < 2;
    }, at, { timeout: 4000, polling: 'raf' });
    await page.mouse.click(at[0], at[1]);
    const during = await page.evaluate(() => ({ canvas: !!document.querySelector('#view > canvas'), clicks: document.querySelector('#restock').dataset.n }));
    assert.deepEqual(during, { canvas: true, clicks: '1' }, 'the click reached the new view while the stage drew');
    await page.waitForFunction(() => window.__done, null, { timeout: 8000 });
    const end = await page.evaluate(() => {
      const view = document.querySelector('#view');
      const title = document.querySelector('#title-stock');
      return { canvas: !!view.querySelector('canvas'), title: Math.round(title.getBoundingClientRect().top) };
    });
    assert.equal(end.canvas, false);
    assert.ok(end.title > 200, `the title landed in its place (${end.title})`);
  });

  // The book of cards, scrolled so that card 4 is at the top of the window, and what the page
  // shows while it changes: every frame, where the cards are placed and drawn.
  const book = async (count, top) => {
    await page.evaluate(([count, top]) => {
      document.querySelector('#view .loom-source').firstElementChild.replaceWith(window.book(count));
      scrollTo(0, document.querySelector(top).getBoundingClientRect().top + scrollY - 20);
    }, [count, top]);
    await page.waitForTimeout(200);
  };
  const watch = () => page.evaluate(() => {
    const view = document.querySelector('#view');
    window.__frames = [];
    window.__done = false;
    const frame = () => {
      if (window.__done) return;
      const canvas = view.querySelector(':scope > canvas');
      if (canvas && view.dataset.renderer === 'webgpu') {
        const s = view.querySelector('.loom-source').getBoundingClientRect();
        window.__frames.push(Object.fromEntries([...view.querySelectorAll('.card')].map((card) => {
          const placed = card.getBoundingClientRect();
          const drawn = view.rectOf(card);
          return [card.id, { placed: placed.top, drawn: drawn[1] + s.top }];
        })));
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const ended = () => page.waitForFunction(() => window.__done, null, { timeout: 8000 });
  const tops = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.card')].map((c) => [c.id, c.getBoundingClientRect().top])));

  await check(`${path}: a card discarded from a scrolled view leaves the page where it is, and only the cards after it fly`, async () => {
    await book(12, '#card-4');
    const before = { scrollY: await page.evaluate(() => scrollY), tops: await tops() };
    await watch();
    await page.evaluate(() => {
      document.querySelector('#view').discard(document.querySelector('#card-5')).then(() => (window.__done = true));
    });
    await ended();
    const frames = (await page.evaluate(() => window.__frames)).filter((f) => !f['card-5']);
    assert.ok(frames.length > 10, `the canvas drew it (${frames.length} frames)`);
    for (const f of frames) {
      assert.ok(Math.abs(f['card-4'].drawn - before.tops['card-4']) < 1, `the card above does not move (${f['card-4'].drawn})`);
      assert.ok(Math.abs(f['card-6'].placed - before.tops['card-5']) < 1, `the next one has the place of the one that left (${f['card-6'].placed})`);
    }
    assert.ok(frames.some((f) => Math.abs(f['card-6'].drawn - f['card-6'].placed) > 40), 'and flies there');
    const after = { scrollY: await page.evaluate(() => scrollY), tops: await tops(), canvas: await page.evaluate(() => !!document.querySelector('#view > canvas')) };
    assert.equal(after.scrollY, before.scrollY, 'the page has not scrolled');
    assert.equal(after.canvas, false);
    assert.ok(Math.abs(after.tops['card-4'] - before.tops['card-4']) < 1);
  });

  await check(`${path}: with a focused control in a scrolled view the page stays where it is, and the focus with it`, async () => {
    // Moved with its focus, Chrome scrolls to show the control: the canvas has to be over it by then.
    for (const [where, card] of [['on the screen', 6], ['above it', 0], ['below it', 11]]) {
      await book(12, '#card-4');
      const seen = await page.evaluate(async (card) => {
        const view = document.querySelector('#view');
        const button = document.querySelector(`#card-${card} button`);
        button.focus({ preventScroll: true });
        const places = [scrollY];
        const steps = [];
        let on = true;
        const look = () => {
          if (scrollY !== places.at(-1)) places.push(scrollY);
          const top = document.querySelector('#card-4').getBoundingClientRect().top;
          if (Math.abs(top - (steps.at(-1) ?? 1e9)) > 1) steps.push(top);
          if (on) requestAnimationFrame(look);
        };
        look();
        await view.discard(document.querySelector('#card-5'));
        await new Promise((resolve) => setTimeout(resolve, 300));
        on = false;
        const kept = document.activeElement === button;
        button.blur();
        return { places, steps, kept };
      }, card);
      assert.equal(seen.places.length, 1, `focus ${where}: the page went to ${seen.places.join(', ')}`);
      assert.equal(seen.steps.length, 1, `focus ${where}: the card above went to ${seen.steps.join(', ')}`);
      assert.ok(seen.kept, `focus ${where}: it is still there`);
    }
  });

  await check(`${path}: a card an update adds assembles, with the page where it is (morph as a function, stay)`, async () => {
    await book(12, '#card-4');
    const before = { scrollY: await page.evaluate(() => scrollY), tops: await tops() };
    const cdp = await page.context().newCDPSession(page);
    const shots = [];
    cdp.on('Page.screencastFrame', (f) => {
      shots.push(f.data);
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await watch();
    await page.evaluate(() => {
      const view = document.querySelector('#view');
      view.transition(() => document.querySelector('#card-4').after(window.card('new')), {
        morph: () => view.querySelectorAll('.card'), cut: false, stay: true,
      }).then(() => (window.__done = true));
    });
    await ended();
    await page.waitForTimeout(300);
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
    assert.equal(await page.evaluate(() => scrollY), before.scrollY);
    const frames = (await page.evaluate(() => window.__frames)).filter((f) => f['card-new']);
    assert.ok(frames.length > 20, `it takes its time to assemble (${frames.length} frames)`);
    for (const f of frames) assert.ok(Math.abs(f['card-new'].placed - before.tops['card-5']) < 1, 'in its place');
    // On screen: some frames show the new card neither absent nor whole.
    const coverage = await page.evaluate(async ([shots, y]) => {
      const out = [];
      for (const b64 of shots) {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(200, 100);
        c.getContext('2d').drawImage(bitmap, -600, -(y + 25));
        const d = c.getContext('2d').getImageData(0, 0, 200, 100).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x24) + Math.abs(d[i + 1] - 0x40) + Math.abs(d[i + 2] - 0x7a) < 12) n++;
        out.push(n / (d.length / 4));
      }
      return out;
    }, [shots, before.tops['card-5']]);
    assert.ok(coverage.some((c) => c > 0.1 && c < 0.9), `half assembled in some frames (${coverage.map((c) => c.toFixed(2)).join(' ')})`);
    assert.ok(coverage.at(-1) > 0.99, 'whole at the end');
  });

  await check(`${path}: after a transition on a scrolled page, one from another place starts from there`, async () => {
    await book(12, '#card-6');
    const add = (name) => page.evaluate(async (name) => {
      const view = document.querySelector('#view');
      const places = new Set();
      let on = true;
      const look = () => {
        places.add(Math.round(document.querySelector('#card-0').getBoundingClientRect().top));
        if (on) requestAnimationFrame(look);
      };
      look();
      await view.transition(() => document.querySelector('#card-0').after(window.card(name)), {
        morph: () => view.querySelectorAll('.card'), cut: false, stay: true,
      });
      on = false;
      return [...places];
    }, name);
    assert.equal((await add('one')).length, 1);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(200);
    const places = await add('two');
    assert.equal(places.length, 1, `the first card was at ${places.join(', ')}`);
  });

  await check(`${path}: while a card comes back, what has not moved takes the press: a card, and a button outside the cards`, async () => {
    const lost = [];
    for (const target of ['#card-0 button', '#bar']) {
      for (const wait of [30, 90, 130, 170, 240]) {
        await book(6, '#card-0');
        const at = await page.evaluate(async ([target, wait]) => {
          const view = document.querySelector('#view');
          const bar = document.createElement('p');
          bar.innerHTML = '<button type="button" id="bar" onclick="this.dataset.n = +(this.dataset.n ?? 0) + 1"><svg width="40" height="20"><path d="M0 0h40v20H0z"/></svg></button>';
          view.querySelector('section').prepend(bar);
          window.__done = false;
          view.transition(() => document.querySelector('#card-0').after(window.card('back')), {
            morph: () => view.querySelectorAll('.card'), cut: false, stay: true,
          }).then(() => (window.__done = true));
          await new Promise((resolve) => setTimeout(resolve, wait));
          const r = document.querySelector(target).getBoundingClientRect();
          return [r.x + r.width / 2, r.y + r.height / 2];
        }, [target, wait]);
        await page.mouse.click(...at);
        await ended();
        const clicks = await page.evaluate((target) => document.querySelector(target).dataset.n, target);
        if (clicks !== '1') lost.push(`${target} at ${wait} ms: ${clicks ?? 0}`);
      }
    }
    assert.deepEqual(lost, []);
  });

  await check(`${path}: on a page whose CSS scrolls smoothly a transition puts the window in its place at once`, async () => {
    await book(12, '#card-4');
    const places = await page.evaluate(async () => {
      document.documentElement.style.scrollBehavior = 'smooth';
      const view = document.querySelector('#view');
      const seen = [];
      let on = true;
      const look = () => {
        seen.push(Math.round(scrollY));
        if (on) requestAnimationFrame(look);
      };
      look();
      await view.transition(() => view.querySelector('[id^=card]').classList.toggle('turned'));
      await new Promise((resolve) => setTimeout(resolve, 300));
      on = false;
      document.documentElement.style.scrollBehavior = '';
      return [...new Set(seen)];
    });
    assert.ok(places.length <= 2, `${places.length} places on the way: ${places.join(' ')}`);
  });

  await check(`${path}: a view that gets too short for its scroll ends at its new bottom, without a step when the HTML comes back`, async () => {
    await book(12, '#card-4');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(200);
    await watch();
    await page.evaluate(() => {
      document.querySelector('#view').discard(document.querySelector('#card-10')).then(() => (window.__done = true));
    });
    await ended();
    const last = (await page.evaluate(() => window.__frames)).at(-1);
    const after = await tops();
    assert.ok(Math.abs(last['card-11'].drawn - after['card-11']) < 2, `drawn at ${last['card-11'].drawn}, then at ${after['card-11']}`);
    assert.equal(await page.evaluate(() => Math.abs(document.documentElement.scrollHeight - innerHeight - scrollY) < 1), true, 'at the end of the page');
  });

  await check(`${path}: a card in flight takes the click where it is drawn, and a press held past the end keeps its click`, async () => {
    await book(12, '#card-4');
    // Measured at rest: with the pointer over a card in flight, the stage places the content so
    // that the browser hits what is drawn there, and every rect reads moved by as much.
    const still = await page.evaluate(() => {
      const r = document.querySelector('#card-4 button').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
    await watch();
    await page.evaluate(() => {
      document.querySelector('#view').discard(document.querySelector('#card-5')).then(() => (window.__done = true));
    });
    // The button of card 7 on its way: the drawn card is far from its place.
    const at = await (await page.waitForFunction(() => {
      const view = document.querySelector('#view');
      const card = document.querySelector('#card-7');
      if (document.querySelector('#card-5') || view.dataset.renderer !== 'webgpu') return false;
      const s = view.querySelector('.loom-source').getBoundingClientRect();
      const [x, y] = view.rectOf(card);
      const c = card.getBoundingClientRect();
      const b = card.querySelector('button').getBoundingClientRect();
      const off = y + s.top - c.top;
      if (off < 4 || off > 60) return false;
      return [x + s.left + b.x - c.x + b.width / 2, y + s.top + b.y - c.y + b.height / 2];
    }, null, { timeout: 4000, polling: 'raf' })).jsonValue();
    await page.mouse.click(at[0], at[1]);
    assert.equal(await page.evaluate(() => document.querySelector('#card-7 button').dataset.n), '1', 'the click reached the flying card');
    // Pressed on a card that stays, before the end, and released long after it.
    await page.mouse.move(...still);
    await page.mouse.down();
    assert.equal(await page.evaluate(() => window.__done), false, 'pressed before the end');
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => !!document.querySelector('#view > canvas')), true, 'the view waits for the release');
    await page.mouse.up();
    await ended();
    assert.equal(await page.evaluate(() => document.querySelector('#card-4 button').dataset.n), '1', 'the click is not lost');
    assert.equal(await page.evaluate(() => !!document.querySelector('#view > canvas')), false);
  });

  if (path === 'polyfill') for (const vendor of ['Google Inc.', 'Apple Computer, Inc.']) {
    await check(`${path}: the stages of a new view start after the transition, under their own HTML (${vendor})`, async () => {
      const turn = await open(browser, url, { vendor });
      turn.on('pageerror', (e) => errors.push(e.message));
      await turn.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 150));
      await turn.waitForTimeout(300);
      const seen = await turn.evaluate(async () => {
        const view = document.querySelector('#view');
        const lab = document.querySelector('#lab');
        const inner = document.querySelector('#inner');
        const seen = { early: 0, copies: 0, misplaced: 0, covers: 0 };
        const { U } = await import('/src/core/scene.js');
        const prototype = customElements.get('loom-stage').prototype;
        const step = prototype._step;
        window.__scanFrames = [];
        prototype._step = function (...args) {
          const scene = step.apply(this, args);
          if (this.id === 'eager') window.__scanFrames.push([scene.uniforms[U.bootActive], scene.uniforms[U.bootLine]]);
          return scene;
        };
        let running = true;
        const ink = (picture) => {
          const canvas = document.createElement('canvas');
          canvas.width = picture.naturalWidth ?? picture.width;
          canvas.height = picture.naturalHeight ?? picture.height;
          window.__drawImage.call(canvas.getContext('2d'), picture, 0, 0);
          const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
          let n = 0;
          for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 300) n++;
          return n;
        };
        // What has been put over a view is a child of its stage: its content is not shown.
        new MutationObserver((records) => {
          for (const r of records) for (const n of r.addedNodes) {
            if (n.className !== 'loom-cover') continue;
            if (n.parentElement && n.parentElement.localName !== 'loom-stage') seen.misplaced++;
            else if (r.target === inner) seen.copies += ink(n) > 50;
            else if (r.target === view) seen.covers++;
          }
        }).observe(view, { childList: true, subtree: true });
        (function watch() {
          const started = ['#eager', '#lazy'].some((id) => document.querySelector(id)?.dataset.renderer !== 'dom' && document.querySelector(id));
          if (view.dataset.mode && started) seen.early++;
          if (running) requestAnimationFrame(watch);
        })();
        await view.transition(() => lab.replaceWith(window.panels()), { cut: 'page' });
        seen.mode = view.dataset.mode ?? 'none';
        for (let i = 0; i < 300; i++) {
          const drawn = ['#eager', '#lazy'].every((id) => document.querySelector(id).dataset.renderer === 'webgpu');
          if (drawn) break;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        // The whole pass of the line of light.
        await new Promise((resolve) => setTimeout(resolve, 850));
        running = false;
        seen.left = document.querySelectorAll('.loom-cover').length;
        seen.started = ['#eager', '#lazy'].map((id) => document.querySelector(id).dataset.renderer).join();
        seen.own = Object.hasOwn(inner.querySelector('canvas') ?? {}, 'toDataURL');
        seen.scan = window.__scanFrames;
        seen.reads = window.__gpuCanvasReads;
        return seen;
      });
      const scan = seen.scan ?? [];
      delete seen.scan;
      // Nothing is left over the view: the page is its HTML at once.
      const expected = { early: 0, copies: vendor.startsWith('Apple') ? 1 : 0, misplaced: 0, covers: 0, reads: 0, mode: 'none', left: 0, started: 'webgpu,webgpu', own: false };
      assert.deepEqual(seen, expected);
      const lit = scan.filter(([active]) => active === 2);
      assert.ok(lit.length > 10, `the landing scan runs for multiple frames (${lit.length})`);
      assert.ok(lit.at(-1)[1] > lit[0][1] + 100, `the light travels over the content (${lit[0][1]} to ${lit.at(-1)[1]})`);
      assert.ok(scan.every(([active]) => active !== 1), 'the content is not hidden under a second boot sweep');
      await turn.close();
    });
  }

  // Started by the press, its canvas was born in the view that turned: in WebKit it stayed empty.
  if (path === 'polyfill') await check(`${path}: a press or the focus on a stage of the new view does not start it before the turn is over`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    const seen = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      const stages = () => ['#eager', '#lazy'].map((id) => document.querySelector(id));
      const seen = { pressed: 0, during: [] };
      const turned = view.transition(() => document.querySelector('#lab').replaceWith(window.panels()), { cut: 'page' });
      while (!stages()[0]) await new Promise(requestAnimationFrame);
      await new Promise((resolve) => setTimeout(resolve, 150));
      const [eager, lazy] = stages();
      eager.addEventListener('pointerdown', () => seen.pressed++);
      for (const type of ['pointerdown', 'pointerup']) eager.querySelector('*').dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerId: 1 }));
      const field = lazy.querySelector('.loom-source > *');
      field.tabIndex = 0;
      field.focus({ preventScroll: true });
      while (view.dataset.mode) {
        seen.during.push(...stages().map((stage) => stage.dataset.renderer));
        await new Promise(requestAnimationFrame);
      }
      await turned;
      const until = performance.now() + 5000;
      while (stages().some((stage) => stage.dataset.renderer !== 'webgpu') && performance.now() < until) await new Promise(requestAnimationFrame);
      return { pressed: seen.pressed, frames: seen.during.length > 20, during: [...new Set(seen.during)], after: stages().map((stage) => stage.dataset.renderer) };
    });
    assert.deepEqual(seen, { pressed: 1, frames: true, during: ['dom'], after: ['webgpu', 'webgpu'] });
    await turn.close();
  });

  // The picture of a turn has one pixel per CSS pixel on the polyfill: left over the stages until they
  // had drawn, it blurred them and cut across the titles next to them, for up to a second.
  if (path === 'polyfill') await check(`${path}: when the turn is over the view is as sharp as the page, and no stage is empty until it has drawn`, async () => {
    const turn = await open(browser, url, { deviceScaleFactor: 2 });
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => document.documentElement.setAttribute('boot', 'none'));
    const cdp = await turn.context().newCDPSession(turn);
    const frames = [];
    cdp.on('Page.screencastFrame', (f) => {
      frames.push({ at: f.metadata.timestamp * 1000, data: f.data });
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    // The stages wait here, on the page's HTML, until the photo is taken.
    await turn.evaluate(() => {
      window.__go = Promise.withResolvers();
      return document.querySelector('#view').transition(() => {
        document.querySelector('#lab').replaceWith(window.panels());
        const { ready } = document.fonts;
        Object.defineProperty(document.fonts, 'ready', { configurable: true, get: () => window.__go.promise.then(() => ready) });
      }, { cut: 'page' });
    });
    const clip = await turn.evaluate(() => { const b = document.querySelector('#panels').getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: Math.min(b.height, innerHeight - b.y) }; });
    const waiting = await turn.evaluate(() => ['#eager', '#lazy'].map((id) => document.querySelector(id).dataset.renderer));
    // Of the whole window: after a photo of a part, the first frame of the screencast may still have its size.
    const after = (await turn.screenshot()).toString('base64');
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await turn.evaluate(() => window.__go.resolve());
    await turn.waitForFunction(() => ['#eager', '#lazy'].every((id) => document.querySelector(id).dataset.renderer === 'webgpu'), null, { timeout: 8000, polling: 'raf' });
    await turn.waitForTimeout(500);
    await cdp.send('Page.stopScreencast');
    // The same view, never drawn by a stage.
    const plain = await open(browser, url, { deviceScaleFactor: 2, noGpu: true });
    await plain.evaluate(() => { document.querySelector('#lab').replaceWith(window.panels()); scrollTo(0, 0); });
    await plain.waitForTimeout(300);
    const html = (await plain.screenshot()).toString('base64');
    await plain.close();
    const r = await turn.evaluate(async ({ after, html, frames, clip }) => {
      const read = async (png) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const scale = bitmap.width / innerWidth;
        return { context, scale, panels: () => context.getImageData(clip.x * scale, clip.y * scale, clip.width * scale, clip.height * scale).data };
      };
      const [a, b] = [(await read(after)).panels(), (await read(html)).panels()];
      let off = 0;
      for (let i = 0; i < a.length; i++) off += Math.abs(a[i] - b[i]) > 24;
      const boxes = ['#eager button', '#lazy button'].map((id) => document.querySelector(id).getBoundingClientRect());
      const ink = await Promise.all(frames.map(async (png) => {
        const { context, scale } = await read(png);
        return boxes.map((q) => {
          const { data } = context.getImageData(q.x * scale, q.y * scale, q.width * scale, q.height * scale);
          let n = 0;
          for (let i = 0; i < data.length; i += 4) n += data[i] + data[i + 1] + data[i + 2] > 300;
          return n / scale / scale;
        });
      }));
      return { off, least: [0, 1].map((i) => Math.min(...ink.map((frame) => frame[i]))), frames: ink.length };
    }, { after, html, clip, frames: frames.map((f) => f.data) });
    assert.deepEqual(waiting, ['dom', 'dom'], 'the photo is of stages that have not started');
    assert.ok(r.off < 60, `colour values that are not the page's own: ${r.off}`);
    assert.ok(r.frames >= 2 && r.least.every((n) => n > 20), `light pixels of each button in the emptiest frame: ${JSON.stringify(r)}`);
    await turn.close();
  });

  if (path === 'polyfill') await check(`${path}: a copy of a stage that has changed while it was read is not used again`, async () => {
    const turn = await open(browser, url, { vendor: 'Apple Computer, Inc.' });
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 150));
    await turn.waitForTimeout(1500);
    const seen = await turn.evaluate(async () => {
      const inner = document.querySelector('#inner');
      const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      inner.wake();
      inner.source.firstElementChild.append(' one');
      await rest(150);
      let release;
      const held = new Promise((resolve) => (release = resolve));
      const { mapAsync } = GPUBuffer.prototype;
      GPUBuffer.prototype.mapAsync = async function (...args) {
        await mapAsync.apply(this, args);
        await held;
      };
      const first = inner._copy(1);
      await rest(100);
      inner.source.firstElementChild.append(' two');
      await rest(300);
      GPUBuffer.prototype.mapAsync = mapAsync;
      release();
      const old = await first;
      const next = await inner._copy(1);
      const same = await inner._copy(1);
      return { made: Boolean(old?.image && next?.image), renewed: old !== next, kept: next === same };
    });
    assert.deepEqual(seen, { made: true, renewed: true, kept: true });
    await turn.close();
  });

  if (path === 'polyfill') await check(`${path}: a landing scan respects reduced motion, boot="none" and a skin without boot`, async () => {
    for (const mode of ['reduced', 'none', 'skin']) {
      const turn = await open(browser, url);
      turn.on('pageerror', (e) => errors.push(e.message));
      if (mode === 'reduced') await turn.emulateMedia({ reducedMotion: 'reduce' });
      await turn.evaluate(async (mode) => {
        const { U } = await import('/src/core/scene.js');
        const prototype = customElements.get('loom-stage').prototype;
        const step = prototype._step;
        window.__scanFrames = [];
        prototype._step = function (...args) {
          const scene = step.apply(this, args);
          if (this.id === 'eager') window.__scanFrames.push(scene.uniforms[U.bootActive]);
          return scene;
        };
        if (mode === 'none') document.documentElement.setAttribute('boot', 'none');
        if (mode === 'skin') {
          const m = await import('/src/index.js');
          m.defineSkin({ ...m.holo, name: 'no-boot', boot: null });
          const panels = window.panels;
          window.panels = () => {
            const view = panels();
            for (const stage of view.querySelectorAll('loom-stage')) stage.setAttribute('skin', 'no-boot');
            return view;
          };
        }
        const view = document.querySelector('#view');
        view.transition(() => document.querySelector('#lab').replaceWith(window.panels()), { cut: 'page' });
      }, mode);
      await turn.waitForFunction(() => document.querySelector('#eager')?.dataset.renderer === 'webgpu', null, { timeout: 10000, polling: 'raf' });
      await turn.waitForTimeout(850);
      const frames = await turn.evaluate(() => window.__scanFrames);
      assert.ok(frames.length > 0, `${mode}: the stage drew (${frames.length} frames)`);
      assert.ok(frames.every((active) => active !== 2), `${mode}: no post-landing scan is drawn`);
      await turn.close();
    }
  });

  await check(`${path}: a page stage says it is drawn by WebGPU before its view goes into the canvas, and no picture of the view is thrown away`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    const r = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      // The stage's attributes that its CSS tests, and its canvas coming and going, in order.
      // One written while the view is in the canvas changes the CSS of a view whose first
      // picture is being made: the polyfill throws that picture away and makes it again.
      const order = [];
      new MutationObserver((records) => {
        for (const m of records) {
          if (m.type === 'attributes') order.push(`${m.attributeName}=${m.attributeName === 'data-mode' ? Boolean(view.dataset.mode) : view.getAttribute(m.attributeName)}`);
          for (const n of m.addedNodes) if (n.localName === 'canvas') order.push('canvas in');
          for (const n of m.removedNodes) if (n.localName === 'canvas') order.push('canvas out');
        }
      }).observe(view, { attributes: true, attributeFilter: ['data-renderer', 'data-mode', 'data-draws'], childList: true });
      // The polyfill's pictures thrown away before they were shown (its counters are the
      // page's). Chrome builds the first one only after createHost: there a late write throws
      // nothing away, and the order above is what tells. Safari on an iPad was still decoding.
      const dropped = () => Math.max(0, ...(window[Symbol.for('hic.installed')]?.report().canvases ?? []).map((c) => c.stats.snapshot.dropped));
      const before = dropped();
      await view.transition(() => document.querySelector('#lab').replaceWith(window.recipes()));
      return { order, dropped: dropped() - before };
    });
    assert.deepEqual(r.order, ['data-renderer=webgpu', 'data-mode=true', 'canvas in', 'canvas out', 'data-renderer=dom', 'data-mode=false']);
    assert.equal(r.dropped, 0, 'no picture of the view thrown away');
    await turn.close();
  });

  await check(`${path}: on a DPR-2 screen the canvas has the transition's density: ${path === 'polyfill' ? 1 : 2} by default, then the transition-dpr attribute's`, async () => {
    const turn = await open(browser, url, { deviceScaleFactor: 2 });
    turn.on('pageerror', (e) => errors.push(e.message));
    const r = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      const density = () => {
        const canvas = view.querySelector(':scope > canvas');
        return Math.round((canvas.width / canvas.getBoundingClientRect().width) * 100) / 100;
      };
      const seen = [];
      const turnTo = async (make) => view.transition(() => {
        seen.push(density());
        view.querySelector('section').replaceWith(make());
      });
      await turnTo(window.recipes);
      seen.push(view.transitionDpr);
      view.setAttribute('transition-dpr', '2');
      await turnTo(window.stock);
      view.transitionDpr = 0.5;
      await turnTo(window.recipes);
      seen.push(view.getAttribute('transition-dpr'));
      // Above the screen's density: the screen's.
      view.transitionDpr = 3;
      await turnTo(window.stock);
      view.transitionDpr = null;
      seen.push(view.hasAttribute('transition-dpr'));
      return seen;
    });
    const first = path === 'polyfill' ? 1 : 2;
    assert.deepEqual(r, [first, first, 2, 0.5, '0.5', 2, false]);
    await turn.close();
  });

  if (path === 'polyfill') {
    for (const vendor of ['Google Inc.', 'Apple Computer, Inc.']) {
      await check(`${path}: the stages of the view hold their motion during the transition${vendor.startsWith('Apple') ? ', and their copy was made at rest' : ''} (${vendor})`, async () => {
        const turn = await open(browser, url, { vendor });
        turn.on('pageerror', (e) => errors.push(e.message));
        await turn.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 150));
        // Its line of light crosses it as it comes into view (760 ms in Holo), then it is quiet
        // for longer than the stage waits before it makes its copy.
        await turn.waitForTimeout(2000);
        const r = await turn.evaluate(async () => {
          const view = document.querySelector('#view');
          const inner = document.querySelector('#inner');
          const canvas = inner.querySelector('canvas');
          const seen = { frames: 0, copies: 0, after: 0 };
          let phase = 'turn';
          const P = GPUCanvasContext.prototype;
          const current = P.getCurrentTexture;
          P.getCurrentTexture = function () {
            if (this.canvas === canvas) seen[phase === 'turn' ? 'frames' : 'after']++;
            return current.call(this);
          };
          // A copy made now is encoded now, as a JPEG (the polyfill's own pictures are PNG).
          const encode = HTMLCanvasElement.prototype.toDataURL;
          HTMLCanvasElement.prototype.toDataURL = function (...args) {
            if (phase === 'turn' && args[0] === 'image/jpeg') seen.copies++;
            return encode.apply(this, args);
          };
          // Woken every frame: a stage that drew for it would draw some 80 frames during the turn.
          (function poke() {
            inner.wake();
            if (phase === 'turn') requestAnimationFrame(poke);
          })();
          await view.transition(() => document.querySelector('#lab').replaceWith(window.recipes()), { direction: -1 });
          phase = 'after';
          return seen;
        });
        // Its host is paused: it draws again only for the picture the polyfill makes of it. In Safari
        // the copy was made at rest: nothing is encoded for it during the transition.
        assert.ok(r.frames <= 3, `the stage drew ${r.frames} frames during the transition`);
        if (vendor.startsWith('Apple')) assert.equal(r.copies, 0, 'no copy made during the transition');
        await turn.close();
      });
    }
  }

  if (path === 'native') await check(`${path}: the stages in a turning view rest, so the view is copied a few times and not at every frame`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 150));
    await turn.waitForTimeout(1500);
    const r = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      const seen = { frames: 0, copies: { old: 0, new: 0 }, drawn: { old: 0, new: 0 }, after: 0 };
      let phase = 'old';
      let fresh = null;
      const copy = GPUQueue.prototype.drawElementImageToTexture;
      GPUQueue.prototype.drawElementImageToTexture = function (source, ...rest) {
        if (source.source.parentElement?.parentElement === view && phase !== 'after') seen.copies[phase]++;
        return copy.call(this, source, ...rest);
      };
      const current = GPUCanvasContext.prototype.getCurrentTexture;
      GPUCanvasContext.prototype.getCurrentTexture = function () {
        const { canvas } = this;
        if (canvas.parentElement === view) seen.frames++;
        else if (phase === 'after') seen.after += canvas.parentElement === fresh ? 1 : 0;
        else if (view.contains(canvas)) seen.drawn[phase]++;
        return current.call(this);
      };
      // The stage of each view is woken at every frame, as a motion of its own would do.
      const old = document.querySelector('#inner');
      let done = false;
      (function poke() {
        if (phase === 'old') old.wake();
        if (!done) requestAnimationFrame(poke);
      })();
      await view.transition(() => {
        phase = 'new';
        const next = window.recipes();
        next.insertAdjacentHTML('afterbegin', '<loom-stage id="fresh" loading="eager"><p>Fresh</p><progress value="0.7"></progress></loom-stage>');
        fresh = next.querySelector('#fresh');
        document.querySelector('#lab').replaceWith(next);
      }, { direction: -1 });
      phase = 'after';
      seen.renderer = fresh.dataset.renderer;
      // Its line of light passes now: some forty frames.
      await new Promise((resolve) => setTimeout(resolve, 900));
      done = true;
      return seen;
    });
    assert.ok(r.frames > 30, `frames of the turn: ${r.frames}`);
    assert.ok(r.copies.old >= 1 && r.copies.old <= 3, `copies of the view that leaves: ${r.copies.old}`);
    assert.ok(r.copies.new >= 1 && r.copies.new <= 8, `copies of the new view: ${JSON.stringify(r)}`);
    assert.equal(r.renderer, 'webgpu', 'the new view\'s stage started during the turn');
    assert.ok(r.after > 15, `its motion runs after the turn: ${r.after} frames`);
    await turn.close();
  });

  // Each copy of the view has Chrome read back every canvas in it (8 ms each on a phone).
  if (path === 'native') await check(`${path}: the stages of a new view start while it turns, one after the other, and the view is copied once for them`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.waitForTimeout(800);
    const change = (pressed) => turn.evaluate(async (pressed) => {
      const view = document.querySelector('#view');
      const seen = { copies: [], loading: [], drawn: [] };
      let updated = Infinity;
      const copy = GPUQueue.prototype.drawElementImageToTexture;
      GPUQueue.prototype.drawElementImageToTexture = function (source, ...rest) {
        if (source.source.parentElement?.parentElement === view && performance.now() > updated) seen.copies.push(performance.now());
        return copy.call(this, source, ...rest);
      };
      const watch = new MutationObserver((records) => {
        for (const { target } of records) {
          const at = { loading: seen.loading, webgpu: seen.drawn }[target.dataset.renderer];
          if (target === view || !at) continue;
          at.push(performance.now());
          if (pressed && seen.drawn.length === 1 && !seen.pressed) {
            seen.pressed = performance.now();
            view.querySelector('.fresh button').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, pointerType: 'touch' }));
            view.querySelector('.fresh button').textContent = 'Pressed';
            dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'mouse' }));
          }
        }
      });
      watch.observe(view, { subtree: true, attributeFilter: ['data-renderer'] });
      await view.transition(() => {
        const next = document.createElement('section');
        next.id = 'lab';
        // Three on the screen, one started at once and two lazy, and two far below it.
        next.innerHTML = ['eager', 'lazy', 'lazy', 'eager', 'lazy'].map((loading, i) => `<loom-stage class="fresh" loading="${loading}"${i === 3 ? ' style="margin-top:1500px"' : ''}><p>Stage ${i}</p><button>Press</button></loom-stage>`).join('');
        view.querySelector('#lab, .fresh')?.closest('section').replaceWith(next);
        updated = performance.now();
      });
      const inTurn = seen.drawn.length;
      GPUQueue.prototype.drawElementImageToTexture = copy;
      await new Promise((resolve) => setTimeout(resolve, 1200));
      watch.disconnect();
      return { ...seen, inTurn, all: [...view.querySelectorAll('.fresh')].map((stage) => stage.dataset.renderer) };
    }, pressed);
    const r = await change(false);
    assert.equal(r.inTurn, 3, `the stages on the screen have started when the turn is over: ${JSON.stringify(r)}`);
    assert.ok(r.loading.slice(0, 3).every((at, i) => !i || at >= r.drawn[i - 1]), 'one after the other');
    assert.ok(r.copies[0] < r.loading[0], 'under a picture that has them as HTML');
    const during = r.copies.filter((at) => at > r.loading[0]);
    assert.ok(during.length === 1 || during.length === 2, `copies for the three: ${during.length}`);
    assert.ok(during[0] > r.drawn[2], 'made when they have all drawn');
    assert.deepEqual(r.all, Array(5).fill('webgpu'), 'the others start after the turn');
    const pressed = await change(true);
    assert.ok(pressed.copies.some((at) => at > pressed.pressed && at < pressed.drawn[2]), `a press shows at once: ${JSON.stringify(pressed)}`);
    await turn.close();
  });

  if (path === 'native') await check(`${path}: a stage out of the window is left out of the picture of the view that leaves, and is in it again when it comes in`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => {
      const lab = document.querySelector('#lab');
      lab.innerHTML = '<loom-stage id="near"><p>Near</p></loom-stage><div id="gap" style="height:1200px"></div><loom-stage id="far" style="display:block;background:#e00000"><p>Far</p><input value="kept"></loom-stage><div style="height:1200px"></div>';
      scrollTo(0, 0);
    });
    await turn.waitForTimeout(1200);
    for (const by of ['update', 'scroll']) {
      const r = await turn.evaluate(async (by) => {
        const view = document.querySelector('#view');
        const far = document.querySelector('#far');
        const canvas = far.querySelector('canvas');
        far.querySelector('input').focus({ preventScroll: true });
        const opacity = (id) => getComputedStyle(document.querySelector(`#${id} canvas`)).opacity;
        const seen = {};
        let drawn = 0;
        const current = GPUCanvasContext.prototype.getCurrentTexture;
        GPUCanvasContext.prototype.getCurrentTexture = function () {
          if (this.canvas === canvas) drawn++;
          return current.call(this);
        };
        const turned = view.transition(async () => {
          Object.assign(seen, { near: opacity('near'), far: opacity('far') });
          if (by === 'update') document.querySelector('#gap').style.height = '100px';
          drawn = 0;
        }, { stay: true });
        if (by === 'scroll') {
          while (!view.querySelector(':scope > .loom-canvas .loom-source')) await new Promise((resolve) => setTimeout(resolve));
          // More than a screen: the canvas has to stay on it, or its picture does not come.
          scrollBy({ top: 1130, behavior: 'instant' });
        }
        await new Promise((resolve) => setTimeout(resolve, 700));
        Object.assign(seen, { then: opacity('far'), drawn, turning: view.dataset.renderer, focused: document.activeElement === far.querySelector('input') });
        window.__turned = turned;
        const r = far.getBoundingClientRect();
        return { ...seen, box: [r.x, r.y, r.width, r.height] };
      }, by);
      assert.deepEqual([r.near, r.far, r.then, r.focused], ['1', by === 'update' ? '0' : '1', '1', true], `${by}: ${JSON.stringify(r)}`);
      assert.ok(r.drawn >= 1, `${by}: drawn in the canvas of the view: ${r.drawn}`);
      await turn.evaluate(async () => {
        await window.__turned;
        document.querySelector('#gap').style.height = '1200px';
        scrollTo(0, 0);
      });
      await turn.waitForTimeout(300);
    }
    await turn.close();
  });

  if (path === 'native') await check(`${path}: a stage that stays in the view during a change (stay) shows what changed in it, and a transition of its own ends`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => scrollTo(0, document.querySelector('#inner').getBoundingClientRect().top + scrollY - 150));
    await turn.waitForTimeout(1200);
    const r = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      const inner = document.querySelector('#inner');
      const canvas = inner.querySelector('canvas');
      let updated = false;
      let drawn = 0;
      const current = GPUCanvasContext.prototype.getCurrentTexture;
      GPUCanvasContext.prototype.getCurrentTexture = function () {
        if (updated && this.canvas === canvas) drawn++;
        return current.call(this);
      };
      let ended = 0;
      const start = performance.now();
      await view.transition(async () => {
        updated = true;
        // An app may wait for it: it must not wait for the end of the turn.
        await inner.transition(() => inner.insertAdjacentHTML('beforeend', '<p>Added during the turn</p>'));
        ended = performance.now() - start;
      }, { stay: true });
      const during = drawn;
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { ended, during, renderer: inner.dataset.renderer, same: canvas === inner.querySelector('canvas'), height: Math.abs(canvas.getBoundingClientRect().height - inner.querySelector('.loom-source').offsetHeight) };
    });
    assert.ok(r.ended > 0 && r.ended < 1000, `the inner transition ended after ${r.ended} ms`);
    assert.ok(r.during >= 1, `the stage was drawn with its change during the turn: ${r.during}`);
    assert.ok(r.same && r.renderer === 'webgpu' && r.height < 1, JSON.stringify(r));
    await turn.close();
  });

  // While Chrome holds the stage alone, a stage in it that takes a new picture may lose what comes before an
  // element with a clip-path (a heading for screen readers). And it scrolls the window to a focused control
  // that is out of sight.
  if (path === 'native') await check(`${path}: the stages in the view that leaves keep all that they show, and the view stays where it is with a focused control out of sight`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => {
      const row = (name) => `<tr style="background:#e8f4ff;color:#0a0e24"><td style="padding:10px 60px">${name}</td><td><button type="button">Remove</button></td></tr>`;
      const table = `<table><caption style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Flours</caption>${row('Maize flour')}${row('Soya flour')}</table>`;
      const panel = (id) => `<loom-stage id="${id}" style="display:block">${table}</loom-stage>`;
      document.querySelector('#lab').innerHTML = `${panel('first')}<div style="height:40px"></div>${panel('second')}<div id="plain">${table}</div><div style="height:1400px"></div><button type="button" id="end">Show the cost</button>`;
      scrollTo(0, 0);
    });
    await turn.waitForTimeout(1200);
    const cdp = await turn.context().newCDPSession(turn);
    let last = null;
    cdp.on('Page.screencastFrame', (f) => {
      last = f.data;
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    // How much of each panel is bright: its rows.
    const bright = () => turn.evaluate(async (png) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
      c.drawImage(bitmap, 0, 0);
      return window.__panels.map(([x, y, width, height]) => {
        const { data } = c.getImageData(x, y, width, height);
        let n = 0;
        for (let i = 0; i < data.length; i += 4) n += data[i] + data[i + 1] + data[i + 2] > 500;
        return n;
      });
    }, last);
    for (const focused of [false, true]) {
      const top = await turn.evaluate((focused) => {
        document.querySelector('#first button').focus();
        document.activeElement.blur();
        if (focused) document.querySelector('#end').focus({ preventScroll: true });
        window.__panels = ['first', 'second', 'plain'].map((id) => document.querySelector(`#${id}`).getBoundingClientRect()).map((r) => [r.x, r.y, r.width, r.height].map(Math.round));
        return window.__panels[0][1];
      }, focused);
      await turn.waitForTimeout(400);
      const before = await bright();
      const at = await turn.evaluate(async () => {
        const view = document.querySelector('#view');
        const first = document.querySelector('#first');
        // A panel that is painted again just then, as by a button that is let go.
        view.startViewTransition = function (update) {
          delete view.startViewTransition;
          const held = view.startViewTransition(update);
          first.querySelector('td').style.outline = '1px solid #e8f4ff';
          return held;
        };
        let at;
        await new Promise((resolve) => {
          window.__turned = view.transition(async () => {
            at = Math.round(first.getBoundingClientRect().top);
            resolve();
            await new Promise((go) => (window.__go = go));
          }, { stay: true });
        });
        return at;
      });
      await turn.waitForTimeout(250);
      const during = await bright();
      const kept = await turn.evaluate(async () => {
        const kept = document.activeElement === document.querySelector('#end');
        window.__go();
        await window.__turned;
        return kept;
      });
      assert.equal(at, top, `where the first panel is in the turn${focused ? ', with the focus on a button out of sight' : ''}`);
      assert.ok(before.every((n) => n > 4000), `bright pixels of the panels at rest: ${before}`);
      assert.ok(during.every((n, i) => Math.abs(n - before[i]) < before[i] * 0.03), `bright pixels of the panels at rest ${before}, in the turn ${during}`);
      assert.equal(kept, focused, 'the focus is where it was');
    }
    // What changes in one meanwhile is seen when the update has run.
    await turn.evaluate(async () => {
      const first = document.querySelector('#first');
      await document.querySelector('#view').transition(() => first.querySelectorAll('tr')[0].remove(), { stay: true });
      window.__panels = [first.getBoundingClientRect()].map((r) => [r.x, r.y, r.width, r.height].map(Math.round));
    });
    await turn.waitForTimeout(500);
    const [left] = await bright();
    assert.ok(left > 2000, `bright pixels of the row that is left: ${left}`);
    await cdp.send('Page.stopScreencast');
    await turn.close();
  });

  // In a stage that Chrome holds alone some styles of the view wiped out a part of its picture, or took the
  // tab down (see src/core/clips.js): the elements get an opacity of their own meanwhile, or the page is held.
  if (path === 'native') await check(`${path}: a view with clipped or blended elements turns whole, and they are left as they were`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => {
      document.head.insertAdjacentHTML('beforeend', `<style>
        .row { padding: 10px; background: #e8f4ff; color: #0a0e24 }
        .cut { clip-path: inset(1px) }
        .dim { opacity: 0.9; & .deep { clip-path: inset(2px) } }
        .tip::before { content: ''; display: block; height: 12px; background: #fff; clip-path: inset(2px) }
        @media all { .lit { mix-blend-mode: screen } }
        @keyframes uncover { from { clip-path: circle(40%) } to { clip-path: circle(90%) } }
        .lands { animation: uncover 9s linear }
      </style>`);
      window.__held = [];
      for (const [name, proto] of [['page', Document.prototype], ['stage', Element.prototype]]) {
        const start = proto.startViewTransition;
        proto.startViewTransition = function (...args) {
          window.__held.push(name);
          return start.apply(this, args);
        };
      }
    });
    const cdp = await turn.context().newCDPSession(turn);
    let last = null;
    cdp.on('Page.screencastFrame', (f) => {
      last = f.data;
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    const rows = '<div class="row">Maize flour</div><div class="row">Soya flour</div>';
    const icon = '<svg width="40" height="40"><clipPath id="c"><path d="M0 0h30v30H0z"/></clipPath><g opacity="0.5"><g clip-path="url(#c)"><rect width="40" height="40" fill="#fff"/></g></g></svg>';
    for (const [name, html, inStage, inView] of [
      ['clipped', `${rows}<p class="cut">Cut</p>`, 'stage', 'stage'],
      ['clipped by its own style', `${rows}<p style="clip-path: inset(1px)">Cut</p>`, 'stage', 'stage'],
      ['clipped in a dim box', `<div class="dim">${rows}<p class="deep">Cut</p></div>`, 'stage', 'stage'],
      ['clipped by an animation in a dim box', `<div class="dim">${rows}<p class="lands">Cut</p></div>`, 'stage', 'stage'],
      ['a clipped ::before', `${rows}<p class="tip">Cut</p>`, 'stage', 'page'],
      ['an icon clipped in a dim group', rows + icon, 'page', 'page'],
      ['blended', `${rows}<p class="lit">Lit</p>`, 'page', 'page'],
    ]) for (const [where, held] of [['a stage', inStage], ['the view', inView]]) {
      const label = `${name}, in ${where}`;
      await turn.evaluate(([html, where]) => {
        document.querySelector('#lab').innerHTML = where === 'a stage' ? `<loom-stage id="box" style="display:block">${html}</loom-stage>` : `<div id="box">${html}</div>`;
        window.__held.length = 0;
      }, [html, where]);
      await turn.waitForTimeout(where === 'a stage' ? 1100 : 250);
      const bright = () => turn.evaluate(async (png) => {
        const r = document.querySelector('#box').getBoundingClientRect();
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        c.drawImage(bitmap, 0, 0);
        const { data } = c.getImageData(r.x, r.y, r.width, r.height);
        let n = 0;
        for (let i = 0; i < data.length; i += 4) n += data[i] + data[i + 1] + data[i + 2] > 500;
        return n;
      }, last);
      const styles = () => turn.evaluate(() => [...document.querySelectorAll('#box *:not(canvas, .loom-source)')].map((el) => el.hasAttribute('style') + el.style.cssText).join());
      const [before, were] = [await bright(), await styles()];
      await turn.evaluate(() => new Promise((resolve) => {
        window.__turned = document.querySelector('#view').transition(() => {
          resolve();
          return new Promise((go) => (window.__go = go));
        }, { stay: true });
      }));
      assert.equal(await styles(), were, `${label}: the inline styles, once the update runs`);
      await turn.waitForTimeout(200);
      const during = await bright();
      await turn.evaluate(() => (window.__go(), window.__turned));
      assert.ok(before > 10000, `${label}: bright pixels at rest: ${before}`);
      assert.ok(Math.abs(during - before) < before * 0.03, `${label}: bright pixels at rest ${before}, in the turn ${during}`);
      assert.deepEqual(await turn.evaluate(() => window.__held), [held], `${label}: what was held`);
    }
    await turn.close();
  });

  // Chrome holds the stage alone where it can (Element.startViewTransition), or else the whole page.
  // `layout`: a stage that is a flex column whose view grows to fill it; then a view longer than a picture
  // can be, in a block, in such a column, and in a stage that does not get shorter (its CSS says so: the
  // whole page is held then). 'low': Chrome's picture 56 px too low, as on Android under the address bar.
  if (path === 'native') for (const [whole, layout, name] of [
    [false, '', 'the stage held'], [true, '', 'the page held'], [false, 'grows', 'one that grows'], [false, 'low', 'a picture too low'], [false, 'block', 'a very long one'],
    [false, 'column', 'a very long one, in a column'], [false, 'min', 'a very long one with a height of its own'],
  ]) await check(`${path}: nothing changes on the screen while the view goes into its canvas (${name})`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    for (const top of ['block', 'column', 'min'].includes(layout) ? [0, 9000, 1e6] : [0, 2500]) {
      const held = await turn.evaluate(([whole, top, layout]) => {
        if (whole) delete Element.prototype.startViewTransition;
        // No stage in the view: this is about its picture.
        for (const stage of document.querySelectorAll('#view loom-stage')) stage.remove();
        if (layout) {
          const style = document.createElement('style');
          style.textContent = `header { position: sticky; top: 0; z-index: 2 }
            .tall { height: ${['grows', 'low'].includes(layout) ? 2900 : 20000}px; background: repeating-linear-gradient(#13204a 0 30px, #a0b0f0 30px 47px) }
            ${layout === 'low' ? `#view::view-transition-group(loom-view) { transform: translateY(${Math.max(0, top - 60) + 56}px) !important }` : ''}
            ${layout === 'min' ? '#view { min-height: 3000px }' : ''}
            ${['column', 'grows'].includes(layout) ? 'body, main, #view { display: flex; flex-direction: column } main, #view, #view > .loom-source { flex: 1 0 auto }' : ''}`;
          document.head.append(style);
        }
        scrollTo({ top, behavior: 'instant' });
        return scrollY;
      }, [whole, top, layout]);
      await turn.waitForTimeout(500);
      const cdp = await turn.context().newCDPSession(turn);
      const frames = [];
      cdp.on('Page.screencastFrame', (f) => {
        frames.push({ at: f.metadata.timestamp * 1000, data: f.data });
        cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
      await turn.waitForTimeout(200);
      const { asked, updated, held: by } = await turn.evaluate(async () => {
        const asked = Date.now();
        let updated;
        const view = document.querySelector('#view');
        const held = [];
        for (const [name, scope] of [['page', document], ['stage', view]]) {
          const start = scope.startViewTransition;
          if (start) scope.startViewTransition = (update) => (held.push(name), start.call(scope, update));
        }
        await view.transition(async () => {
          updated = Date.now();
          await new Promise((resolve) => setTimeout(resolve, 300));
        }, { stay: true });
        delete document.startViewTransition;
        delete view.startViewTransition;
        return { asked, updated, held };
      });
      await cdp.send('Page.stopScreencast');
      await cdp.detach();
      const left = await turn.evaluate(() => [scrollY, document.querySelector('#view').getAttribute('style') || null]);
      assert.deepEqual(left, [held, null], 'the page is where it was, and the stage as it was');
      // The fall back to the page is not seen here, but costs twice the time on a phone.
      assert.deepEqual(by, [whole || layout === 'min' ? 'page' : 'stage'], `at ${top} px, what was held`);
      assert.ok(updated - asked < 500, `at ${top} px the canvas had its picture after ${updated - asked} ms`);
      const [before, during] = [frames.filter((f) => f.at < asked), frames.filter((f) => f.at >= asked && f.at < updated + 280)];
      assert.ok(before.length, 'a frame before the change');
      const changed = await turn.evaluate(async ([before, during]) => {
        const read = async (png) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
          const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
          c.drawImage(bitmap, 0, 0);
          return c.getImageData(0, 0, bitmap.width, bitmap.height).data;
        };
        const was = await read(before);
        return Promise.all(during.map(async (png) => (await read(png)).reduce((n, v, i) => n + (Math.abs(v - was[i]) > 24), 0)));
      }, [before.at(-1).data, during.map((f) => f.data)]);
      assert.ok(changed.every((n) => n < 60), `at ${top} px, colour values that changed in each frame: ${changed}`);
    }
    await turn.close();
  });

  // With the stage held alone the page goes on, and a finger may still scroll it.
  if (path === 'native') await check(`${path}: a page that scrolls while the stage is held shows the view where it is scrolled`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    const seen = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      scrollTo(0, 2500);
      await new Promise((resolve) => setTimeout(resolve, 500));
      const top = () => Math.round(view.querySelector('#lab').getBoundingClientRect().top - view.getBoundingClientRect().top);
      const seen = { place: top() };
      const turned = view.transition(() => {
        seen.held = top();
        seen.at = scrollY;
      }, { stay: true });
      while (!view.querySelector('.loom-canvas .loom-source')) await new Promise((resolve) => setTimeout(resolve));
      scrollBy({ top: 120, behavior: 'instant' });
      await turned;
      return { ...seen, after: top(), end: scrollY };
    });
    assert.deepEqual(seen, { place: seen.place, held: seen.place, at: 2620, after: seen.place, end: 2620 });
    await turn.close();
  });

  if (path === 'native') await check(`${path}: while the view transition holds the view, a stage outside the page stage stays live`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(async () => {
      document.querySelector('header').innerHTML = '<loom-stage bare id="nav" style="width: 300px"><button type="button" id="nav-button" style="width: 280px; height: 44px; background: rgb(0, 0, 255); border: 0">Go</button></loom-stage>';
      await customElements.whenDefined('loom-stage');
      await document.querySelector('#nav').ready;
    });
    await turn.waitForTimeout(800);
    const cdp = await turn.context().newCDPSession(turn);
    const frames = [];
    cdp.on('Page.screencastFrame', (f) => {
      frames.push({ at: f.metadata.timestamp * 1000, data: f.data });
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await turn.waitForTimeout(300);
    const held = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      // The page stage's compositor starts late (its pipelines take 500 ms more): the view
      // transition holds the view for that long.
      const D = GPUDevice.prototype;
      const compile = D.createRenderPipelineAsync;
      D.createRenderPipelineAsync = async function (...args) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        D.createRenderPipelineAsync = compile;
        return compile.apply(this, args);
      };
      const held = { from: 0, to: 0 };
      const holds = () => document.activeViewTransition || view.activeViewTransition;
      (function watch() {
        if (holds() && !held.from) {
          held.from = Date.now();
          // The nav changes while the view is held: a live stage shows it.
          document.querySelector('#nav-button').style.background = 'rgb(255, 0, 0)';
        }
        if (!holds() && held.from && !held.to) held.to = Date.now();
        if (!held.to) requestAnimationFrame(watch);
      })();
      await view.transition(() => document.querySelector('#lab').replaceWith(window.recipes()));
      return held;
    });
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
    assert.ok(held.to - held.from > 300, `the view transition held the view for ${held.to - held.from} ms`);
    const box = await turn.evaluate(() => document.querySelector('#nav-button').getBoundingClientRect().toJSON());
    // The screencast sends a frame when the screen changes.
    const during = frames.filter((f) => f.at > held.from && f.at < held.to - 20);
    assert.ok(during.length > 0, `frames while the view is held: ${JSON.stringify({ held, frames: frames.map((f) => Math.round(f.at - held.from)) })}`);
    const red = await turn.evaluate(async ([pngs, b]) => Promise.all(pngs.map(async (png) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const c = new OffscreenCanvas(1, 1);
      // Left of the button's label.
      c.getContext('2d').drawImage(bitmap, b.x + 20, b.y + b.height / 2, 1, 1, 0, 0, 1, 1);
      const [r, , bl] = c.getContext('2d').getImageData(0, 0, 1, 1).data;
      return [r, bl];
    })), [during.map((f) => f.data), box]);
    assert.ok(red.some(([r, bl]) => r > 150 && bl < 100), `the nav was shown as it changed while the view was held: ${JSON.stringify({ box, red })}`);
    await turn.close();
  });

  await check(`${path}: of the views asked for by name while the page turns only the last is built, and the one that turns stays as it is`, async () => {
    const quick = await open(browser, url);
    try {
      const seen = await quick.evaluate(async () => {
        const stage = document.querySelector('#view');
        const source = stage.source;
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const built = [];
        const go = (name, broken) => stage.transition(() => {
          built.push(name);
          if (broken) throw new Error(`no ${name}`);
          source.replaceChildren(Object.assign(document.createElement('section'), { id: name, innerHTML: `<h1 data-morph="title">${name}</h1><div style="height:1500px"></div>` }));
        }, { style: 'curl', view: name });
        const shown = () => source.firstElementChild.id;
        // From the call until the view goes back to the page, what the stage has in it, frame by frame.
        const turn = async (ask) => {
          built.length = 0;
          const during = new Set();
          let on = true;
          const look = () => {
            if (stage.querySelector(':scope > canvas') && built.length) during.add(shown());
            if (on) requestAnimationFrame(look);
          };
          look();
          const said = await ask();
          on = false;
          await wait(150);
          return { said, built: [...built], during: [...during], shown: shown(), top: scrollY };
        };
        const swapped = async () => { while (!built.length) await new Promise(requestAnimationFrame); };
        const out = {};
        out.before = await turn(() => Promise.all([go('a'), go('b'), go('c')]));
        out.after = await turn(async () => {
          const first = go('d');
          await swapped();
          await wait(80);
          const second = go('e');
          await wait(80);
          return Promise.all([first, second, go('f')]);
        });
        out.back = await turn(async () => {
          const first = go('g');
          await swapped();
          const second = go('h');
          await wait(60);
          return Promise.all([first, second, go('g')]);
        });
        out.broken = await turn(async () => {
          const first = go('i');
          await swapped();
          return Promise.all([first, go('j', true).catch((error) => error.message)]);
        });
        scrollTo(0, 700);
        out.scrolled = await turn(async () => {
          const first = go('k');
          await swapped();
          scrollTo(0, 500);
          return Promise.all([first, go('l')]);
        });
        out.paging = stage._moving;
        return out;
      });
      const { before, after, back, broken, scrolled } = seen;
      assert.deepEqual([before.said, before.built, before.shown], [[false, false, true], ['c'], 'c'], 'asked for before the swap');
      assert.deepEqual([after.said, after.built, after.shown], [[false, false, true], ['d', 'f'], 'f'], 'asked for after it');
      assert.deepEqual(after.during, ['d'], 'the view that turns stays as it is');
      assert.deepEqual([back.said, back.built, back.shown], [[true, false, true], ['g'], 'g'], 'back to the one that turns');
      assert.deepEqual([broken.said, broken.shown], [[false, 'no j'], 'i'], 'an error goes to whoever asked for that view');
      assert.deepEqual([scrolled.built, scrolled.top], [['k', 'l'], 0], 'the last one shows from its top');
      assert.equal(seen.paging, false);
    } finally {
      await quick.close();
    }
  });

  await check(`${path}: a page stage whose compositor cannot start gives its view back, and the view changes all the same`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    const r = await turn.evaluate(async () => {
      const view = document.querySelector('#view');
      // The page stage's canvas gets no WebGPU context: its effect host fails to start.
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return type === 'webgpu' && this.parentElement === view ? null : get.call(this, type, ...rest);
      };
      const fallbacks = [];
      view.addEventListener('loom-fallback', () => fallbacks.push(view.dataset.renderer));
      try {
        await view.transition(() => document.querySelector('#lab').replaceWith(window.recipes()));
      } finally {
        HTMLCanvasElement.prototype.getContext = get;
      }
      return {
        fallbacks,
        renderer: view.dataset.renderer,
        mode: view.dataset.mode ?? null,
        canvas: !!view.querySelector(':scope > canvas'),
        view: !!view.querySelector(':scope > .loom-source > #recipes'),
        height: view.style.height,
      };
    });
    assert.deepEqual(r, { fallbacks: ['dom'], renderer: 'dom', mode: null, canvas: false, view: true, height: '' });
    await turn.close();
  });

  if (path === 'polyfill') await check(`${path}: a press right after the turn, before its stage has started, lands`, async () => {
    const turn = await open(browser, url);
    turn.on('pageerror', (e) => errors.push(e.message));
    await turn.evaluate(() => document.querySelector('#view').transition(() => {
      const view = window.panels();
      view.querySelector('#eager button').onclick = () => (window.__pressed = true);
      document.querySelector('#lab').replaceWith(view);
    }, { cut: 'page' }));
    const box = await turn.evaluate(() => { const b = document.querySelector('#eager button').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
    await turn.mouse.move(...box);
    await turn.mouse.down();
    await turn.mouse.up();
    await turn.waitForFunction(() => window.__pressed, null, { timeout: 3000 });
    await turn.close();
  });

  await check(`${path}: nothing throws`, async () => {
    assert.deepEqual(errors, []);
  });
  await page.close();

  for (const [label, options] of [['with reduced motion', { reducedMotion: 'reduce' }], ['without WebGPU', { noGpu: true }]]) {
    await check(`${path}: ${label}, a page stage's transition updates at once`, async () => {
      const plain = await open(browser, url, options);
      const r = await plain.evaluate(async () => {
        let updated = false;
        const done = document.querySelector('#view').transition(() => {
          document.querySelector('#lab').replaceWith(window.recipes());
          updated = true;
        });
        const sync = updated;
        await done;
        return { sync, canvases: window.__canvases, view: !!document.querySelector('#recipes') };
      });
      assert.deepEqual(r, { sync: true, canvases: 0, view: true });
      await plain.close();
    });
  }

  await check(`${path}: with WebGPU and no adapter (Android's Advanced Protection), the views change, one after another`, async () => {
    const plain = await open(browser, url, { noAdapter: true });
    const seen = await plain.evaluate(async () => {
      const seen = [];
      for (let i = 0; i < 3; i++) await document.querySelector('#view').transition(() => { seen.push(i); });
      return seen;
    });
    assert.deepEqual(seen, [0, 1, 2]);
    await plain.close();
  });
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
