// The panel follows its content: when a change with motion makes a stage taller or shorter, the
// stage and the page under it get there with the motion, and what is pressed on the way is right.
// On the guide's own examples, in every browser there is: node test/height.browser.mjs [chrome
// polyfill firefox safari].
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const { server, url } = await startServer();
let passed = 0;
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}

async function run(path) {
  const browser = await openBrowser(path, { width: 900, height: 800 });
  const errors = [];
  const open = async (file) => {
    await browser.goto(`${url}guide/${file}`);
    await browser.eval(() => {
      window.__errors = [];
      addEventListener('error', (event) => window.__errors.push(event.message));
      addEventListener('unhandledrejection', (event) => window.__errors.push(String(event.reason)));
      document.addEventListener('loom-fallback', (event) => window.__errors.push(`fallback: ${event.detail?.error}`), true);
    });
  };
  const done = async () => errors.push(...await browser.eval(() => window.__errors));
  /** A real press on the middle of an element. In some runs Safari sends none to the page, whatever is pressed: it is said. */
  const press = async (selector) => {
    const [x, y] = await browser.eval((selector) => {
      window.__presses = 0;
      const seen = () => { window.__presses += 1; };
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) addEventListener(type, seen, { capture: true, once: true });
      const r = document.querySelector(selector).getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }, selector);
    await browser.click(x, y);
    assert.ok(await browser.eval(() => window.__presses), `the browser sent no press to the page (${selector})`);
  };
  const show = async (id) => {
    await browser.eval((id) => document.getElementById(id).scrollIntoView({ block: 'start' }), id);
    const ready = await browser.eval(async (id) => {
      const stages = [...document.querySelectorAll(`#${id} loom-stage:not([page])`)];
      for (let i = 0; i < 200 && !stages.every((stage) => stage.dataset.renderer === 'webgpu'); i++) await new Promise((resolve) => setTimeout(resolve, 100));
      return stages.map((stage) => stage.dataset.renderer);
    }, id);
    assert.ok(ready.every((renderer) => renderer === 'webgpu'), `${id} runs on the GPU: ${ready}`);
    await sleep(1000);
  };
  /** Clicks (each after its delay) and reads, at each frame, the height of the stage and where what follows it is. */
  const film = (id, clicks, ms = 1700) => browser.eval(async ([id, clicks, ms]) => {
    const box = document.getElementById(id);
    const stage = box.querySelector('loom-stage');
    const next = box.querySelector('.code');
    const heights = [stage.offsetHeight];
    const gaps = [];
    for (const [selector, at] of clicks) setTimeout(() => box.querySelector(selector).click(), at);
    const start = performance.now();
    while (performance.now() - start < ms) {
      await new Promise(requestAnimationFrame);
      // After every frame callback of this frame.
      await new Promise((resolve) => { const c = new MessageChannel(); c.port1.onmessage = resolve; c.port2.postMessage(0); });
      heights.push(stage.offsetHeight);
      gaps.push(Math.round(next.getBoundingClientRect().top - stage.getBoundingClientRect().bottom));
    }
    return { heights, gaps, inline: [stage.style.height, stage.style.overflow], natural: stage.querySelector('.loom-source').offsetHeight };
  }, [id, clicks, ms]);
  const glides = ({ heights, gaps, inline }, label) => {
    const from = heights[0];
    const to = heights.at(-1);
    const change = Math.abs(to - from);
    assert.ok(change > 4, `${label}: the height changes (${from} to ${to})`);
    const values = new Set(heights).size;
    assert.ok(values >= Math.min(6, change / 2), `${label}: it goes through ${values} heights from ${from} to ${to}`);
    const way = Math.sign(to - from);
    assert.ok(heights.every((h, i) => !i || (h - heights[i - 1]) * way >= -1), `${label}: it never goes back: ${[...new Set(heights)]}`);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `${label}: what follows moves with it`);
    assert.deepEqual(inline, ['', ''], `${label}: nothing is left on the stage`);
  };

  await open('feedback.html');
  await show('details-example');
  // On a phone both bodies take two lines: one is made longer, for a height that changes at any width.
  await browser.eval(() => { document.querySelector('#details-example details:nth-of-type(2) p').append(' Bring a lamp, a rope and somebody who has done it before: the ladder is wet, the door is stuck, and the horn starts by itself.'); });
  await sleep(600);
  await check(`${path}: an exclusive accordion: one body shuts as the other opens, and the panel goes with them, both ways`, async () => {
    const down = await film('details-example', [['details:nth-of-type(2) summary', 0]]);
    glides(down, 'down');
    assert.equal(down.natural, down.heights.at(-1));
    const back = await film('details-example', [['details:nth-of-type(1) summary', 0]]);
    glides(back, 'back');
    assert.equal(back.heights.at(-1), down.heights[0]);
  });
  await check(`${path}: a body that opens and shuts alone takes the panel with it`, async () => {
    glides(await film('details-example', [['details:nth-of-type(1) summary', 0]]), 'shuts');
    glides(await film('details-example', [['details:nth-of-type(1) summary', 0]]), 'opens');
  });
  await check(`${path}: summaries pressed one on top of the other end in the right state, at the right height`, async () => {
    const result = await film('details-example', [['details:nth-of-type(2) summary', 0], ['details:nth-of-type(1) summary', 150], ['details:nth-of-type(2) summary', 300], ['details:nth-of-type(2) summary', 420]], 2400);
    assert.deepEqual(result.inline, ['', '']);
    assert.equal(result.natural, result.heights.at(-1));
    assert.deepEqual(await browser.eval(() => [...document.querySelectorAll('#details-example details')].map((d) => d.open)), [false, false]);
    const jump = Math.max(...result.heights.slice(1).map((h, i) => Math.abs(h - result.heights[i])));
    assert.ok(jump < 40, `no jump (${jump} px in a frame)`);
  });
  await show('notify-example');
  await check(`${path}: a toast stands in the corner, clear of the buttons`, async () => {
    await press('#notify-example [data-action=join]');
    await sleep(700);
    const { position, over } = await browser.eval(() => {
      const list = document.querySelector('#notify-example [toasts]');
      const t = list.firstElementChild.getBoundingClientRect();
      return { position: getComputedStyle(list).position, over: [...document.querySelectorAll('#notify-example [data-action]')].filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > t.top && r.right > t.left && r.left < t.right && r.top < t.bottom; }).length };
    });
    assert.equal(position, 'absolute');
    assert.equal(over, 0);
  });
  await show('removable-example');
  await check(`${path}: a new chip that starts a row of its own takes the panel with it, remove button and all`, async () => {
    await browser.eval(() => setTimeout(() => {
      const chip = document.createElement('li');
      chip.setAttribute('removable', '');
      chip.textContent = 'A chip that is too long to stand beside the others, whatever the width of the panel';
      document.querySelector('#removable-example ul').append(chip);
    }, 300));
    const seen = await film('removable-example', [], 2200);
    await browser.eval(() => document.querySelector('#removable-example li:last-child').remove());
    await sleep(800);
    glides(seen, 'a new row');
    // It slows down as it arrives: no late step is a jump. (The first ones are as long as the row is tall.)
    const change = seen.heights.at(-1) - seen.heights[0];
    const late = seen.heights.map((h, i) => (i && seen.heights[i - 1] > seen.heights[0] + change / 2 ? h - seen.heights[i - 1] : 0));
    assert.ok(Math.max(...late) <= change / 4, `it arrives slowly: ${[...new Set(seen.heights)]}`);
  });
  await check(`${path}: without its last chip a list has no margins, and nothing moves`, async () => {
    const at = () => browser.eval(() => document.querySelector('#removable-example input').getBoundingClientRect().top - document.querySelector('#removable-example .loom-source').getBoundingClientRect().top);
    let before;
    for (let i = 0; i < 3; i++) {
      // With one left: on a phone the three take two rows, and the field goes up with the first.
      if (i === 2) before = await at();
      await press('#removable-example .loom-remove');
      await sleep(1300);
    }
    assert.equal(await browser.eval(() => document.querySelectorAll('#removable-example li').length), 0);
    assert.ok(Math.abs(await at() - before) < 1);
    assert.equal(await browser.eval(() => getComputedStyle(document.querySelector('#removable-example ul')).margin), '0px');
  });
  await done();

  await open('transitions.html');
  await show('cut-example');
  await check(`${path}: a cut to a shorter or a taller view takes the panel there`, async () => {
    glides(await film('cut-example', [['form button', 0]], 2000), 'shorter');
    glides(await film('cut-example', [['loom-stage section button', 0]], 2000), 'taller');
  });
  await show('page-example');
  await check(`${path}: a page stage's new height comes with the turn, and stays when the page gets its HTML back`, async () => {
    glides(await film('page-example', [['[data-view="2"]', 0]], 2400), 'to Stock');
    glides(await film('page-example', [['[data-view="0"]', 0]], 2400), 'to Lab');
    assert.equal(await browser.eval(() => document.querySelector('#page-example loom-stage[page] > canvas')), null);
  });
  await done();
  await check(`${path}: no page error`, async () => assert.deepEqual(errors, []));
  await browser.close();
}

try {
  // Two at a time: each reads frames, and four at once take them from each other.
  for (let i = 0; i < names.length; i += 2) await Promise.all(names.slice(i, i + 2).map((name) => run(name).catch((error) => check(`${name}: runs`, () => { throw error; }))));
} finally {
  await server.close();
}
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
