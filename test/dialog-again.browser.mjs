// One dialog, opened each time with something else in it: its content is laid out at its own width
// from the first moment (Safari on the iPad kept the heights of a layout in no width), and what
// was in it the last time is never seen, however late the new picture comes.
//   node test/dialog-again.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const { server, url } = await startServer();
let passed = 0;
const failures = [];

/** In the page: opens and closes the dialog, and tells how its content was laid out. */
async function layouts(labels) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const dialog = document.querySelector('#again');
  const stage = dialog.querySelector('loom-stage');
  const seen = [];
  for (let i = 0; i < 3; i++) {
    document.querySelector('#content').innerHTML = `<h2>Grain</h2><div class="grid">${labels.map((label) => `<button type="button">${label}</button>`).join('')}</div>`;
    dialog.showModal();
    const source = stage.querySelector('.loom-source');
    const button = source.querySelector('button');
    const atOnce = [source.offsetWidth, button.offsetHeight];
    await wait(700);
    const open = [source.offsetWidth, source.offsetHeight, button.offsetHeight];
    // Laid out anew, whatever the browser had kept.
    source.style.display = 'none';
    source.getBoundingClientRect();
    source.style.display = '';
    seen.push({ atOnce, open, anew: [source.offsetWidth, source.offsetHeight, button.offsetHeight] });
    dialog.close();
    await wait(250);
  }
  return seen;
}

/** In the page: red, 200 px tall, then green, `height` px tall, `slow` ms late. What is seen of the second one? */
async function second({ height, slow, press }) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const dialog = document.querySelector('#again');
  const stage = dialog.querySelector('loom-stage');
  const put = (colour, height) => {
    document.querySelector('#content').innerHTML = `<div class="colour" style="height:${height}px;background:${colour}"></div><button type="button" onclick="window.pressed++">${colour}</button>`;
  };
  window.pressed = 0;
  put('#c00000', 200);
  dialog.showModal();
  await wait(900);
  dialog.close();
  await wait(300);
  const canvas = stage.querySelector('canvas');
  const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const colours = new Set();
  let first = null;
  const start = performance.now();
  const look = () => {
    if (!canvas.width || stage.style.opacity === '0') return;
    c.clearRect(0, 0, 1, 1);
    c.drawImage(canvas, canvas.width / 2, canvas.height * 0.4, 1, 1, 0, 0, 1, 1);
    const [r, g, , a] = c.getImageData(0, 0, 1, 1).data;
    if (a > 200 && r > 90 && g < 70) colours.add('the last one');
    if (a > 200 && g > 70 && r < 90) {
      colours.add('the new one');
      first ??= performance.now() - start;
    }
  };
  window.slow = slow;
  put('#00a000', height);
  canvas.addEventListener('effectframe', look);
  dialog.showModal();
  if (press) {
    await wait(press);
    const button = document.querySelector('#content button');
    // As a press of a pointer tells it: a script's click has no detail.
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  }
  const unseen = stage.style.opacity === '0';
  for (const end = performance.now() + 4000; first == null && performance.now() < end;) await wait(50);
  await wait(300);
  canvas.removeEventListener('effectframe', look);
  window.slow = 0;
  const pressed = window.pressed;
  document.querySelector('#content button').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  const later = window.pressed;
  dialog.close();
  await wait(250);
  return { colours: [...colours], first: first && Math.round(first), unseen, pressed, later };
}

/** In the page: closed with Escape's own way while it still waits for its picture. */
async function shutUnseen() {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const dialog = document.querySelector('#again');
  window.slow = 1500;
  document.querySelector('#content').innerHTML = '<p>Never mind.</p>';
  dialog.showModal();
  await wait(700);
  dialog.requestClose();
  await wait(400);
  const shut = !dialog.open;
  window.slow = 0;
  await wait(1200);
  document.querySelector('#content').innerHTML = '<p>Here again.</p>';
  dialog.showModal();
  await wait(700);
  const seen = dialog.querySelector('loom-stage').style.opacity !== '0';
  dialog.close();
  await wait(250);
  return { shut, seen };
}

async function run(name) {
  console.log(`\n${name}`);
  const browser = await openBrowser(name, { width: 900, height: 700 });
  const check = async (what, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS ${name}: ${what}`);
    } catch (error) {
      failures.push(`${name}: ${what}`);
      console.log(`FAIL ${name}: ${what}\n${error.message}`);
    }
  };
  try {
    await browser.goto(`${url}test/fixtures/dialog-again.html`);
    assert.equal(await browser.eval(async () => {
      await customElements.whenDefined('loom-stage');
      return document.querySelector('loom-stage').ready;
    }), 'webgpu');
    // Chrome's own HTML-in-Canvas has no image to wait for.
    const late = !(await browser.eval(() => document.querySelector('loom-stage').dataset.mode)).startsWith('native');
    console.log(late ? '(the polyfill)' : '(HTML-in-Canvas of the browser)');

    for (const [what, labels] of [['short', ['Fine', 'Original', 'Coarse']], ['long', ['A very fine grain of flour, sifted twice', 'The grain it had before', 'Coarse, with whole seeds']]]) {
      await check(`${what} labels in a grid have their height from the first moment`, async () => {
        for (const [i, r] of (await browser.eval(layouts, labels)).entries()) {
          const says = `opening ${i + 1}: ${JSON.stringify(r)}`;
          assert.ok(r.atOnce[0] > 300, `its width at once: ${says}`);
          if (i) assert.deepEqual(r.atOnce, [r.open[0], r.open[2]], `as it stays: ${says}`);
          assert.deepEqual(r.open, r.anew, `as laid out anew: ${says}`);
        }
      });
    }
    for (const [what, height] of [['as tall', 200], ['taller', 380]]) {
      await check(`what was in it is not seen, the new content ${what}`, async () => {
        const r = await browser.eval(second, { height, slow: 0 });
        assert.deepEqual(r.colours, ['the new one'], JSON.stringify(r));
      });
      await check(`nor when the picture is late, the new content ${what}, and a press before it shows does nothing`, async () => {
        const r = await browser.eval(second, { height, slow: 800, press: late ? 650 : 0 });
        assert.deepEqual(r.colours, ['the new one'], JSON.stringify(r));
        if (late) assert.deepEqual([r.unseen, r.pressed], [true, 0], JSON.stringify(r));
        assert.equal(r.later, 1, `seen, it takes one: ${JSON.stringify(r)}`);
      });
    }
    await check('a press reaches its button at every opening', async () => {
      for (let i = 0; i < 3; i++) {
        const at = await browser.eval(async (i) => {
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          window.pressed = 0;
          document.querySelector('#content').innerHTML = `<div style="height:${100 + 40 * i}px"></div><button type="button" style="width:100%" onclick="window.pressed++">Press ${i}</button>`;
          document.querySelector('#again').showModal();
          await wait(1000);
          const box = document.querySelector('#content button').getBoundingClientRect();
          return { x: box.left + box.width * 0.8, y: box.top + box.height / 2 };
        }, i);
        await browser.move(at.x, at.y);
        await browser.click(at.x, at.y);
        assert.equal(await browser.eval(async () => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          document.querySelector('#again').close();
          await new Promise((resolve) => setTimeout(resolve, 250));
          return window.pressed;
        }), 1, `opening ${i + 1}`);
      }
    });
    await check('it closes while its picture is awaited, and opens again', async () => {
      assert.deepEqual(await browser.eval(shutUnseen), { shut: true, seen: true });
    });
  } finally { await browser.close(); }
}

try {
  for (const name of names) await run(name);
} finally { await server.close(); }
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
