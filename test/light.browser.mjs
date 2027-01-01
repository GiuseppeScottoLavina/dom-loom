// Light from one element to another (trail), a pass of light over an element (glint) and a vessel
// whose shares change measure (vessel-by), in every browser there is.
//   node test/light.browser.mjs [chrome polyfill firefox safari]
import assert from 'node:assert/strict';
import { available, openBrowser } from './browsers.mjs';
import { startServer } from './harness.mjs';

const wanted = process.argv.slice(2).filter((name) => name in available);
const names = wanted.length ? wanted : Object.keys(available).filter((name) => available[name]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { server, url } = await startServer();
let passed = 0;
const failures = [];

/**
 * In the page: what the canvas of the flights shows frame by frame, for `ms` from a trail's start:
 * how many points are lit, and how far the nearest bright one is from the source and the target.
 */
async function fly({ from, to, options = {}, ms = 1600, shut }) {
  const seen = [];
  const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const start = performance.now();
  let on = true, lifted = false;
  const look = () => {
    if (!on) return;
    requestAnimationFrame(look);
    const sky = document.querySelector('[data-loom-sky]');
    if (sky?.dataset.loomSky !== 'open') return;
    lifted ||= sky.matches(':popover-open');
    const w = Math.max(1, Math.round(sky.width / 8)), h = Math.max(1, Math.round(sky.height / 8));
    Object.assign(c.canvas, { width: w, height: h });
    c.drawImage(sky, 0, 0, w, h);
    const d = c.getImageData(0, 0, w, h).data;
    const box = sky.getBoundingClientRect();
    const frame = { t: Math.round(performance.now() - start), lit: 0, from: 9999, to: 9999 };
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.max(d[i], d[i + 1], d[i + 2]);
      if (v > 20) frame.lit++;
      if (v < 130) continue;
      const x = box.left + (((i / 4) % w) + 0.5) / w * box.width, y = box.top + (Math.floor(i / 4 / w) + 0.5) / h * box.height;
      for (const end of ['from', 'to']) frame[end] = Math.min(frame[end], Math.hypot(x - places[end][0], y - places[end][1]));
    }
    seen.push(frame);
  };
  const a = document.querySelector(from), b = document.querySelector(to);
  const box = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const places = { from: box(a), to: box(b) };
  const flown = trail(a, b, options).then((landed) => ({ landed, at: Math.round(performance.now() - start) }));
  requestAnimationFrame(look);
  if (shut) document.querySelector('dialog').close();
  const answer = await flown;
  await new Promise((resolve) => setTimeout(resolve, Math.max(ms - (performance.now() - start), 0)));
  on = false;
  return { ...answer, ...places, seen, lifted, left: Boolean(document.querySelector('[data-loom-sky=open], [data-loom-sky]:popover-open')) };
}

/** In the page: how the pixels of an element change while `run` lights it, and whether they come back. */
async function light({ el, run, ms = 1400 }) {
  const target = document.querySelector(el);
  const stage = target.closest('loom-stage');
  const canvas = stage.querySelector('canvas');
  const c = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d', { willReadFrequently: true });
  const box = target.getBoundingClientRect();
  const at = canvas.getBoundingClientRect();
  const k = canvas.width / at.width;
  const area = [(box.left - at.left) * k, (box.top - at.top) * k, box.width * k, box.height * k].map(Math.round);
  const read = () => {
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(canvas, 0, 0);
    return c.getImageData(...area).data;
  };
  const frame = () => new Promise((resolve) => {
    canvas.addEventListener('effectframe', () => resolve(read()), { once: true });
    stage.wake();
  });
  const before = await frame();
  const frames = [];
  const onFrame = () => {
    const now = read();
    const [, , w, h] = area;
    const columns = new Set();
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = 4 * (y * w + x);
      if (Math.abs(now[i] - before[i]) + Math.abs(now[i + 1] - before[i + 1]) + Math.abs(now[i + 2] - before[i + 2]) > 40) columns.add(x / w);
    }
    const xs = [...columns];
    if (xs.length) frames.push({ t: Math.round(performance.now() - start), from: Math.min(...xs), to: Math.max(...xs) });
  };
  canvas.addEventListener('effectframe', onFrame);
  const start = performance.now();
  const answers = await new Function('target', `return (${run})(target)`)(target);
  const over = Math.round(performance.now() - start);
  await new Promise((resolve) => setTimeout(resolve, Math.max(ms - over, 150)));
  canvas.removeEventListener('effectframe', onFrame);
  const after = await frame();
  let left = 0;
  for (let i = 0; i < after.length; i++) left = Math.max(left, Math.abs(after[i] - before[i]));
  const end = target.getBoundingClientRect();
  return { answers, over, frames, left, moved: Math.abs(end.left - box.left) + Math.abs(end.width - box.width) + Math.abs(end.top - box.top) };
}

async function run(name) {
  const browser = await openBrowser(name, { width: 900, height: 820 });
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
  const open = async () => {
    await browser.goto(`${url}test/fixtures/light.html`);
    assert.deepEqual(await browser.eval(async () => {
      await customElements.whenDefined('loom-stage');
      return Promise.all([...document.querySelectorAll('main loom-stage')].map((stage) => stage.ready));
    }), ['webgpu', 'webgpu', 'webgpu']);
    await sleep(1200);
  };
  try {
    await open();

    await check('a trail goes from a price to a total of another stage, says when it lands, and leaves nothing', async () => {
      const r = await browser.eval(fly, { from: '#rows .row:nth-child(2) .price', to: '#total', options: { color: '#ffbf5b', duration: 700 } });
      assert.equal(r.landed, true);
      assert.ok(r.at >= 680 && r.at < 900, // counted from its first frame, whose time may be just before the call
         `it landed after ${r.at} ms`);
      const lit = r.seen.filter((s) => s.lit);
      assert.ok(lit.length > 15, `${lit.length} frames with light`);
      const whole = Math.hypot(r.from[0] - r.to[0], r.from[1] - r.to[1]);
      const bright = lit.filter((s) => s.from < 9999);
      const [first] = bright;
      assert.ok(first.from < 60 && first.to > whole * 0.7, `it leaves from the price: ${JSON.stringify(first)} of ${whole}`);
      const arrived = bright.filter((s) => s.t <= r.at).at(-1);
      assert.ok(arrived.to < 25 && arrived.from > whole * 0.5, `it arrives on the total: ${JSON.stringify(arrived)} of ${whole}`);
      const half = bright.find((s) => s.t > r.at * 0.5);
      assert.ok(half.from > 20 && half.to > whole * 0.2, `and is on the way in between: ${JSON.stringify(half)}`);
      assert.equal(r.left, false, 'its canvas is shut');
      assert.equal(r.lifted, false, 'over the page it is not in the top layer: going out of it cost a slow frame');
    });

    await check('it goes on when the dialog it leaves from shuts', async () => {
      await browser.eval(async () => {
        document.querySelector('dialog').showModal();
        await document.querySelector('dialog loom-stage').ready;
      });
      await sleep(900);
      const r = await browser.eval(fly, { from: '#dialog-price', to: '#total', options: { color: '#ffbf5b' }, shut: true });
      assert.equal(r.landed, true);
      assert.ok(r.seen.filter((s) => s.lit).length > 15);
      assert.equal(r.left, false);
    });

    await check('with a dialog open it is over it, in the top layer, and out of it after', async () => {
      const shown = await browser.eval(async () => {
        document.querySelector('dialog').showModal();
        await document.querySelector('dialog loom-stage').ready;
        await new Promise((resolve) => setTimeout(resolve, 900));
      }).then(() => browser.eval(fly, { from: '#dialog-price', to: '#add', options: { color: '#ffbf5b' } }));
      await browser.eval(() => document.querySelector('dialog').close());
      assert.deepEqual([shown.landed, shown.lifted, shown.left], [true, true, false]);
      await sleep(300);
    });

    await check('a stronger trail is larger, and a burst runs out from where it lands', async () => {
      const most = (r, key) => Math.max(...r.seen.map((s) => s[key]));
      const go = (options) => browser.eval(fly, { from: '#rows .row:nth-child(2) .price', to: '#total', options: { color: '#ffbf5b', duration: 600, ...options } });
      const soft = await go({ power: 0.5, burst: 0 });
      const hard = await go({ power: 2.5, burst: 1 });
      const before = (r) => ({ seen: r.seen.filter((s) => s.t < r.at - 40) });
      const after = (r) => ({ seen: r.seen.filter((s) => s.t > r.at + 90) });
      assert.ok(most(before(hard), 'lit') > most(before(soft), 'lit') * 1.5, `on the way ${most(before(soft), 'lit')}, and ${most(before(hard), 'lit')}`);
      assert.ok(most(after(hard), 'lit') > most(after(soft), 'lit') * 3, `as it lands ${most(after(soft), 'lit')}, and ${most(after(hard), 'lit')}`);
      assert.deepEqual([soft.landed, hard.landed, soft.left, hard.left], [true, true, false, false]);
    });

    await check('the light runs around its target as it is: a ring is round, a button is not', async () => {
      const r = await browser.eval(async () => {
        const c = Object.assign(document.createElement('canvas'), { width: 12, height: 12 }).getContext('2d', { willReadFrequently: true });
        const around = async (to) => { // the most light seen at the middle of its upper side, and at its corner
          const sky = document.querySelector('[data-loom-sky]');
          const most = { side: 0, corner: 0 };
          let on = true;
          const look = () => {
            if (!on) return;
            requestAnimationFrame(look);
            if (sky.dataset.loomSky !== 'open') return;
            const box = to.getBoundingClientRect(), at = sky.getBoundingClientRect(), k = sky.width / at.width;
            // Its upper side from the corner to the middle, read once: a second read of the frame is empty in Safari.
            const w = Math.ceil(box.width / 2) + 12;
            Object.assign(c.canvas, { width: w, height: 12 });
            c.drawImage(sky, (box.left - 9 - at.left) * k, (box.top - 9 - at.top) * k, w * k, 12 * k, 0, 0, w, 12);
            for (const [name, x] of [['corner', 0], ['side', w - 12]]) {
              most[name] = Math.max(most[name], ...c.getImageData(x, 0, 12, 12).data.filter((_, i) => i % 4 === 0));
            }
          };
          const landed = await trail($$('.price')[2], to, { color: '#ffbf5b', power: 0.5, burst: 0, duration: 400 });
          requestAnimationFrame(look); // only what comes once it has landed
          await new Promise((resolve) => setTimeout(resolve, 260));
          on = false;
          await new Promise((resolve) => setTimeout(resolve, 400));
          return { landed, ...most };
        };
        const ring = $('[vessel][ring]');
        return { ring: await around(ring), button: await around($('#by')) };
      });
      assert.ok(r.ring.landed && r.button.landed);
      assert.ok(r.ring.side > 100 && r.ring.corner < r.ring.side / 3, `a ring: ${JSON.stringify(r.ring)}`);
      assert.ok(r.button.side > 100 && r.button.corner > r.button.side / 2, `a button: ${JSON.stringify(r.button)}`);
    });

    await check('many trails that leave one after the other size their canvas once', async () => {
      const r = await browser.eval(async () => {
        const sky = document.querySelector('[data-loom-sky]');
        const sizes = new Set();
        let on = true;
        const look = () => {
          if (!on) return;
          if (sky.dataset.loomSky === 'open') sizes.add(`${sky.width}x${sky.height}`);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
        const landed = await Promise.all($$('.price').flatMap((price, i) => [
          trail($('#total'), price, { delay: i * 60 }), trail(price, $('#total'), { delay: 500 + i * 60 }),
        ]));
        on = false;
        await new Promise((resolve) => setTimeout(resolve, 700));
        return { landed, sizes: [...sizes], left: Boolean($('[data-loom-sky=open]')) };
      });
      assert.deepEqual(r.landed, Array(8).fill(true));
      assert.equal(r.sizes.length, 1, r.sizes.join(', '));
      assert.equal(r.left, false);
    });

    await check('a drop in the water: its rings bend the picture, and it is calm after', async () => {
      const r = await browser.eval(async () => {
        const lake = $('#lake'), stage = lake.closest('loom-stage');
        const shift = () => { // how far the picture is from where the page has it, at most
          const [left, top, w, h] = stage.rectOf(lake);
          let most = 0;
          for (let x = left + 16; x < left + w - 16; x += 5) {
            const to = stage.mapPoint({ x, y: top + h / 2 });
            if (to) most = Math.max(most, Math.hypot(to.x - x, to.y - top - h / 2));
          }
          return most;
        };
        const t = performance.now();
        const done = splash(lake, { at: $('#cost'), strength: 1.4, color: '#ffbf5b' });
        let most = 0;
        for (let k = 0; k < 6; k++) {
          await new Promise((resolve) => setTimeout(resolve, 80));
          most = Math.max(most, shift());
        }
        const answer = await done;
        const gone = Object.assign(document.createElement('i'), { hidden: true });
        return { answer, ms: performance.now() - t, most, out: [await splash(gone), await splash(lake, { at: gone }), await splash(null)], rest: stage.behavior('splashes').drops.length };
      });
      assert.equal(r.answer, true);
      assert.ok(r.ms > 1900 && r.ms < 2800, `calm after ${r.ms} ms`);
      assert.ok(r.most > 3.5, `the picture moved by ${r.most} px`);
      assert.deepEqual([r.out, r.rest], [[false, false, false], 0]);
    });

    await check('a drop in a vessel rocks its layers, as much in each after as before', async () => {
      const r = await browser.eval(async () => {
        const answers = [];
        for (const vessel of $$('[vessel]')) {
          const state = [...vessel.closest('loom-stage').behavior('vessels').states.values()].find((s) => s.el === vessel);
          const shares = () => state.layers.map((l) => Math.round(l.now * 10) / 10);
          const before = shares();
          void splash(vessel, { strength: 1.5 });
          await new Promise((resolve) => setTimeout(resolve, 250));
          const rough = state.layers.length && Math.max(...state.layers.map((l) => Math.max(...l.flow.t) - Math.min(...l.flow.t)));
          for (let k = 0; k < 60 && state.moving; k++) await new Promise((resolve) => setTimeout(resolve, 100));
          answers.push({ rough, same: JSON.stringify(before) === JSON.stringify(shares()), moving: state.moving });
        }
        return answers;
      });
      for (const one of r) {
        assert.ok(one.rough > 3, `its surface moved by ${one.rough} per cent`);
        assert.deepEqual([one.same, one.moving], [true, false]);
      }
    });

    await check('no trail to what is not in sight, nor after an abort; each says so', async () => {
      const r = await browser.eval(async () => {
        const [from] = $$('.price');
        const gone = Object.assign(document.createElement('b'), { textContent: 'x' });
        const hidden = Object.assign(document.createElement('b'), { textContent: 'x', hidden: true });
        document.body.append(hidden);
        const stop = new AbortController();
        const cut = trail(from, $('#total'), { signal: stop.signal });
        setTimeout(() => stop.abort(), 200);
        const answers = [await trail(from, gone), await trail(gone, from), await trail(from, from), await trail(from, null), await trail(from, hidden), await cut];
        hidden.remove();
        await new Promise((resolve) => setTimeout(resolve, 100));
        return { answers, left: Boolean($('[data-loom-sky=open], [data-loom-sky]:popover-open')) };
      });
      assert.deepEqual(r, { answers: [false, false, false, false, false, false], left: false });
    });

    await check('it draws no more frames a second than the page asks for', async () => {
      const frames = await browser.eval(async () => {
        const real = GPUCanvasContext.prototype.getCurrentTexture;
        let count = 0;
        GPUCanvasContext.prototype.getCurrentTexture = function texture() {
          if (this.canvas.dataset?.loomSky !== undefined) count++;
          return real.call(this);
        };
        document.documentElement.setAttribute('fps', '20');
        await trail($$('.price')[0], $('#total'), { duration: 1000 });
        document.documentElement.removeAttribute('fps');
        GPUCanvasContext.prototype.getCurrentTexture = real;
        await new Promise((resolve) => setTimeout(resolve, 600));
        return count;
      });
      assert.ok(frames >= 8 && frames <= 21, `${frames} frames in a second`);
    });

    await check('a glint crosses a number once, moves nothing and leaves it as it was', async () => {
      const r = await browser.eval(light, { el: '#total', run: 'async (el) => [await glint(el, { color: "#ffbf5b", duration: 600 })]' });
      assert.deepEqual(r.answers, [true]);
      assert.ok(r.over >= 560 && r.over < 800, `over after ${r.over} ms`);
      assert.ok(r.frames.length > 8, `${r.frames.length} frames with light`);
      assert.ok(r.frames[0].from < 0.3 && r.frames.at(-1).to > 0.7, `from ${JSON.stringify(r.frames[0])} to ${JSON.stringify(r.frames.at(-1))}`);
      assert.ok(r.left <= 2, `as it was, within ${r.left}`);
      assert.equal(r.moved, 0);
    });

    await check('with a cover it stops inside the bar', async () => {
      const r = await browser.eval(light, { el: '.row .bar', run: 'async (el) => [await glint(el, { color: "#ffffff", cover: 0.4 })]' });
      assert.deepEqual(r.answers, [true]);
      const far = Math.max(...r.frames.map((f) => f.to));
      assert.ok(far > 0.25 && far < 0.52, `it reaches ${far} of the bar`);
    });

    await check('asked for again and again it does not start over: the pass goes to its end and one more follows', async () => {
      const r = await browser.eval(light, { el: '#total', ms: 1700, run: `async (el) => {
        const asked = [glint(el, { duration: 500 })];
        for (let i = 0; i < 6; i++) { await new Promise((resolve) => setTimeout(resolve, 40)); asked.push(glint(el, { duration: 500 })); }
        return Promise.all(asked);
      }` });
      assert.deepEqual(r.answers, Array(7).fill(true));
      assert.ok(r.over >= 950 && r.over < 1250, `two passes: ${r.over} ms`);
      // Its front goes back to the start once, between the two.
      let backs = 0;
      r.frames.reduce((a, b) => { if (b.to < a.to - 0.3) backs++; return b; });
      assert.ok(backs <= 1, `${backs} times back to the start`);
    });

    await check('a vessel whose shares change measure pours nothing; one that is filled does', async () => {
      const r = await browser.eval(async () => {
        const stage = $('#recipe');
        const vessels = stage.behavior('vessels');
        const watch = async (change, ms) => {
          let streams = 0, moving = 0;
          change();
          const end = performance.now() + ms;
          while (performance.now() < end) {
            await new Promise(requestAnimationFrame);
            for (const state of vessels.states.values()) {
              streams = Math.max(streams, state.streams.length);
              if (state.moving) moving++;
            }
          }
          return { streams, moving: moving > 5 };
        };
        const turned = await watch(() => $('#by').click(), 1500);
        const shares = [...vessels.states.values()].map((state) => state.layers.map((l) => Math.round(l.now)));
        const filled = await watch(() => $$('[vessel]').forEach((vessel) => $$('i', vessel).forEach((layer, i) => layer.style.setProperty('--share', [32, 18, 20, 30][i]))), 1500);
        const end = performance.now() + 4000;
        while (performance.now() < end && [...vessels.states.values()].some((state) => state.moving)) await new Promise(requestAnimationFrame);
        return { turned, shares, filled, rests: [...vessels.states.values()].every((state) => !state.moving) };
      });
      assert.deepEqual(r.turned, { streams: 0, moving: true });
      assert.deepEqual(r.shares, [[18, 22, 24, 36], [18, 22, 24, 36]]);
      assert.deepEqual(r.filled, { streams: 1, moving: true });
      assert.equal(r.rests, true);
    });

    await check('at rest no stage draws', async () => {
      await browser.move(3, 3);
      await browser.eval(() => $('#lake').removeAttribute('water')); // it moves by itself
      await sleep(2200);
      const frames = await browser.eval(async () => {
        let count = 0;
        for (const canvas of $$('loom-stage canvas')) canvas.addEventListener('effectframe', () => count++);
        await new Promise((resolve) => setTimeout(resolve, 500));
        return count;
      });
      assert.ok(frames <= 1, `${frames} frames`);
    });
  } finally {
    await browser.close();
  }
}

try {
  for (const name of names) await run(name);
} finally {
  await server.close();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
