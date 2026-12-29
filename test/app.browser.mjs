// What an app's page asks of the stages, in Chrome with WebGPU, on Chrome's own
// HTML-in-Canvas and on the polyfill: names in the page's language, buttons that keep the
// page's look, removable rows that are not chips, a page's toasts at the bottom of the
// viewport, and a stage around a layout element that keeps its layout.
//   node test/app.browser.mjs            both paths
//   node test/app.browser.mjs --native   only the native path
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
    console.log(`  FAIL ${name}\n       ${error.message.split('\n').join('\n       ')}`);
  }
}

/** The colour of the page at a point, from a screenshot. */
async function pixel(page, x, y) {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(1, 1);
    c.getContext('2d').drawImage(bitmap, 0, 0);
    return [...c.getContext('2d').getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

async function run(path, browser, url) {
  console.log(`\n${path}`);
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The renderer says it when a stage's first frame has a picture of another size than the stage.
  const stretched = [];
  page.on('console', (message) => { if (message.text().includes('stretched to fit')) stretched.push(message.text()); });
  await page.goto(`${url}test/fixtures/app.html`);
  await page.waitForFunction(() => ['#navstage', '#content', '#dock'].every((s) => document.querySelector(s).dataset.renderer === 'webgpu'));
  await page.waitForTimeout(1100); // the boot sweep
  const style = (sel, ...props) => page.evaluate(([sel, props]) => {
    const cs = getComputedStyle(document.querySelector(sel));
    return Object.fromEntries(props.map((p) => [p, cs[p]]));
  }, [sel, props]);
  const attr = (sel, name) => page.evaluate(([sel, name]) => document.querySelector(sel).getAttribute(name), [sel, name]);

  await check(`${path}: the names DomLoom gives come in the element's language; the page's own win`, async () => {
    assert.equal(await attr('#chip > .loom-remove', 'aria-label'), 'Remove Garlic');
    assert.equal(await attr('#chip-it > .loom-remove', 'aria-label'), 'Rimuovi Aglio');
    assert.equal(await attr('#hold-it', 'aria-description'), 'Tieni premuto, o attiva due volte, per confermare');
    assert.equal(await attr('#hold-own', 'aria-description'), 'Tieni premuto per svuotare');
    assert.equal(await attr('#own > .loom-remove', 'aria-label'), 'Take out hemp');
  });

  await check(`${path}: a button with loom-plain keeps the page's look`, async () => {
    assert.deepEqual(await style('#styled', 'textTransform'), { textTransform: 'uppercase' }, 'other buttons keep the skin');
    const plain = await style('#plain', 'textTransform', 'letterSpacing', 'borderTopStyle');
    assert.equal(plain.textTransform, 'none');
    assert.equal(plain.letterSpacing, 'normal');
    assert.notEqual(plain.borderTopStyle, 'solid', 'no skin border');
  });

  await check(`${path}: removable="row" keeps the row's look; only a chip looks like a chip`, async () => {
    const row = await style('#row', 'paddingLeft', 'textTransform', 'borderTopStyle', 'display');
    assert.deepEqual(row, { paddingLeft: '0px', textTransform: 'none', borderTopStyle: 'none', display: 'grid' });
    assert.equal((await style('#chip', 'textTransform')).textTransform, 'uppercase', 'a chip is still a chip');
    assert.ok(await page.evaluate(() => !!document.querySelector('#row > button.loom-remove')), 'the row has its remove button');
  });

  await check(`${path}: a remove button with content of its own gets no drawn cross`, async () => {
    assert.equal((await style('#own > .loom-remove', 'backgroundImage')).backgroundImage, 'none');
    assert.notEqual((await style('#chip > .loom-remove', 'backgroundImage')).backgroundImage, 'none', 'the button DomLoom adds has its cross');
  });

  await check(`${path}: a stage with fill takes the height its parent gives it, and bare lets the page show`, async () => {
    const box = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const link = r('#navstage a[aria-current]');
      return { stage: r('#navstage').height, nav: r('#navstage nav').height, link: link.top + link.height / 2, header: r('header').height };
    });
    assert.equal(box.stage, 70, 'the stage is as tall as the header');
    assert.equal(box.nav, 70, 'the nav fills it');
    assert.ok(Math.abs(box.link - 35) < 2, `the links are centred in the header (${box.link})`);
    // Beside the links, inside the stage: the header's colour, not a panel.
    const stage = await page.evaluate(() => {
      const r = document.querySelector('#navstage').getBoundingClientRect();
      return { x: Math.round(r.right - 8), y: Math.round(r.top + 8) };
    });
    const [r, g, b] = await pixel(page, stage.x, stage.y);
    assert.ok(Math.abs(r - 0x2a) < 6 && Math.abs(g - 0x1a) < 6 && Math.abs(b - 0x4a) < 6, `the header shows through (${r},${g},${b})`);
  });

  await check(`${path}: the first frame of a stage is not stretched: not with fill, not when the content grows as it starts`, async () => {
    const [grown, filled] = await page.evaluate(async () => {
      const started = async (html, change) => {
        const box = document.createElement('div');
        box.innerHTML = html;
        const stage = box.querySelector('loom-stage');
        // Told in the task of the change: before the next frame, on Chrome's own path the first.
        const heights = await new Promise((resolve) => {
          const watch = new MutationObserver(() => {
            if (stage.dataset.renderer === 'loading') change?.(stage);
            if (stage.dataset.renderer !== 'webgpu') return;
            watch.disconnect();
            resolve([stage.offsetHeight, stage.querySelector('canvas').firstElementChild.offsetHeight]);
          });
          watch.observe(stage, { attributes: true, attributeFilter: ['data-renderer'] });
          document.querySelector('#content').before(box);
        });
        await new Promise((resolve) => setTimeout(resolve, 300));
        box.remove();
        return heights;
      };
      return [
        await started('<loom-stage><p style="height: 40px">Late</p></loom-stage>', (stage) => { stage.querySelector('p').style.height = '90px'; }),
        await started('<div style="display: grid; height: 70px"><loom-stage bare fill><nav style="height: 49px">Links</nav></loom-stage></div>'),
      ];
    });
    assert.equal(grown[0], grown[1]);
    assert.ok(grown[0] >= 90, `the stage has grown (${grown[0]})`);
    assert.deepEqual(filled, [70, 70]);
    assert.deepEqual(stretched, []);
  });

  await check(`${path}: current="line" marks the current page with a line on its bottom edge, inside the canvas, and nothing else`, async () => {
    await page.mouse.move(500, 650);
    await page.waitForTimeout(600);
    const geo = () => page.evaluate(() => {
      const box = (s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
      };
      return { canvas: box('#navstage canvas'), current: box('#navstage a[aria-current]'), other: box('#navstage a:not([aria-current])') };
    });
    const header = (rgb) => Math.abs(rgb[0] - 0x2a) < 8 && Math.abs(rgb[1] - 0x1a) < 8 && Math.abs(rgb[2] - 0x4a) < 8;
    const lit = (rgb) => rgb[1] > 150 && rgb[2] > 150;
    // In the item's padding, clear of its text: the line on the last rows, the header above.
    const marked = async (item) => ({
      line: lit(await pixel(page, item.left + 4, item.bottom - 2)),
      above: header(await pixel(page, item.left + 4, item.bottom - 6)),
      top: header(await pixel(page, item.left + 4, item.top + 4)),
    });
    let g = await geo();
    assert.equal(g.current.bottom, g.canvas.bottom, 'the item reaches the bottom of the canvas');
    assert.deepEqual(await marked(g.current), { line: true, above: true, top: true }, 'a line on the bottom edge, no glass, tint or diamond');
    assert.deepEqual(await marked(g.other), { line: false, above: true, top: true }, 'nothing under the other page');
    await page.evaluate(() => {
      const [a, b] = document.querySelectorAll('#navstage a');
      a.removeAttribute('aria-current');
      b.setAttribute('aria-current', 'page');
    });
    await page.waitForTimeout(900);
    g = await geo();
    assert.deepEqual(await marked(g.current), { line: true, above: true, top: true }, 'the line moved to the new page');
    assert.deepEqual(await marked(g.other), { line: false, above: true, top: true }, 'and left the old one');
  });

  await check(`${path}: without WebGPU, current="line" is the same line, drawn by CSS`, async () => {
    const plain = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await plain.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
    await plain.goto(`${url}test/fixtures/app.html`);
    await plain.waitForFunction(() => document.querySelector('#navstage').dataset.renderer === 'dom');
    const looks = await plain.evaluate(() => [...document.querySelectorAll('#navstage a')].map((a) => {
      const cs = getComputedStyle(a);
      return { shadow: cs.boxShadow, border: cs.borderBottomStyle, background: cs.backgroundColor };
    }));
    assert.deepEqual(looks, [
      { shadow: 'rgb(127, 240, 255) 0px -3px 0px 0px inset', border: 'none', background: 'rgba(0, 0, 0, 0)' },
      { shadow: 'none', border: 'none', background: 'rgba(0, 0, 0, 0)' },
    ]);
    await plain.close();
  });

  await check(`${path}: the reticle stays inside the stage, on the keyboard and the pointer; reticle="focus" keeps it to the keyboard`, async () => {
    // Every rectangle the reticle hands to the skin, with its stage and alpha.
    await page.evaluate(async () => {
      const { extendSkin, getSkin } = await import('/src/core/skin.js');
      const draw = getSkin('holo').draw.reticle;
      window.__reticles = [];
      extendSkin('holo', {
        reticle(scene, state, ctx) {
          window.__reticles.push({ stage: state.el?.closest('loom-stage')?.id, rect: [...state.rect], alpha: state.alpha });
          return draw(scene, state, ctx);
        },
      });
    });
    const last = (stage) => page.evaluate((stage) => window.__reticles.filter((r) => r.stage === stage).at(-1) ?? null, stage);
    const [w, h] = await page.evaluate(() => {
      const s = document.querySelector('#navstage .loom-source');
      return [s.offsetWidth, s.offsetHeight];
    });
    // Drawn, inside the stage on every side; `edges` are the sides it is pulled in on.
    const inside = (r, label) => {
      assert.ok(r && r.alpha > 0.9, `${label}: the reticle shows`);
      const [x, y, rw, rh] = r.rect;
      assert.ok(x >= 4 && y >= 4 && x + rw <= w - 4 && y + rh <= h - 4, `${label}: inside the stage (${r.rect.map(Math.round)} in ${w}×${h})`);
      return [Math.round(x), Math.round(y), Math.round(x + rw), Math.round(y + rh)];
    };
    const centre = (sel) => page.evaluate((sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }, sel);
    const hover = async (sel) => {
      const [x, y] = await centre(sel);
      await page.mouse.move(x, y, { steps: 4 });
      await page.waitForTimeout(700);
    };
    const rest = async () => {
      await page.evaluate(() => document.activeElement?.blur());
      await page.mouse.move(500, 650);
      await page.waitForTimeout(700);
      await page.evaluate(() => (window.__reticles = []));
    };

    // The keyboard on the first link: it touches the canvas on the left, the top and the bottom.
    await rest();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#recipes');
    await page.waitForTimeout(700);
    let [x0, y0, , y1] = inside(await last('navstage'), 'keyboard, first link');
    assert.deepEqual([x0, y0, y1], [4, 4, h - 4], 'pulled in on the three edges it would cross');

    // The pointer on the first link and on the last (which touches the right edge).
    await rest();
    await hover('#navstage a[href="#recipes"]');
    [x0, y0, , y1] = inside(await last('navstage'), 'pointer, first link');
    assert.deepEqual([x0, y0, y1], [4, 4, h - 4], 'first link: pulled in left, top and bottom');
    await hover('#navstage a[href="#stock"]');
    const [, top, right, bottom] = inside(await last('navstage'), 'pointer, last link');
    assert.deepEqual([top, right, bottom], [4, w - 4, h - 4], 'last link: pulled in top, right and bottom');

    // reticle="focus" on the nav: the pointer gets none, the keyboard still does.
    await page.evaluate(() => document.querySelector('#navstage nav').setAttribute('reticle', 'focus'));
    await rest();
    await hover('#navstage a[href="#stock"]');
    const shown = await page.evaluate(() => window.__reticles.filter((r) => r.stage === 'navstage' && r.alpha > 0.05).length);
    assert.equal(shown, 0, 'reticle="focus": no reticle on hover');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(700);
    inside(await last('navstage'), 'reticle="focus", keyboard');
    await page.evaluate(() => document.querySelector('#navstage nav').removeAttribute('reticle'));
    await rest();

    // A button inside a panel: its reticle is as it was, five pixels around it.
    const button = await page.evaluate(() => {
      const b = document.querySelector('#styled').getBoundingClientRect();
      return [b.x + b.width / 2, b.y + b.height / 2];
    });
    await page.mouse.move(button[0], button[1], { steps: 4 });
    await page.waitForTimeout(900);
    const inner = await last('content');
    const expected = await page.evaluate(() => {
      const b = document.querySelector('#styled').getBoundingClientRect();
      const s = document.querySelector('#content .loom-source').getBoundingClientRect();
      return [b.x - s.x - 5, b.y - s.y - 5, b.width + 10, b.height + 10];
    });
    assert.ok(inner.rect.every((v, i) => Math.abs(v - expected[i]) < 0.5), `unchanged: ${inner.rect.map(Math.round)} vs ${expected.map(Math.round)}`);
    await page.mouse.move(500, 650);
  });

  await check(`${path}: a stylesheet that arrives after the stages have started recolours them`, async () => {
    const holo = () => page.evaluate(async () => {
      const { extendSkin, getSkin } = await import('/src/core/skin.js');
      const draw = getSkin('holo').draw.current;
      let seen = null;
      extendSkin('holo', { current(scene, state, ctx) { seen = [...ctx.colors.holo]; return draw(scene, state, ctx); } });
      const stage = document.querySelector('#navstage');
      for (let i = 0; i < 40 && !seen; i++) {
        stage.wake();
        await new Promise((r) => requestAnimationFrame(r));
      }
      extendSkin('holo', { current: draw });
      return seen?.map((v) => Math.round(v * 255));
    });
    const before = await holo();
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.id = 'late';
      style.textContent = 'loom-stage { --loom-holo: rgb(237, 184, 97); }';
      document.head.append(style);
    });
    await page.waitForTimeout(150);
    const after = await holo();
    assert.notDeepEqual(before, [237, 184, 97], `the default first (${before})`);
    assert.deepEqual(after, [237, 184, 97], `then the page's colour (${after})`);
    await page.evaluate(() => document.querySelector('#late').remove());
    await page.evaluate(() => document.head.append(Object.assign(document.createElement('style'), { textContent: '' })));
    await page.waitForTimeout(150);
  });

  await check(`${path}: a stylesheet of the page that is still on its way when the stages start recolours them`, async () => {
    // Safari runs a module without waiting for the page's stylesheets; an async one does not wait anywhere.
    const slow = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    let arrive;
    const asked = new Promise((resolve) => (arrive = resolve));
    await slow.route('**/slow.css', async (route) => {
      await asked;
      await route.fulfill({ contentType: 'text/css', body: 'loom-stage { --loom-holo: rgb(237, 184, 97); }' });
    });
    await slow.route('**/fixtures/app.html', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('<script type="module"', '<script async type="module"').replace('</body>', '<link rel="stylesheet" href="/slow.css"></body>');
      await route.fulfill({ response, body });
    });
    await slow.goto(`${url}test/fixtures/app.html`, { waitUntil: 'commit' });
    await slow.waitForFunction(() => document.querySelector('#navstage')?.dataset.renderer === 'webgpu', null, { timeout: 15000 });
    const holo = () => slow.evaluate(async () => {
      const { extendSkin, getSkin } = await import('/src/core/skin.js');
      const draw = getSkin('holo').draw.current;
      let seen = null;
      extendSkin('holo', { current(scene, state, ctx) { seen = [...ctx.colors.holo]; return draw(scene, state, ctx); } });
      for (let i = 0; i < 40 && !seen; i++) {
        document.querySelector('#navstage').wake();
        await new Promise((r) => requestAnimationFrame(r));
      }
      extendSkin('holo', { current: draw });
      return seen?.map((v) => Math.round(v * 255));
    });
    const before = await holo();
    arrive();
    await slow.waitForFunction(() => getComputedStyle(document.querySelector('#navstage')).getPropertyValue('--loom-holo').includes('237'), null, { timeout: 5000 });
    await slow.waitForTimeout(200);
    const after = await holo();
    await slow.close();
    assert.ok(before && before.join() !== '237,184,97', `the default first (${before})`);
    assert.deepEqual(after, [237, 184, 97], `then the page's colour (${after})`);
  });

  await check(`${path}: boot="none" around the stages starts them without the boot sweep`, async () => {
    // Whether a stage still runs its sweep a moment after it has started.
    const sweeping = (p) => p.evaluate(async () => {
      const stage = document.querySelector('#content');
      await stage.ready;
      await new Promise((r) => setTimeout(r, 150));
      return stage._needsFrames();
    });
    const plain = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    // A stage that starts half a second late skips the sweep on purpose, and a shader the browser
    // has not compiled yet takes longer than that: load again until the start is quick.
    let swept = false;
    for (let i = 0; i < 6 && !swept; i++) {
      await plain.goto(`${url}test/fixtures/app.html`);
      swept = await sweeping(plain);
    }
    assert.equal(swept, true, 'without it, the stage sweeps');
    const still = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    // On <html>, as an app sets it while it starts (before the stages start).
    await still.addInitScript(() => {
      new MutationObserver((_, o) => {
        if (!document.documentElement) return;
        document.documentElement.setAttribute('boot', 'none');
        o.disconnect();
      }).observe(document, { childList: true });
    });
    await still.goto(`${url}test/fixtures/app.html`);
    assert.equal(await sweeping(still), false, 'with it, the stage is still');
    await plain.close();
    await still.close();
  });

  await check(`${path}: bleed="inline" gives the reticle room past the outer links, and nothing moves`, async () => {
    // The page as an app writes it: bleed in the markup, before the stage starts.
    const other = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await other.addInitScript(() => {
      new MutationObserver((_, o) => {
        const nav = document.querySelector('#navstage');
        if (!nav) return;
        nav.setAttribute('bleed', 'inline');
        o.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await other.goto(`${url}test/fixtures/app.html`);
    await other.waitForFunction(() => document.querySelector('#navstage').dataset.renderer === 'webgpu');
    await other.waitForTimeout(1100);
    const measure = (p) => p.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.width)]; };
      return { stage: r(document.querySelector('#navstage')), links: [...document.querySelectorAll('#navstage a')].map(r) };
    });
    const plain = await measure(page);
    const bled = await measure(other);
    assert.deepEqual(bled.links, plain.links, 'the links are where they are without bleed');
    assert.deepEqual(bled.stage, [plain.stage[0] - 12, plain.stage[1] + 24], 'the stage reaches 12 px past its box on each side');
    await other.evaluate(async () => {
      const { extendSkin, getSkin } = await import('/src/core/skin.js');
      const draw = getSkin('holo').draw.reticle;
      window.__reticles = [];
      extendSkin('holo', { reticle(scene, state, ctx) { window.__reticles.push({ rect: [...state.rect], alpha: state.alpha }); return draw(scene, state, ctx); } });
    });
    const [x, w] = bled.links[0];
    const y = await other.evaluate(() => { const b = document.querySelector('#navstage a').getBoundingClientRect(); return b.y + b.height / 2; });
    await other.mouse.move(x + w / 2, y, { steps: 4 });
    await other.waitForTimeout(900);
    const reticle = await other.evaluate(() => window.__reticles.at(-1));
    const left = 12; // the first link, in the stage's content
    assert.ok(reticle?.alpha > 0.9 && reticle.rect[0] < left - 2, `the reticle reaches past the first link (${reticle?.rect.map(Math.round)}, link at ${left})`);
    await other.close();
  });

  await check(`${path}: --loom-radius rounds a panel, whose corners show the void`, async () => {
    const r = await page.evaluate(() => {
      const b = document.querySelector('#content').getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y) };
    });
    const corner = await pixel(page, r.x + 1, r.y + 1);
    await page.evaluate(() => {
      const s = document.querySelector('#content');
      s.style.setProperty('--loom-cut', '0px');
      s.style.setProperty('--loom-radius', '14px');
    });
    await page.waitForTimeout(800);
    const frame = await page.evaluate(() => getComputedStyle(document.querySelector('#content .loom-source'), '::before').borderTopLeftRadius);
    assert.equal(frame, '14px', 'the frame is rounded');
    const rounded = await pixel(page, r.x + 1, r.y + 1);
    const panel = await pixel(page, r.x + 40, r.y + 6);
    assert.ok(rounded.every((v, i) => Math.abs(v - corner[i]) < 6), `the corner shows the void (${rounded} vs ${corner})`);
    assert.ok(panel.some((v, i) => Math.abs(v - corner[i]) > 6), `the panel is not the void (${panel})`);
    await page.evaluate(() => {
      const s = document.querySelector('#content');
      s.style.removeProperty('--loom-cut');
      s.style.removeProperty('--loom-radius');
    });
    await page.waitForTimeout(600);
  });

  await check(`${path}: toasts="viewport" shows the page's toasts at the bottom centre of the viewport`, async () => {
    await page.evaluate(() => {
      const li = document.createElement('li');
      li.id = 'toast';
      li.textContent = 'Recipe saved';
      document.querySelector('[toasts=viewport]').append(li);
    });
    await page.waitForTimeout(800);
    // The stage, and the list and the toast in it: all three span the same width.
    const place = () => page.evaluate(() => {
      const r = document.querySelector('#dock').getBoundingClientRect();
      const inner = ['[toasts=viewport]', '#toast'].map((s) => {
        const b = document.querySelector(s).getBoundingClientRect();
        return [Math.round(b.left - r.left), Math.round(r.right - b.right)];
      });
      if (inner.some(([l, rr]) => l !== 0 || rr !== 0)) return { inner };
      return { left: Math.round(r.left), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), width: Math.round(r.width) };
    });
    const before = await place();
    assert.deepEqual(before, { left: 290, right: 290, bottom: 16, width: 420 });
    await page.evaluate(() => scrollBy(0, 900));
    await page.waitForTimeout(200);
    assert.deepEqual(await place(), before, 'it stays when the page scrolls');
    await page.setViewportSize({ width: 390, height: 700 });
    await page.waitForTimeout(400);
    assert.deepEqual(await place(), { left: 16, right: 16, bottom: 16, width: 358 }, 'on a phone it spans the width');
    // A bar the page keeps at the bottom: the list rises above it.
    await page.evaluate(() => document.body.style.setProperty('--loom-toasts-bottom', '92px'));
    await page.waitForTimeout(200);
    assert.deepEqual(await place(), { left: 16, right: 16, bottom: 92, width: 358 }, '--loom-toasts-bottom raises it');
    await page.evaluate(() => document.body.style.removeProperty('--loom-toasts-bottom'));
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForTimeout(400);
    const close = await page.evaluate(() => {
      const r = document.querySelector('#toast > .loom-remove').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
    await page.mouse.click(close[0], close[1]);
    await page.waitForFunction(() => !document.querySelector('#toast'), null, { timeout: 4000 });
  });

  await check(`${path}: while a toast of the page leaves, the one under it stays and takes clicks`, async () => {
    await page.evaluate(() => {
      const list = document.querySelector('[toasts=viewport]');
      window.__undone = 0;
      for (const id of ['older', 'newer']) {
        const li = document.createElement('li');
        li.id = id;
        li.dataset.timeout = '60s';
        li.textContent = id;
        list.append(li);
      }
      const button = document.createElement('button');
      button.id = 'undo';
      button.textContent = 'Undo';
      button.addEventListener('click', () => window.__undone++);
      document.querySelector('#newer').append(button);
    });
    await page.waitForTimeout(1200);
    const at = () => page.evaluate(() => {
      const r = document.querySelector('#undo').getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    });
    const before = await at();
    await page.evaluate(() => {
      const older = document.querySelector('#older');
      window.__left = document.querySelector('#dock').discard(older);
    });
    await page.waitForFunction(() => !document.querySelector('#older'));
    for (let i = 1; i <= 4; i++) {
      await page.mouse.click(...before);
      assert.equal(await page.evaluate(() => window.__undone), i, `click ${i} while the older one crumbles`);
      await page.waitForTimeout(60);
    }
    assert.deepEqual(await at(), before, 'it has not moved');
    await page.evaluate(() => window.__left);
    await page.waitForTimeout(200);
    assert.deepEqual(await at(), before, 'nor when the list gets shorter');
    const [list, newer] = await page.evaluate(() => ['[toasts=viewport]', '#newer'].map((s) => document.querySelector(s).getBoundingClientRect().height));
    assert.equal(Math.round(list), Math.round(newer), 'the list is as tall as what it holds');
    await page.evaluate(() => document.querySelector('#newer').remove());
    await page.waitForTimeout(300);
  });

  await check(`${path}: what a toast leaves behind is the page, and the toast under it shows in every frame`, async () => {
    const box = await page.evaluate(async () => {
      // A light page behind the toasts: what is not drawn must let it through.
      const back = document.createElement('div');
      back.id = 'back';
      back.style.cssText = 'position: fixed; inset: 0; background: #fff; z-index: 2147482000;';
      document.body.append(back);
      // Higher than the bottom: after a resize the screencast leaves out the last rows.
      document.body.style.setProperty('--loom-toasts-bottom', '200px');
      const list = document.querySelector('[toasts=viewport]');
      for (const id of ['older', 'newer']) {
        const li = document.createElement('li');
        li.id = id;
        li.dataset.timeout = '60s';
        li.textContent = id;
        list.append(li);
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return ['#older', '#newer'].map((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y) + 6, width: 60, height: Math.round(r.height) - 12 };
      });
    });
    const cdp = await page.context().newCDPSession(page);
    const shots = [];
    cdp.on('Page.screencastFrame', (f) => {
      shots.push(f.data);
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelector('#dock').discard(document.querySelector('#older')));
    await page.waitForTimeout(500);
    await cdp.send('Page.stopScreencast');
    await cdp.detach();
    // The mean brightness of both places, frame by frame.
    const light = await page.evaluate(async ([shots, box]) => {
      const out = [];
      for (const b64 of shots) {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        out.push(box.map((b) => {
          const c = new OffscreenCanvas(b.width, b.height);
          c.getContext('2d').drawImage(bitmap, -b.x, -b.y);
          const d = c.getContext('2d').getImageData(0, 0, b.width, b.height).data;
          return Math.round(d.reduce((sum, v, i) => sum + (i % 4 < 3 ? v : 0), 0) / (d.length / 4 * 3));
        }));
      }
      return out;
    }, [shots, box]);
    const line = light.map((l) => l.join('/')).join(' ');
    assert.ok(light.length > 10, `frames: ${light.length}`);
    assert.equal(light.at(-1)[0], 255, `the page shows where the older one was (${line})`);
    const older = light.map((l) => l[0]);
    const darkest = older.lastIndexOf(Math.min(...older));
    assert.ok(older[0] - older[darkest] < 12, `it fades into the page, not into black (${line})`);
    const newer = light.map((l) => l[1]);
    assert.ok(Math.max(...newer) - Math.min(...newer) < 25, `the newer one is always there (${line})`);
    await page.evaluate(() => {
      document.querySelector('#newer').remove();
      document.querySelector('#back').remove();
      document.body.style.removeProperty('--loom-toasts-bottom');
    });
    await page.waitForTimeout(300);
  });

  await check(`${path}: reveal() from a point keeps the place, waits for what lands, and says whether it draws`, async () => {
    const app = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await app.goto(`${url}test/fixtures/app.html`);
    await app.waitForFunction(() => document.querySelector('#content').dataset.renderer === 'webgpu');
    await app.waitForTimeout(1200);
    /** How much of a row is not panel: from its left half, or its right one. */
    const ink = async (side) => {
      const box = await app.evaluate(() => { const r = document.querySelector('#landing').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      const clip = { x: Math.round(box.x) + (side ? Math.round(box.width / 2) : 0), y: Math.round(box.y) + 1, width: Math.floor(box.width / 2) - 1, height: Math.floor(box.height) - 2 };
      const png = await app.screenshot({ clip });
      return app.evaluate(async (b64) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
        c.drawImage(bitmap, 0, 0);
        const { data } = c.getImageData(0, 0, bitmap.width, bitmap.height);
        let n = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 420) n++;
        return n;
      }, png.toString('base64'));
    };
    try {
      const said = await app.evaluate(() => {
        const stage = document.querySelector('#content');
        const row = Object.assign(document.createElement('p'), { id: 'landing', innerHTML: 'WWWWWWWW <button type="button">Eat</button> <span style="float:right">MMMMMMMM</span>' });
        document.querySelector('#row').after(row);
        const box = row.getBoundingClientRect();
        window.said = stage.reveal(row, { from: [box.left + 4, box.top + 8], after: new Promise((resolve) => (window.land = resolve)), color: '#ffbf5b' });
        return [window.said, row.offsetHeight > 10];
      });
      assert.deepEqual(said, [true, true]);
      await app.waitForTimeout(700);
      assert.deepEqual([await ink(0), await ink(1)], [0, 0], 'it has its place, and is not seen');
      // It lands: the grains spread from the left, and all of it is there at the end.
      const order = await app.evaluate(async () => {
        const stage = document.querySelector('#content');
        window.land();
        const rest = await stage.atRest();
        return rest;
      });
      assert.equal(order, true);
      const whole = [await ink(0), await ink(1)];
      assert.ok(whole[0] > 60 && whole[1] > 60, `all of it: ${whole}`);
      // Held again and never landing: the focus has it at once. What fails to land lets it in too.
      const rests = (arg) => app.evaluate(async (how) => {
        const stage = document.querySelector('#content');
        const row = document.querySelector('#landing');
        const wait = (ms, what) => new Promise((resolve) => setTimeout(resolve, ms, what));
        stage.reveal(row, { after: how === 'fails' ? Promise.reject(new Error('lost')) : new Promise(() => {}) });
        const first = how === 'fails' ? null : await Promise.race([stage.atRest().then(() => 'rest'), wait(900, 'held')]);
        if (how === 'focus') row.querySelector('button').focus();
        if (how === 'again') stage.reveal(row);
        const then = await Promise.race([stage.atRest().then(() => 'rest'), wait(2500, 'held')]);
        document.activeElement.blur();
        return [first, then];
      }, arg);
      assert.deepEqual(await rests('focus'), ['held', 'rest'], 'the focus shows it');
      assert.deepEqual(await rests('again'), ['held', 'rest'], 'the last word counts');
      assert.deepEqual(await rests('fails'), [null, 'rest'], 'what does not land lets it in');
    } finally {
      await app.close();
    }
    const plain = await browser.newPage();
    await plain.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
    await plain.goto(`${url}test/fixtures/app.html`);
    assert.equal(await plain.evaluate(() => document.querySelector('#content').reveal(document.querySelector('#row'), { from: [0, 0] })), false, 'plain HTML: the app does as it likes');
    await plain.close();
  });

  await check(`${path}: atRest() resolves when what is in the stage stays where it is, not before`, async () => {
    const app = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    await app.goto(`${url}test/fixtures/select.html`);
    await app.waitForFunction(() => [...document.querySelectorAll('body > loom-stage')].every((s) => s.dataset.renderer === 'webgpu'));
    await app.waitForTimeout(1200);
    try {
      const seen = await app.evaluate(async () => {
        const stage = document.querySelector('#form');
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const lines = document.createElement('div');
        lines.innerHTML = `<details><summary>More</summary><p style="height:90px">Body</p></details>${'<p>Line</p>'.repeat(4)}<button id="last">Last</button>`;
        stage.source.append(lines);
        await wait(900);
        const place = () => { const r = document.querySelector('#last').getBoundingClientRect(); return [r.top, r.height].map((v) => Math.round(v * 10) / 10).join(); };
        const out = {};
        const after = async (name, change) => {
          const from = place();
          const t = performance.now();
          const changed = change();
          const rest = await stage.atRest();
          const ms = performance.now() - t;
          const at = place();
          await wait(700);
          out[name] = { rest, ms, moved: at !== from, stays: at === place() ? true : `${at} -> ${place()}` };
          await changed;
        };
        await after('nothing', () => {});
        await after('a line more', () => { lines.children[1].insertAdjacentHTML('afterend', '<p>One more</p>'); });
        await after('three lines less', () => { for (const p of [...lines.querySelectorAll(':scope > p')].slice(0, 3)) p.remove(); });
        await after('a body that opens', () => { lines.querySelector('summary').click(); });
        await after('and shuts', () => { lines.querySelector('summary').click(); });
        let done = false;
        await after('a transition', () => stage.transition(() => { lines.append(lines.children[1]); }, { morph: [lines.children[1]] }).then(() => { done = true; }));
        out['a transition'].done = done;
        return out;
      });
      for (const [name, { rest, ms, moved, stays, done }] of Object.entries(seen)) {
        assert.equal(rest, true, name);
        assert.equal(stays, true, `${name}: it stays where it was measured`);
        assert.equal(moved, name !== 'nothing', `${name}: it had moved`);
        if (name === 'nothing') assert.ok(ms < 250, `at rest already: ${ms} ms`);
        if (done !== undefined) assert.equal(done, true, name);
      }
      // A list over the page, and a menu's overlay: not before they have gone.
      const over = '#toolbar [data-loom-float]';
      const sort = await app.locator('#sort').boundingBox();
      await app.mouse.click(sort.x + 40, sort.y + sort.height / 2);
      const open = await app.evaluate(async (s) => [await document.querySelector('#toolbar').atRest(), document.querySelector(s).matches(':popover-open')], over);
      assert.deepEqual(open, [true, true], 'an open list is at rest');
      await app.locator(`${over} [role=option]`).nth(2).click();
      const shut = await app.evaluate(async (s) => {
        const before = document.querySelector(s).matches(':popover-open');
        return [before, await document.querySelector('#toolbar').atRest(), document.querySelector(s).matches(':popover-open')];
      }, over);
      assert.deepEqual(shut, [true, true, false], 'a list that shuts has gone');
      await app.click('#menu-button');
      const menu = await app.evaluate(async () => {
        const stage = document.querySelector('#menu loom-stage');
        const rest = await stage.atRest();
        return [rest, Math.round((stage.behavior('overlays')?.open.x ?? 1) * 50) / 50]; // (a spring: it may be a hair past)
      });
      assert.deepEqual(menu, [true, 1], 'an overlay has opened');
    } finally {
      await app.close();
    }
    const plain = await browser.newPage();
    await plain.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
    await plain.goto(`${url}test/fixtures/app.html`);
    assert.equal(await plain.evaluate(() => document.querySelector('#content').atRest()), true, 'plain HTML is at rest');
    await plain.close();
  });

  await check(`${path}: nothing throws`, async () => {
    assert.deepEqual(errors, []);
  });
  await page.close();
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
