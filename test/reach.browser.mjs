// Real presses reach what a dialog shows also after its content has changed, in every browser there
// is. (In Firefox the polyfill's layer stayed 0 px wide, and every press fell on the canvas.)
//   node test/reach.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const { server, url } = await startServer();
let passed = 0;
const failures = [];

/** In the page: the stage grows, and leaves the screen as soon as its content is stretched. */
async function growAndLeave() {
  const add = document.querySelector('#add');
  const height = () => add.getBoundingClientRect().height;
  const before = height();
  const canvas = document.querySelector('#list canvas');
  // A frame drawn at the new height, with the picture there is: over the polyfill the one from before.
  const drawn = new Promise((resolve) => {
    const seen = () => Math.min(canvas.offsetHeight, canvas.height) > 250 && resolve(true);
    canvas.addEventListener('effectframe', seen);
    setTimeout(resolve, 700, false);
  });
  document.querySelector('#rows').style.height = '250px';
  const left = await drawn;
  scrollTo(0, 2500);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const inside = add.getBoundingClientRect().bottom <= document.querySelector('#list').getBoundingClientRect().bottom;
  const result = { left, same: Math.abs(height() - before) < 1, inside };
  add.scrollIntoView({ block: 'center' });
  return result;
}

async function run(name) {
  const browser = await openBrowser(name, { width: 1000, height: 800 });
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
  const click = async (selector, wait = 700) => {
    await browser.click(...await browser.eval((selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }, selector));
    await sleep(wait);
  };
  const open = async (id) => {
    await browser.goto(`${url}test/fixtures/dialog.html`);
    const renderer = await browser.eval(async (id) => {
      await customElements.whenDefined('loom-stage');
      const dialog = document.getElementById(id);
      dialog.showModal();
      return dialog.querySelector('loom-stage').ready;
    }, id);
    assert.equal(renderer, 'webgpu');
    await sleep(1200);
  };
  const text = (selector) => browser.eval((selector) => document.querySelector(selector).textContent, selector);
  const isOpen = (id) => browser.eval((id) => document.getElementById(id).open, id);
  try {
    await check('a button that changes its own text, then the one that closes', async () => {
      await open('change');
      await click('#copy');
      assert.equal(await text('#copy'), 'Link copied');
      await click('#shut', 1200);
      assert.equal(await isOpen('change'), false, 'closed');
    });
    await check('a line that comes and goes: the button that shows it works each time', async () => {
      await open('change');
      for (const hidden of [false, true, false, true]) {
        await click('#more');
        assert.equal(await browser.eval(() => document.querySelector('#extra').hidden), hidden);
      }
      await click('#shut', 1200);
      assert.equal(await isOpen('change'), false, 'closed');
    });
    await check('a suggestion after typing in a field that has the focus without a click', async () => {
      await open('change');
      await browser.eval(() => document.querySelector('[name=other]').focus());
      await browser.press('s');
      await sleep(800);
      await click('#change .loom-listbox:not([hidden]) [role=option]:nth-child(2)');
      assert.equal(await browser.eval(() => document.querySelector('[name=other]').value), 'Squid');
    });
    await check('a drawer with a width of its own keeps it, and closes', async () => {
      await open('drawer');
      const width = () => browser.eval(() => ['dialog', 'loom-stage', 'canvas', '.loom-source'].map((s) => document.querySelector(s === 'dialog' ? '#drawer' : `#drawer ${s}`).clientWidth));
      const before = await width();
      assert.equal(before[1], before[2], `the canvas is as wide as the stage: ${before}`);
      await click('#copy2');
      assert.deepEqual(await width(), before);
      await click('#shut2', 1200);
      assert.equal(await isOpen('drawer'), false, 'closed');
    });
    await check('a button in a stage that grew and left the screen at once is where it is laid out', async () => {
      // Safari's new picture is there before a late frame: its frames are as they come.
      const grow = `${url}test/fixtures/grow.html?late=${name === 'safari' ? 0 : 60}`;
      await browser.goto(grow);
      await browser.eval(async () => {
        await customElements.whenDefined('loom-stage');
        await document.querySelector('#list').ready;
      });
      await sleep(1500);
      const seen = await browser.eval(growAndLeave);
      assert.equal(seen.left, true, 'it left after a frame of the taller canvas');
      assert.deepEqual([seen.same, seen.inside], [true, true]);
      await sleep(600);
      await click('#add');
      assert.equal(await browser.eval(() => document.querySelector('#add').dataset.n), '1');
    });
    // In view; and just under it, where the stage above may bring it in as it gets shorter too.
    await check('a stage that grows keeps what is in it at its size and in its place', async () => {
      await browser.goto(`${url}test/fixtures/grow.html`);
      await browser.eval(async () => {
        await customElements.whenDefined('loom-stage');
        await document.querySelector('#list').ready;
      });
      await sleep(1500);
      const wrong = await browser.eval(async () => {
        const add = document.querySelector('#add');
        const canvas = document.querySelector('#list canvas');
        const seen = [];
        const start = performance.now();
        document.querySelector('#rows').style.height = '1800px';
        const height = add.offsetHeight;
        const top = add.offsetTop;
        while (performance.now() - start < 900) {
          const box = add.getBoundingClientRect();
          const at = box.top - canvas.getBoundingClientRect().top;
          if (Math.abs(box.height - height) > 2 || Math.abs(at - top) > 2) seen.push([Math.round(performance.now() - start), Math.round(box.height), Math.round(at - top)]);
          await new Promise((resolve) => setTimeout(resolve, 1));
        }
        return seen;
      });
      // Chrome's own lays the content out in the new canvas with its next frame (late, in this page).
      const late = name === 'chrome' ? wrong.filter(([ms]) => ms > 150) : wrong;
      assert.deepEqual(late, [], 'read at [ms, height, px out of place]');
    });

    // A new row leads what is under its stage down, the most in its first tenth of a second.
    await check('a press held while a new row leads its button down lands on it', async () => {
      await browser.goto(`${url}test/fixtures/opening.html`);
      const ready = await browser.eval(async () => {
        await customElements.whenDefined('loom-stage');
        const stages = [...document.querySelectorAll('#lines, #under')];
        stages[0].scrollIntoView({ block: 'center' });
        return (await Promise.all(stages.map((stage) => stage.ready))).join();
      });
      assert.equal(ready, 'webgpu,webgpu');
      await sleep(500);
      const seen = [];
      for (const id of ['next', 'plain', 'next', 'plain']) {
        const at = await browser.eval(async (id) => {
          const stage = document.querySelector('#lines'), rows = document.querySelector('#rows'), button = document.getElementById(id);
          rows.replaceChildren();
          await new Promise((resolve) => setTimeout(resolve, 120));
          await stage.atRest();
          window.__clicks.length = 0;
          const line = document.createElement('p');
          line.textContent = 'A line';
          const top = () => button.getBoundingClientRect().top;
          const from = top();
          // It waits for the pointer to come down.
          addEventListener('pointerdown', () => {
            rows.append(line);
            stage.reveal(line);
          }, { once: true, capture: true });
          window.__led = () => top() - from;
          const r = button.getBoundingClientRect();
          return [r.left + r.width / 2, r.top + r.height / 2];
        }, id);
        await browser.click(...at, 400);
        await sleep(500);
        seen.push(await browser.eval(() => [window.__clicks.join(), window.__led() > 60]));
      }
      assert.deepEqual(seen, ['next', 'plain', 'next', 'plain'].map((id) => [id, true]));
    });
    for (const [where, top] of [['', 120], [', just out of view too', 860]]) await check(`a stage that gets shorter keeps what stands at its bottom until its new picture${where}`, async () => {
      await browser.goto(`${url}test/fixtures/grow.html`);
      await browser.eval(async (top) => {
        document.body.firstElementChild.style.height = `${top}px`;
        document.querySelector('#rows').style.height = '180px';
        await customElements.whenDefined('loom-stage');
        await document.querySelector('#list').ready;
      }, top);
      await sleep(1500);
      const seen = await browser.eval(async () => {
        const stage = document.querySelector('#list');
        const add = document.querySelector('#add');
        const tall = stage.offsetHeight;
        const heights = [];
        const squashed = [];
        const start = performance.now();
        document.querySelector('#rows').style.height = '60px';
        while (performance.now() - start < 1200) {
          await new Promise((resolve) => setTimeout(resolve, 1));
          const now = Math.round(performance.now() - start);
          const button = add.getBoundingClientRect().height;
          if (stage.offsetHeight !== heights.at(-1)?.[1]) heights.push([now, stage.offsetHeight]);
          if (Math.abs(button - add.offsetHeight) > 2) squashed.push([now, Math.round(button)]);
        }
        add.scrollIntoView({ block: 'center' });
        return { tall, heights, squashed };
      });
      const short = seen.tall - 120;
      // Chrome's own draws the content as it is. Over the polyfill it is one step, once the picture is there.
      if (name === 'chrome') assert.equal(seen.heights.at(-1)[1], short);
      else {
        assert.deepEqual(seen.heights.map(([, height]) => height), [seen.tall, short], `its heights: ${JSON.stringify(seen.heights)}`);
        assert.ok(seen.heights[1][0] > 12, `cut before its picture: ${JSON.stringify(seen.heights)}`);
        assert.deepEqual(seen.squashed, [], 'what takes the presses keeps its size');
      }
      await sleep(600);
      await click('#add');
      assert.equal(await browser.eval(() => document.querySelector('#add').dataset.n), '1');
    });
  } finally {
    await browser.close();
  }
}

for (const name of names) await run(name).catch((error) => (failures.push(name), console.log(`FAIL ${name} ${error.stack}`)));
await server.close();
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
