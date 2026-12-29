// A stage has the box its content would have without it: in a block, in a grid column, in a flex row,
// as an inline block; when the window gets narrower and wider, also while the stage starts; after
// a time in a hidden view; when a label in it changes. Beside each stage stands the same markup in
// one that never starts, to compare with. And a button that has grown takes a press at its new end.
//   node test/width.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const { server, url } = await startServer();
let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}

/** Runs in the page: a frame of its own to make narrower and wider, with every layout and content twice. */
function build() {
  const text = '<p>Some words long enough to fill a line of the page whatever its width is, and then go on to another.</p>';
  const neighbour = '<p>A neighbour with a text of its own that takes whatever room is left in the row and wraps.</p>';
  const LAYOUTS = {
    'a block': {},
    'a grid column': { box: 'display:grid;grid-template-columns:1fr 1fr' },
    'a card in a grid column': { box: 'display:grid;grid-template-columns:1fr 1fr', card: true },
    'a flex row': { box: 'display:flex' },
    'a flex row with a neighbour': { box: 'display:flex;gap:10px', after: neighbour },
    'a flex column, at the start': { box: 'display:flex;flex-direction:column;align-items:start' },
    'an inline block': { own: 'display:inline-block' },
    'a grid cell that it fills': { box: 'display:grid;grid-template-columns:1fr 1fr;gap:10px', after: neighbour, attributes: 'fill' },
    'a flex row that it fills': { box: 'display:flex;gap:10px', after: neighbour, attributes: 'fill bare' },
    'a view hidden at first': { box: 'display:flex', hidden: true },
  };
  const CONTENTS = { text, button: '<button type="button">Save</button>', field: '<label>Name <input></label>' };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  document.body.innerHTML = '<iframe style="width:900px;height:760px;border:0" src="reference.html"></iframe>';
  const frame = document.querySelector('iframe');
  const cases = [];
  const width = (window.__width = {
    wait,
    async start() {
      await new Promise((resolve) => (frame.onload = resolve));
      const doc = frame.contentDocument;
      doc.body.innerHTML = '<div id="view"></div>';
      for (const [layout, { box = '', own = '', after = '', attributes = '', card, hidden }] of Object.entries(LAYOUTS)) {
        for (const [content, html] of Object.entries(CONTENTS)) {
          const pair = [true, false].map((starts) => {
            const el = doc.createElement('div');
            el.style.cssText = hidden ? 'display:none' : box;
            const stage = `<loom-stage ${attributes} style="${own}">${html}</loom-stage>`;
            el.innerHTML = (card ? `<div>${stage}</div>` : stage) + after;
            doc.querySelector('#view').append(el);
            if (!starts) el.querySelector('loom-stage').disconnectedCallback();
            return { el, stage: el.querySelector('loom-stage') };
          });
          cases.push({ name: `${content} in ${layout}`, pair, box, hidden });
        }
      }
    },
    async ready() {
      await Promise.all(cases.map(({ pair }) => pair[0].stage.ready));
      return cases.map(({ pair }) => pair.map(({ stage }) => stage.dataset.renderer).join());
    },
    /** Texts of one line, of many lengths, each as wide as its stage: those that go on to a second line. */
    async lines() {
      const words = 'Two words of text here to see how it goes with lines of any length at all'.split(' ');
      const view = frame.contentDocument.createElement('div');
      frame.contentDocument.body.prepend(view);
      const stages = words.slice(2).map((_, i) => {
        const row = frame.contentDocument.createElement('div');
        row.style.display = 'flex';
        row.innerHTML = `<loom-stage bare><p style="margin:0">${words.slice(0, i + 2).join(' ')}</p></loom-stage>`;
        view.append(row);
        return [row.firstChild, row.offsetHeight];
      });
      await Promise.all(stages.map(([stage]) => stage.ready));
      await wait(300);
      const wrapped = stages.filter(([stage, height]) => stage.dataset.renderer !== 'webgpu' || stage.offsetHeight > height + 1).map(([stage]) => stage.textContent);
      view.remove();
      return wrapped;
    },
    async size(px) {
      frame.style.width = `${px}px`;
      await wait(500);
    },
    async show(on) {
      frame.contentDocument.querySelector('#view').style.display = on ? '' : 'none';
      await wait(400);
    },
    async unhide() {
      for (const { pair, box, hidden } of cases) if (hidden) for (const { el } of pair) el.style.cssText = box;
      await wait(400);
    },
    async label(words) {
      for (const { pair } of cases) for (const { stage } of pair) for (const button of stage.querySelectorAll('button')) button.textContent = words;
      await wait(900);
    },
    /** Another text beside the stages that fill a cell of the grid, in the same window. */
    async neighbour(words) {
      for (const { name, pair } of cases) if (/cell that it fills/.test(name)) for (const { el } of pair) el.lastElementChild.textContent = words;
      await wait(400);
    },
    /**
     * The stages whose box is not the one of the plain markup, or whose canvas is not as wide as they are:
     * it may go on to the end of the pixel its stage ends in, and no further.
     */
    wrong: () => cases.flatMap(({ name, pair }) => {
      const [own, plain] = pair.map(({ stage }) => stage.getBoundingClientRect());
      const canvas = pair[0].stage.querySelector('canvas');
      const size = (r) => `${Math.round(r.width)}x${Math.round(r.height)}`;
      // (Beside a neighbour the row is as tall as the neighbour's text: the fraction of a pixel a stage
      // is wider by sends a word of it to a new line at a few widths, which depend on the fonts.)
      const taller = /with a neighbour/.test(name) && own.width >= plain.width ? 20 : 1;
      if (Math.abs(own.width - plain.width) > 1 || Math.abs(own.height - plain.height) > taller) return [`${name}: ${size(own)}, not ${size(plain)}`];
      const over = canvas ? canvas.getBoundingClientRect().width - own.width : 0;
      return over < -0.51 || over >= 1 ? [`${name}: a canvas ${over.toFixed(2)} px wider than its stage`] : [];
    }),
    /** Where the right end of a stage's button is on the page. */
    async end(i) {
      const button = cases.filter(({ pair }) => pair[0].stage.querySelector('button'))[i]?.pair[0].stage.querySelector('button');
      if (!button) return null;
      button.addEventListener('click', () => (window.__clicked = i), { once: true });
      button.scrollIntoView({ block: 'center' });
      await wait(250);
      const [r, at] = [button.getBoundingClientRect(), frame.getBoundingClientRect()];
      return [at.left + r.right - 12, at.top + r.top + r.height / 2];
    },
  });
  return width.start();
}

async function run(path) {
  const browser = await openBrowser(path, { width: 1000, height: 800 });
  const step = (name, arg) => browser.eval(([name, arg]) => window.__width[name](arg), [name, arg]);
  const same = (when) => check(`${path}: ${when}`, async () => assert.deepEqual(await step('wrong'), []));
  try {
    for (const early of [true, false]) {
      await browser.goto(`${url}guide/reference.html${early ? '?early' : ''}`);
      await browser.eval(build);
      if (early) {
        await step('size', 400);
        await step('ready');
        await step('wait', 400);
        await same('the window gets narrower while the stages start');
        continue;
      }
      const renderers = await step('ready');
      await check(`${path}: the stages run on the GPU, the ones to compare with do not`, async () => assert.deepEqual([...new Set(renderers)], ['webgpu,dom']));
      await step('wait', 400);
      await same('at the start');
      await check(`${path}: a line of text stays on one line when its stage starts, whatever its length`, async () => assert.deepEqual(await step('lines'), []));
      await step('unhide');
      await same('a view hidden at the start is shown');
      await step('size', 400);
      await same('the window gets narrower');
      await step('size', 900);
      await same('and wider');
      await step('show', false);
      await step('size', 500);
      await step('show', true);
      await same('the window gets narrower while the view is hidden');
      await step('size', 900);
      await step('neighbour', 'A neighbour with a text of its own. '.repeat(12));
      await same('the neighbour of a stage that fills its cell gets taller');
      await step('neighbour', 'A neighbour.');
      await same('and shorter');
      await step('label', 'Saving your changes');
      await same('a longer label');
      await check(`${path}: a button that has grown takes a press at its new end`, async () => {
        for (let i = 0, at; (at = await step('end', i)); i++) {
          await browser.click(...at);
          assert.equal(await browser.eval(() => new Promise((resolve) => setTimeout(() => resolve(window.__clicked), 80))), i, `button ${i}`);
        }
      });
      await step('label', 'OK');
      await same('a shorter label');
    }
  } finally {
    await browser.close();
  }
}

try {
  await Promise.all(names.map((name) => run(name).catch((error) => check(`${name}: runs`, () => { throw error; }))));
} finally {
  await server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
