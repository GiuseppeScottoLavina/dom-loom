// A list option and the body of <details> take presses on the frame in which they appear,
// including the first frames after their DOM state changes. Run on both WebGPU paths.
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

const paths = ['native', 'polyfill'].filter((path, _, all) => !all.some((p) => process.argv.includes(`--${p}`)) || process.argv.includes(`--${path}`));
const { server, url } = await startServer();
const failures = [];

for (const path of paths) {
  const browser = await launch({ polyfill: path === 'polyfill' });
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  page.on('pageerror', (error) => failures.push(`${path}: ${error.message}`));
  let phase = 'WebGPU startup';
  await page.addInitScript(() => {
    window.__fallbacks = [];
    document.addEventListener('loom-fallback', (event) => {
      window.__fallbacks.push([event.target.id, String(event.detail?.error)]);
    }, true);
  });
  try {
    await page.goto(`${url}test/fixtures/opening.html`);
    await page.waitForFunction(() => [...document.querySelectorAll('body > loom-stage')].every((stage) => stage.dataset.renderer === 'webgpu'), null, { timeout: 30000 });
    await page.waitForTimeout(500);

    const mode = await page.locator('#line').getAttribute('data-mode');
    assert.ok(mode?.startsWith(path), `expected ${path}, got ${mode}`);
    await page.evaluate(() => {
      window.__picks = [];
      document.querySelector('#oil').addEventListener('change', (e) => window.__picks.push(e.target.value));
    });
    for (let i = 0; i < 8; i++) {
      phase = `option ${i}`;
      const input = page.locator('#oil');
      await input.fill('');
      await input.focus();
      await page.keyboard.type('sal');
      const option = page.locator('.loom-listbox [role="option"]').filter({ hasText: 'Salmon extract' });
      await option.waitFor({ state: 'visible', timeout: 2000 });
      const box = await option.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, `${path}: option ${i} has a visible position`);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.equal(await input.inputValue(), 'Salmon extract', `${path}: the option press ${i} lands`);
    }

    assert.deepEqual(await page.evaluate(() => window.__picks), Array(8).fill('Salmon extract'));
    await page.mouse.move(8, 8);
    phase = 'keyboard and cancellation';
    const oil = page.locator('#oil');
    await oil.fill('sal');
    await page.keyboard.press('Escape');
    assert.equal(await oil.getAttribute('aria-expanded'), 'false');
    assert.ok(await oil.evaluate(el => el === document.activeElement));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await oil.inputValue(), 'Salmon oil');
    await oil.fill('sal');
    const target = await page.getByRole('option', { name: 'Salmon extract' }).boundingBox();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await oil.inputValue(), 'sal', 'Escape cancels an option held under the pointer');

    for (let i = 0; i < 8; i++) {
      phase = `details ${i}`;
      await page.evaluate(() => { document.querySelector('#prices').open = false; window.__clicks.length = 0; });
      await page.waitForTimeout(250);
      const summary = await page.locator('#prices summary').boundingBox();
      await page.mouse.click(summary.x + summary.width / 2, summary.y + summary.height / 2);
      await page.waitForFunction(() => document.querySelector('#prices').open, null, { polling: 'raf' });
      // A polyfill source can still be scaled to the previous texture. Its DOM
      // box can put the pointer over blank space, far below the actual button.
      // Measure the live layout in canvas CSS pixels without waiting for a frame.
      const button = await page.locator('#check').evaluate((el) => {
        const source = el.closest('.loom-source');
        const origin = source.getBoundingClientRect();
        const canvas = el.closest('loom-stage').querySelector('canvas').getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const sx = source.offsetWidth / origin.width;
        const sy = source.offsetHeight / origin.height;
        return {
          x: canvas.left + (box.left - origin.left) * sx,
          y: canvas.top + (box.top - origin.top) * sy,
          width: box.width * sx,
          height: box.height * sy,
        };
      });
      assert.ok(button && button.width > 0 && button.height > 0, `${path}: details button ${i} has a visible position`);
      await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
      assert.deepEqual(await page.evaluate(() => window.__clicks), ['check'], `${path}: the button press ${i} lands while details opens`);
    }

    // A row makes room for itself: the button under it is seen on its way down, and in the page it is
    // already there, past the edge of the card that holds the stage. Before its new picture is there it
    // is still seen where it was (Chrome's own takes the new size of its canvas with the next frame:
    // until then the browser itself places the content wrong). Short presses and held ones.
    await page.evaluate(() => { document.querySelector('#prices').open = false; });
    await page.waitForFunction(() => document.querySelector('#lines').dataset.renderer === 'webgpu', null, { timeout: 30000 });
    await page.waitForTimeout(500);
    let past = 0;
    // The last six: a row with a button of its own, where the press comes down, and presses held until all is still.
    for (let i = 0; i < 18; i++) {
      phase = `row ${i}`;
      const own = i >= 12, held = own && i % 2 === 1;
      const at = await page.evaluate(async ([atOnce, withButton]) => {
        const stage = document.querySelector('#lines'), add = document.querySelector('#add'), rows = document.querySelector('#rows');
        window.__clicks.length = 0;
        if (rows.children.length > 1) {
          rows.replaceChildren();
          await stage.atRest();
        }
        document.querySelector('#card').scrollIntoView({ block: 'center' });
        const line = document.createElement('p');
        if (withButton) line.innerHTML = '<button type="button" id="own" style="width: 100%; height: 80px">Remove</button>';
        else line.textContent = 'A line';
        const before = stage.rectOf(add);
        rows.append(line);
        stage.reveal(line);
        // Its way down has begun.
        for (let k = 0; k < 60 && !atOnce; k++) {
          await new Promise(requestAnimationFrame);
          const moved = stage.rectOf(add)[1] - before[1];
          if (moved > 2 && moved < 60) break;
        }
        const [x, y, w, h] = stage.rectOf(add);
        const o = stage.pointOf({ clientX: 0, clientY: 0 });
        // Near its lower edge, which gets past the card's first (it goes on down until the press).
        const b = add.getBoundingClientRect();
        return { x: x + w / 2 - o[0], y: y + h - 10 - o[1], past: !document.elementsFromPoint(b.x + b.width / 2, b.bottom - 12).includes(add) };
      }, [path === 'polyfill' && i % 3 === 0, own]);
      past += at.past;
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      if (i % 2) await page.waitForTimeout(held ? 600 : 120);
      await page.mouse.up();
      await page.waitForTimeout(400);
      const clicks = await page.evaluate(() => window.__clicks);
      // Chrome's own: the button has left from under the pointer that holds, and there is no click.
      if (held && path === 'native') assert.ok(!clicks.length || clicks.join() === 'add', `${path}: a held press ${i} reaches no other button (${clicks})`);
      else assert.deepEqual(clicks, ['add'], `${path}: the press ${i} on a button that a new row leads down lands`);
    }
    if (path === 'polyfill') assert.ok(past >= 4, `the button was past the edge of its card (${past} of 18)`);

    console.log(`  ok   ${path}: 8 immediate list-option presses, 8 immediate details presses, 18 on a button led down by a new row`);
  } catch (error) {
    const state = await page.evaluate(() => ({
      stages: [...document.querySelectorAll('body > loom-stage')].map(s => [s.id, s.dataset.renderer, s.dataset.mode]),
      fallbacks: window.__fallbacks,
    })).catch(() => null);
    failures.push(`${path} (${phase}): ${error.message} ${JSON.stringify(state)}`);
    console.log(`  FAIL ${path}\n       ${error.message.split('\n').join('\n       ')}`);
  } finally {
    await page.close();
    await browser.close();
  }
}

await server.close();
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
