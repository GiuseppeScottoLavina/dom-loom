// A motion cut short by the next one goes on from where it is: an element in flight, a shape that
// flows, a body that opens. The picture never shows where the first one would have ended.
//   node test/interrupt.browser.mjs            both paths
//   node test/interrupt.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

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
  const browser = await launch({ polyfill: path === 'polyfill' });
  try {
    const page = await browser.newPage({ viewport: { width: 600, height: 900 }, reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('404')) errors.push(m.text()); });
    await page.goto(`${url}test/fixtures/interrupt.html`);
    await page.waitForFunction(() => [...document.querySelectorAll('loom-stage')].every((stage) => stage.dataset.renderer === 'webgpu'));
    assert.ok((await page.getAttribute('#list', 'data-mode')).startsWith(path));
    await page.waitForTimeout(400);
    const cdp = await page.context().newCDPSession(page);

    /**
     * Where the middle of a stage's green mark is in pictures of the page: from the left and from
     * the top of the stage, in px. null where it does not show.
     */
    const marksIn = (id, shots) => page.evaluate(async ([id, shots]) => {
      const box = document.getElementById(id).getBoundingClientRect();
      const marks = [];
      for (const data of shots) {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const scale = image.width / innerWidth;
        const top = Math.round(box.top * scale);
        const [w, h] = [Math.round(box.width * scale), id === 'accordion' ? image.height - top : Math.round(box.height * scale)];
        const px = ctx.getImageData(Math.round(box.left * scale), top, w, h).data;
        let [x, y, seen] = [0, 0, 0];
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + 1] < 120 || px[i + 1] < 1.5 * Math.max(px[i], px[i + 2])) continue;
          seen += 1;
          x += (i / 4) % w;
          y += Math.floor(i / 4 / w);
        }
        marks.push(seen > 300 ? { left: x / seen / scale, top: y / seen / scale } : null);
      }
      return marks;
    }, [id, shots]);

    /**
     * Plays the acts ([argument, time until the next one]) of a stage and films it. `marks`: where
     * its mark is in each frame the browser shows; `presses`: the first frame after each act.
     */
    const film = async (id, acts) => {
      const shots = [];
      const keep = ({ data, metadata, sessionId }) => {
        shots.push({ at: metadata.timestamp * 1000, data });
        cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      };
      cdp.on('Page.screencastFrame', keep);
      await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
      const times = await page.evaluate(async ([id, acts]) => {
        const times = [];
        for (const [argument, ms] of acts) {
          times.push(performance.timeOrigin + performance.now());
          window.acts[id](argument);
          await new Promise((resolve) => setTimeout(resolve, ms));
        }
        return times;
      }, [id, acts]);
      await cdp.send('Page.stopScreencast');
      cdp.off('Page.screencastFrame', keep);
      return { marks: await marksIn(id, shots.map(({ data }) => data)), presses: times.map((time) => shots.findIndex(({ at }) => at >= time)) };
    };
    /** Where the mark is in the last frame before a press, and in those after it, up to the next press. */
    const around = ({ marks, presses }, n, axis) => {
      const before = marks.slice(0, presses[n]).findLast(Boolean)[axis];
      const after = marks.slice(presses[n], presses[n + 1]).filter(Boolean).map((mark) => mark[axis]);
      assert.ok(after.length > 3, `frames to look at: ${after.length}`);
      return { before, after };
    };

    await check(`${path}: an element in flight turns back from where it is`, async () => {
      const reel = await film('list', [[null, 170], [null, 1500]]);
      const start = reel.marks.find(Boolean).left;
      const { before, after } = around(reel, 1, 'left');
      const way = 440 - (before - start);
      assert.ok(before - start > 60 && way > 60, `cut short on the way (${before - start} of 440 px)`);
      assert.ok(Math.max(...after) - before < way * 0.6, `never shown where it was going: ${after}`);
      assert.ok(Math.abs(after.at(-1) - start) < 2, `it ends where it started (${after.at(-1)}, ${start})`);
    });

    await check(`${path}: one that was half out of the panel comes back whole`, async () => {
      await page.evaluate(() => document.getElementById('row').classList.add('low'));
      await page.waitForTimeout(400);
      const reel = await film('list', [[null, 200], [null, 260], [null, 260], [null, 1100]]);
      await page.evaluate(() => document.getElementById('row').classList.remove('low'));
      await page.waitForTimeout(400);
      // The mark is green again well before it lands, not a hole of the panel's colour.
      const last = reel.marks.slice(reel.presses[3]);
      const seen = last.filter(Boolean).length;
      assert.ok(seen > last.length * 0.6, `${seen} frames of ${last.length} show it`);
    });

    await check(`${path}: a shape that flows does the same`, async () => {
      const reel = await film('organic', [[null, 230], [null, 2200]]);
      const start = reel.marks.find(Boolean).left;
      const { before, after } = around(reel, 1, 'left');
      const way = 420 - (before - start);
      assert.ok(before - start > 40 && way > 60, `cut short on the way (${before - start} of 420 px)`);
      assert.ok(Math.max(...after) - before < way * 0.6, `never shown where it was going: ${after}`);
      assert.ok(Math.abs(after.at(-1) - start) < 2, `it ends where it started (${after.at(-1)}, ${start})`);
    });

    await check(`${path}: a body that opens shuts from where it is, and opens again from there`, async () => {
      const reel = await film('accordion', [[1, 120], [1, 110], [1, 900]]);
      const start = reel.marks.find(Boolean).top;
      const end = reel.marks.findLast(Boolean).top;
      const shuts = around(reel, 1, 'top');
      assert.ok(shuts.before - start > 20 && shuts.before - start < 150, `cut short on the way (${shuts.before - start} px)`);
      assert.ok(Math.max(...shuts.after) - shuts.before < (end - shuts.before) * 0.6, `it never shows as open: ${shuts.before} then ${shuts.after}`);
      const opens = around(reel, 2, 'top');
      assert.ok(Math.min(...opens.after) - start > (opens.before - start) * 0.4, `nor as shut, then: ${opens.before} then ${opens.after}`);
      assert.ok(end - start > 160, `it ends open (${end - start} px)`);
    });

    await check(`${path}: so do the two bodies of an exclusive accordion`, async () => {
      // The first is open. The second opens while it shuts: what follows both moves little.
      const reel = await film('accordion', [[2, 130], [1, 130], [2, 900]]);
      const tops = reel.marks.filter(Boolean).map(({ top }) => top);
      assert.ok(Math.max(...tops) - Math.min(...tops) < 60, `what follows stays about where it is: ${tops}`);
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#accordion details')].map((d) => d.open)), [false, true]);
      await film('accordion', [[2, 700]]);
    });

    await check(`${path}: a press while a body turns back lands on what is shown`, async () => {
      await page.evaluate(() => {
        // Slow, to be pressed on the way.
        Object.assign(document.getElementById('accordion').skin.durations, { reveal: 5000, shut: 5000 });
        document.querySelector('#accordion .mark').addEventListener('click', () => { window.hits = (window.hits ?? 0) + 1; });
      });
      const act = (ms) => page.evaluate(async (ms) => {
        acts.accordion(1);
        await new Promise((resolve) => setTimeout(resolve, ms));
      }, ms);
      let hits = 0;
      const press = async (label) => {
        const [mark] = await marksIn('accordion', [(await page.screenshot()).toString('base64')]);
        const box = await page.locator('#accordion').boundingBox();
        // The polyfill routes no press under the content's own bottom edge, which is up already.
        if (path === 'polyfill' && label === 'shutting') return mark.top;
        hits += 1;
        await page.mouse.click(box.x + mark.left, box.y + mark.top);
        assert.equal(await page.evaluate(() => window.hits), hits, `${label}: a press at ${mark.top} px`);
        return mark.top;
      };
      const start = (await marksIn('accordion', [(await page.screenshot()).toString('base64')]))[0].top;
      await act(900);
      const opening = await press('opening');
      await act(700);
      const shutting = await press('shutting');
      await act(700);
      const again = await press('opening again');
      for (const top of [opening, shutting, again]) assert.ok(top - start > 20 && top - start < 175, `on the way: ${top - start} px`);
    });

    await check(`${path}: a press on what the body does not show yet reaches it, also when it had turned back`, async () => {
      const slow = (ms) => page.evaluate((ms) => { Object.assign(document.getElementById('accordion').skin.durations, { reveal: ms, shut: ms }); }, ms);
      const act = (ms) => page.evaluate(async (ms) => {
        acts.accordion(1);
        await new Promise((resolve) => setTimeout(resolve, ms));
      }, ms);
      await slow(60);
      await act(600);
      assert.equal(await page.evaluate(() => document.querySelector('#accordion details').open), false);
      await slow(20000);
      await page.evaluate(() => document.getElementById('inside').addEventListener('click', () => { window.reached = true; }));
      await act(400);
      await act(400);
      await act(400);
      const { x, y, width, height } = await page.locator('#inside').boundingBox();
      await page.mouse.click(x + width / 2, y + height / 2);
      assert.equal(await page.evaluate(() => window.reached), true);
    });

    // The frame that cuts a motion short stands until the next one: a press on it counts.
    await check(`${path}: no press is lost right after another one, however slow the frames are`, async () => {
      await page.evaluate(() => {
        Object.assign(document.getElementById('accordion').skin.durations, { reveal: 460, shut: 340 });
        window.slow = true;
        requestAnimationFrame(function burn() {
          for (const start = performance.now(); performance.now() - start < 55;);
          if (window.slow) requestAnimationFrame(burn);
        });
      });
      const { x, y, width, height } = await page.locator('#accordion summary').first().boundingBox();
      const press = async (ms) => {
        await page.mouse.click(x + width / 2, y + height / 2);
        await page.waitForTimeout(ms);
      };
      const lost = [];
      for (const gap of [20, 50, 80, 20, 50]) {
        await page.evaluate(() => { document.querySelector('#accordion details').open = false; });
        await page.waitForTimeout(500);
        await press(150);
        await press(gap);
        await press(400);
        if (!await page.evaluate(() => document.querySelector('#accordion details').open)) lost.push(gap);
      }
      await page.evaluate(() => { window.slow = false; });
      assert.deepEqual(lost, [], 'ms between the second press and the third, which was lost');
    });

    await check(`${path}: no error on the page`, async () => assert.deepEqual(errors, []));
  } finally {
    await browser.close();
  }
}

try {
  for (const path of process.argv.includes('--native') ? ['native'] : process.argv.includes('--polyfill') ? ['polyfill'] : ['native', 'polyfill']) await run(path);
} finally {
  await server.close();
}
console.log(`${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
