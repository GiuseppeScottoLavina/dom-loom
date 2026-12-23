// Records the README's animations from the demo: each scene plays in Chrome with WebGPU at
// twice the pixels, Chrome hands over every frame it shows, and ffmpeg cuts the stage out
// into an animated WebP (full colour, about a third of a GIF's size; every current browser
// shows it).
//   node scripts/record-media.mjs            every scene
//   node scripts/record-media.mjs deploy     one scene
//   node scripts/record-media.mjs social     the link preview, public/social-preview.png
// Needs Chrome (or CHROME_PATH) and ffmpeg built with libwebp. Writes docs/media/<scene>.webp.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, root, startServer } from '../test/harness.mjs';

const OUT = join(root, 'docs/media');
const VIEW = { width: 1280, height: 900 };
const SCALE = 2;
const FPS = 20;
const run = promisify(execFile);
const wait = (page, ms) => page.waitForTimeout(ms);

/** Presses at the middle of an element, holds, releases. */
async function hold(page, selector, ms) {
  const b = await page.locator(selector).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.down();
  await wait(page, ms);
  await page.mouse.up();
}

/** Moves to the middle of an element and clicks there (the canvas takes the pointer). */
async function press(page, selector) {
  const b = await page.locator(selector).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await wait(page, 120);
  await page.mouse.down();
  await wait(page, 90);
  await page.mouse.up();
}

// Each scene: the stage to film, how wide the animation is, and what happens.
const scenes = {
  deploy: {
    stage: '#loadout',
    width: 780,
    async play(page) {
      await page.locator('input[name=callsign]').click();
      await page.keyboard.type('Nightjar', { delay: 90 });
      await wait(page, 300);
      for (const role of ['Breacher', 'Medic', 'Engineer']) {
        await press(page, `label:has(input[value=${role}])`);
        await wait(page, 380);
      }
      const r = await page.locator('#altitude').boundingBox();
      await page.mouse.move(r.x + r.width * 0.3, r.y + r.height / 2, { steps: 6 });
      await page.mouse.down();
      await page.mouse.move(r.x + r.width * 0.85, r.y + r.height / 2, { steps: 14 });
      await page.mouse.move(r.x + r.width * 0.55, r.y + r.height / 2, { steps: 10 });
      await page.mouse.up();
      await wait(page, 300);
      await press(page, 'input[name=comms]');
      await wait(page, 300);
      await press(page, 'input[name=roe]');
      await wait(page, 300);
      await hold(page, '#loadout button[type=submit]', 1100);
      await wait(page, 1900);
    },
  },
  ops: {
    stage: '#ops',
    width: 780,
    async play(page) {
      await press(page, '#hit');
      await wait(page, 1300);
      await press(page, '#hit');
      await wait(page, 1300);
      await press(page, '#link');
      await wait(page, 2200);
      await press(page, '#tab-objectives');
      await wait(page, 1100);
      await press(page, '#tab-vitals');
      await wait(page, 1300);
    },
  },
  abort: {
    stage: '#ops',
    width: 780,
    // The dialog is its own overlay stage over the page: the film starts once it has shut.
    async play(page, mark) {
      await press(page, '#abort');
      await wait(page, 900);
      await hold(page, '#abort-dialog button[value=abort]', 1150);
      await wait(page, 380);
      mark();
      await wait(page, 3400);
    },
  },
  roster: {
    stage: '#roster',
    width: 780,
    async play(page) {
      for (const n of [3, 4, 1]) {
        await press(page, `#roster-table thead th:nth-child(${n}) button`);
        await wait(page, 1500);
      }
    },
  },
  scope: {
    stage: '#ops',
    width: 780,
    async before(page) {
      await page.locator('#tab-intel').click();
      await wait(page, 1500);
    },
    async play(page) {
      const m = await page.locator('.recon-map').boundingBox();
      const path = [[0.2, 0.3], [0.45, 0.25], [0.7, 0.3], [0.85, 0.35], [0.6, 0.6], [0.45, 0.85], [0.25, 0.75]];
      for (const [fx, fy] of path) {
        await page.mouse.move(m.x + m.width * fx, m.y + m.height * fy, { steps: 22 });
        await wait(page, 380);
      }
      await page.mouse.move(m.x + m.width + 60, m.y + m.height / 2, { steps: 10 });
      await wait(page, 500);
    },
  },
};

scenes.archive = {
  stage: '#archive',
  width: 780,
  async play(page) {
    // A card turns under the pointer, a lens moves the strip, a hand throws it back, and
    // the splitter gives when it is pulled past its limit.
    const card = await page.locator('#ops-strip article').first().boundingBox();
    await page.mouse.move(card.x + 20, card.y + card.height - 20, { steps: 10 });
    await page.mouse.move(card.x + card.width - 30, card.y + 30, { steps: 34 });
    await page.mouse.move(card.x + 40, card.y + 50, { steps: 26 });
    await press(page, '#strip-next');
    await wait(page, 900);
    await press(page, '#strip-next');
    await wait(page, 1000);
    const strip = await page.locator('#ops-strip').boundingBox();
    const y = strip.y + 40;
    await page.mouse.move(strip.x + strip.width * 0.2, y, { steps: 8 });
    await page.mouse.down();
    await page.mouse.move(strip.x + strip.width * 0.95, y, { steps: 26 });
    await page.mouse.up();
    await wait(page, 900);
    const bar = await page.locator('#archive [split] > hr').boundingBox();
    const by = bar.y + bar.height / 2;
    await page.mouse.move(bar.x + bar.width / 2, by, { steps: 10 });
    await page.mouse.down();
    await page.mouse.move(bar.x - 170, by, { steps: 26 });
    await wait(page, 250);
    await page.mouse.up();
    await wait(page, 1300);
  },
};

scenes.comms = {
  stage: '#comms',
  width: 780,
  async play(page) {
    await press(page, '#decrypt');
    await wait(page, 2200);
    await press(page, '#ping');
    await wait(page, 2200);
    await press(page, '#breach');
    await wait(page, 2400);
  },
};

const only = process.argv.slice(2);
const chosen = Object.entries(scenes).filter(([name]) => !only.length || only.includes(name));
mkdirSync(OUT, { recursive: true });
const social = !only.length || only.includes('social');
const encodes = []; // after the last scene: they would slow the filming
const { server, url } = await startServer();
if (social) {
  const plain = await launch({});
  try {
    const page = await plain.newPage({ viewport: { width: 1280, height: 640 } });
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    await page.evaluate(() => document.querySelector('#loadout').ready);
    await wait(page, 1500);
    await page.locator('input[name=callsign]').fill('Nightjar');
    // The whole panel, with the same room above and below.
    await page.evaluate(() => document.querySelector('#loadout').scrollIntoView({ block: 'center', behavior: 'instant' }));
    await press(page, 'label:has(input[value=Medic])');
    await wait(page, 1500);
    await page.screenshot({ path: join(root, 'public/social-preview.png') });
    console.log('social');
  } finally { await plain.close(); }
}
// A real scale of the browser: with Playwright's emulated one, the frames come at 1x.
process.env.CHROME_ARGS = `${process.env.CHROME_ARGS ?? ''} --force-device-scale-factor=${SCALE} --window-size=${VIEW.width},${VIEW.height} --hide-scrollbars`;
const browser = await launch({});
try {
  for (const [name, scene] of chosen) {
    const dir = mkdtempSync(join(tmpdir(), 'domloom-media-'));
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForSelector('#demo-loader', { state: 'detached' });
    const stage = page.locator(scene.stage);
    await stage.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.evaluate((sel) => document.querySelector(sel).ready, scene.stage);
    await wait(page, 1600);
    await scene.before?.(page);
    await page.mouse.move(4, 4);
    await wait(page, 400);
    const box = await stage.boundingBox();
    const cdp = await context.newCDPSession(page);
    const frames = []; // { file, at }: Chrome sends one only when the picture changes
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
      writeFileSync(file, Buffer.from(data, 'base64'));
      frames.push({ file, at: metadata.timestamp });
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: VIEW.width * SCALE, maxHeight: VIEW.height * SCALE });
    let start = Date.now() / 1000;
    await scene.play(page, () => { start = Date.now() / 1000; });
    const end = Date.now() / 1000;
    await cdp.send('Page.stopScreencast');
    await context.close();
    const first = Math.max(0, frames.findLastIndex((f) => f.at <= start));
    const kept = frames.slice(first);
    const lines = kept.map((f, i) => {
      const from = Math.max(f.at, start);
      return `file '${f.file}'\nduration ${Math.max(0.001, (kept[i + 1]?.at ?? end) - from).toFixed(4)}`;
    });
    const list = join(dir, 'frames.txt');
    writeFileSync(list, `${lines.join('\n')}\nfile '${kept.at(-1).file}'\n`);
    const crop = [box.width, box.height, box.x, box.y].map((v) => Math.round(v * SCALE) & ~1).join(':');
    const out = join(OUT, `${name}.webp`);
    encodes.push(async () => {
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
        '-vf', `crop=${crop},fps=${FPS},scale=${scene.width}:-1:flags=lanczos`,
        '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', '84', '-compression_level', '4', '-loop', '0', out]);
      console.log(`${name}: ${(end - start).toFixed(1)} s, ${kept.length} frames, ${(statSync(out).size / 1e6).toFixed(2)} MB`);
      rmSync(dir, { recursive: true, force: true });
    });
  }
} finally {
  await browser.close();
  await server.close();
}
await Promise.all(encodes.map((encode) => encode()));
