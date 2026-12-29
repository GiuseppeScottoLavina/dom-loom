// What a stage shows of its controls, read from the pixels of the screen, in every browser there
// is: a picture that lags behind the page, or loses a rule, throws no error and moves nothing.
//   node test/looks.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const { server, url } = await startServer();
let passed = 0;
const failures = [];

async function run(name) {
  const browser = await openBrowser(name, { width: 1000, height: 900 });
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
  const show = async (file, id) => {
    await browser.goto(`${url}guide/${file}`);
    await browser.eval(async (id) => {
      document.getElementById(id).scrollIntoView({ block: 'start' });
      const stage = document.querySelector(`#${id} loom-stage`);
      for (let i = 0; i < 200 && stage.dataset.renderer !== 'webgpu'; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    }, id);
    await sleep(1500);
  };
  const click = async (selector) => {
    await browser.click(...await browser.eval((selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }, selector));
    await sleep(1200);
  };
  /** The luminance (0 to 255) of an element's pixels on the screen, in rows, one per CSS px. */
  const pixels = async (selector) => browser.eval(async ([selector, png]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const scale = image.width / innerWidth;
    const r = document.querySelector(selector).getBoundingClientRect();
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(r.width), height: Math.round(r.height) });
    const context = canvas.getContext('2d');
    context.drawImage(image, r.left * scale, r.top * scale, canvas.width * scale, canvas.height * scale, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return Array.from({ length: canvas.height }, (_, y) => Array.from({ length: canvas.width }, (_, x) => {
      const i = 4 * (y * canvas.width + x);
      return Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }));
  }, [selector, (await browser.screenshot()).toString('base64')]);
  const middle = (rows) => rows[Math.floor(rows.length / 2)][Math.floor(rows[0].length / 2)];

  try {
    await show('controls.html', 'choices-example');
    const choice = (n) => `#choices-example fieldset label:nth-of-type(${n})`;
    for (const [on, ...off] of [[2, 1, 3], [3, 1, 2], [1, 2, 3]]) {
      await click(choice(on));
      await check(`choice ${on} is the only one marked`, async () => {
        for (const n of off) {
          const light = middle(await pixels(`${choice(n)} input`));
          assert.ok(light < 90, `the mark of choice ${n} is empty (${light})`);
        }
      });
    }
    await click('#choices-example label:has(input[type=checkbox]:not([role=switch]))');
    await check('a checked box has its tick', async () => {
      const rows = await pixels('#choices-example input[type=checkbox]:not([role=switch])');
      const inside = rows.slice(3, -3).flatMap((row) => row.slice(3, -3)).sort((a, b) => a - b);
      const [fill, tick] = [inside[Math.floor(inside.length / 4)], inside.at(-5)];
      assert.ok(tick - fill > 40, `the tick stands out of the fill (${tick} over ${fill})`);
    });

    await show('controls.html', 'lists-example');
    await click('#lists-example select');
    await check('a list is as wide as its field, and the field as tall as the others', async () => {
      const [field, list, other] = await browser.eval(() => ['#lists-example select', '.loom-listbox:not([hidden])', '#lists-example input'].map((selector) => {
        const el = [...document.querySelectorAll(selector)].find((el) => el.getClientRects().length);
        return el && [el.offsetWidth, el.offsetHeight];
      }));
      assert.ok(Math.abs(list[0] - field[0]) <= 2, `the list is ${list[0]} px wide, its field ${field[0]}`);
      assert.ok(Math.abs(other[1] - field[1]) <= 4, `the select is ${field[1]} px tall, the text field ${other[1]}`);
    });

    await show('controls.html', 'numbers-example');
    await check('a number field shows its number and no arrows', async () => {
      const spread = (values) => Math.max(...values) - Math.min(...values);
      const rows = (await pixels('#potions')).slice(8, -8);
      const right = rows.flatMap((row) => row.slice(-26, -4));
      assert.ok(spread(rows.flatMap((row) => row.slice(30, -30))) > 60, 'its number shows');
      assert.ok(spread(right) < 30, `its right end is plain (${spread(right)})`);
    });

    await show('controls.html', 'fields-example');
    // (Firefox's page has no focus when it is driven, and shows no selection.)
    if (name !== 'firefox') await check('selected text can be read, on the colour of the selection', async () => {
      const field = '#fields-example input[name=tag]';
      // The letters: the pixels far brighter than what is behind them, which most of the field is.
      const look = async () => {
        const rows = (await pixels(field)).slice(8, -8).map((row) => row.slice(14, 60));
        const values = rows.flat().sort((a, b) => a - b);
        const behind = values[Math.floor(values.length / 2)];
        return { behind, letters: values.filter((value) => value > behind + 60).length };
      };
      await browser.eval((field) => {
        const input = document.querySelector(field);
        input.value = 'iiiiiiiiiiiiiiiiiiii';
        input.focus({ preventScroll: true });
        input.setSelectionRange(20, 20);
      }, field);
      await sleep(1200);
      const plain = await look();
      await browser.eval((field) => document.querySelector(field).select(), field);
      await sleep(1200);
      const selected = await look();
      assert.ok(plain.letters > 20, `its letters show (${plain.letters})`);
      assert.ok(selected.behind > plain.behind + 15, `the selection shows (${plain.behind}, then ${selected.behind})`);
      assert.ok(selected.letters > plain.letters / 3, `and so do the letters on it (${plain.letters}, then ${selected.letters})`);
    });

    await show('feedback.html', 'current-example');
    await check('the links of a list have the skin\'s look, without a line under them', async () => {
      // The example's pages are buttons: here they are links, under a breadcrumb.
      const links = await browser.eval(async () => {
        const nav = document.querySelector('#current-example nav');
        nav.querySelector('ol').innerHTML = ['One', 'Two', 'Three'].map((name) => `<li><a href="#current">${name}</a></li>`).join('');
        nav.insertAdjacentHTML('beforebegin', '<nav aria-label="breadcrumb"><ol><li><a href="#current">Home</a></li><li><a href="#current">Squads</a></li></ol></nav>');
        await new Promise((resolve) => setTimeout(resolve, 1200));
        return [...document.querySelectorAll('#current-example nav a')].map((a, i) => {
          a.dataset.look = i;
          return i;
        });
      });
      await sleep(400);
      assert.equal(links.length, 5);
      for (const i of links) {
        const rows = await pixels(`#current-example [data-look="${i}"]`);
        const inner = rows.slice(4, -4).map((row) => row.slice(4, -4));
        const [low, high] = [Math.min(...inner.flat()), Math.max(...inner.flat())];
        assert.ok(high - low > 60, `link ${i} shows its text`);
        const lit = (row) => row.map((light) => light > (low + high) / 2);
        // The longest run of lit pixels in a row: a letter's stroke is short, a line is not.
        const run = Math.max(...inner.map((row) => lit(row).reduce(([now, most], on) => [on ? now + 1 : 0, Math.max(most, on ? now + 1 : 0)], [0, 0])[1]));
        assert.ok(run < 9, `link ${i} has a line of ${run} px`);
      }
    });

    await show('feedback.html', 'notify-example');
    await check('the number of a badge is small and in its middle', async () => {
      const rows = await pixels('#notify-example [badge]');
      const inked = rows.map((row, y) => [y, Math.min(...row.slice(7, 15))]).filter(([y, light]) => y > 1 && y < 20 && light < 60).map(([y]) => y);
      assert.ok(inked.length >= 5 && inked.length <= 11, `its digit is ${inked.length} px tall`);
    });

    await click('#notify-example [data-action=join]');
    await check('a toast has its bright left edge', async () => {
      const rows = await pixels('#notify-example [toasts] > *');
      const light = rows[Math.floor(rows.length / 2)].slice(0, 3);
      assert.ok(Math.max(...light) > 80 && Math.min(...light.slice(0, 2)) > 60, `its first pixels: ${light}`);
    });

    // The demo. A form cleared by its button: twice, the second time after new choices.
    await browser.goto(url);
    const panel = async (id) => {
      await browser.eval(async (id) => {
        const stage = document.getElementById(id);
        window.scrollBy({ top: stage.getBoundingClientRect().top - 20, behavior: 'instant' });
        for (let i = 0; i < 200 && stage.dataset.renderer !== 'webgpu'; i++) await new Promise((resolve) => setTimeout(resolve, 100));
      }, id);
      await sleep(1500);
    };
    await panel('loadout');
    const role = (n) => `#loadout .segments label:nth-child(${n})`;
    const marks = async () => {
      const lit = [];
      for (const n of [1, 2, 3, 4]) {
        // The mark is in the label's left end; the fill of the chosen one is all round it.
        const rows = await pixels(role(n));
        lit.push(rows[4][Math.floor(rows[0].length / 2)] > 60);
      }
      return lit;
    };
    for (const n of [3, 2]) {
      await click(role(n));
      await click('#loadout .consent');
      await click('#loadout [type=reset]');
      await browser.move(3, 3);
      await sleep(900);
      await check(`a form cleared by its button shows its first values (after choice ${n})`, async () => {
        assert.deepEqual(await marks(), [true, false, false, false], 'the choices');
        const box = (await pixels('#loadout .consent input')).slice(4, -4).flatMap((row) => row.slice(4, -4));
        assert.ok(Math.max(...box) < 90, `the box is empty (${Math.max(...box)})`);
        // Its mark is dark on the fill; the others have theirs hollow, as dark as the panel.
        for (const other of [2, 3, 4]) {
          const light = middle(await pixels(`${role(other)} input`));
          assert.ok(light < 90, `the mark of choice ${other} is empty (${light})`);
        }
      });
    }

    // A page turn shows each stage of the view that leaves by its copy (in Safari), made with fewer
    // pixels than a dense screen has: smaller, it is the whole stage all the same, not its corner.
    await panel('ops');
    await check('a copy of a stage with half the pixels shows the whole stage', async () => {
      const { apart, spread, sizes } = await browser.eval(async () => {
        const stage = document.querySelector('#ops canvas').closest('loom-stage');
        const canvas = document.querySelector('#ops canvas');
        const full = canvas.width / canvas.offsetWidth;
        const grey = async (density) => {
          const { image } = await stage._copy(density);
          const small = Object.assign(document.createElement('canvas'), { width: 60, height: 40 }).getContext('2d', { willReadFrequently: true });
          small.imageSmoothingQuality = 'high';
          small.drawImage(image, 0, 0, 60, 40);
          const { data } = small.getImageData(0, 0, 60, 40);
          return { size: image.naturalWidth, light: Array.from({ length: 2400 }, (_, i) => (data[4 * i] + data[4 * i + 1] + data[4 * i + 2]) / 3) };
        };
        const [whole, half] = [await grey(full), await grey(full / 2)];
        const mean = (list) => list.reduce((sum, x) => sum + x, 0) / list.length;
        const middle = mean(whole.light);
        return {
          apart: mean(whole.light.map((x, i) => Math.abs(x - half.light[i]))),
          spread: mean(whole.light.map((x) => Math.abs(x - middle))),
          sizes: half.size / whole.size,
        };
      });
      assert.ok(Math.abs(sizes - 0.5) < 0.01, `half as wide (${sizes})`);
      assert.ok(spread > 4, `there is something to compare (${spread})`);
      assert.ok(apart < spread / 3, `the same picture: ${apart.toFixed(1)} apart, ${spread.toFixed(1)} from flat`);
    });

    // A blow bends the whole panel: no frame of it may be white or empty.
    await panel('ops');
    await browser.eval(() => {
      const canvas = document.querySelector('#ops canvas');
      const small = Object.assign(document.createElement('canvas'), { width: 12, height: 12 }).getContext('2d', { willReadFrequently: true });
      window.__white = 0;
      window.__seen = 0;
      const look = () => {
        small.drawImage(canvas, 0, 0, 12, 12);
        const { data } = small.getImageData(0, 0, 12, 12);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2];
        window.__seen += 1;
        if (sum / 432 > 110) window.__white += 1;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    for (let i = 0; i < 10; i++) await click('#hit');
    await check('a blow turns no frame of the panel white', async () => {
      const [white, seen] = await browser.eval(() => [window.__white, window.__seen]);
      assert.ok(seen > 100, `${seen} frames looked at`);
      assert.equal(white, 0);
    });

    await show('effects.html', 'ring-example');
    // The light of each colour, where its arc is: clockwise from twelve o'clock, in the middle of the ring.
    const ring = async (arcs) => {
      const rows = await pixels('#ring-example [vessel]');
      const half = rows.length / 2;
      for (const [part, light] of arcs) {
        const angle = part * 2 * Math.PI;
        const seen = rows[Math.floor(half - (half - 16) * Math.cos(angle))][Math.floor(half + (half - 16) * Math.sin(angle))];
        assert.ok(Math.abs(seen - light) < 8, `${light} at ${part} of the ring (${seen})`);
      }
      assert.ok(rows[Math.floor(half * 0.6)][Math.floor(half)] < 60, 'its middle is empty');
    };
    await check('a ring at rest has every layer in its place', () => ring([[0.02, 154], [0.28, 154], [0.32, 180], [0.78, 180], [0.82, 156], [0.98, 156]]));
    await click('#trip-car');
    await sleep(3500);
    await check('and so has the ring that has been poured', () => ring([[0.02, 154], [0.21, 154], [0.25, 180], [0.59, 180], [0.64, 156], [0.74, 156], [0.79, 136], [0.98, 136]]));
  } finally {
    await browser.close();
  }
}

// Two at a time; Safari takes one session.
for (let i = 0; i < names.length; i += 2) {
  for (const result of await Promise.allSettled(names.slice(i, i + 2).map(run))) {
    if (result.status === 'rejected') {
      failures.push(result.reason.message);
      console.log(`FAIL ${result.reason.stack}`);
    }
  }
}
await server.close();
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
