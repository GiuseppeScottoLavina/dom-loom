// Tilted cards on the demo's Archive strip. The pointer leaving a card lets it settle flat
// once: no swing past flat, no frame where it stops being drawn and comes back. A card cut by
// the strip shows only inside it. When the strip scrolls under a still pointer, the card
// under the pointer is the one that turns.
//   node test/tilt.browser.mjs            both paths
//   node test/tilt.browser.mjs --native   only Chrome's own HTML-in-Canvas
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function open(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#demo-loader', { state: 'detached' });
  await page.evaluate(() => document.querySelector('#archive').scrollIntoView({ block: 'center' }));
  await page.evaluate(() => document.querySelector('#archive').ready);
  await page.waitForTimeout(1200);
  // What the stage draws for its cards, frame by frame.
  await page.evaluate(() => {
    const stage = document.querySelector('#archive');
    const draw = stage.draw.bind(stage);
    let frame = [];
    window.tilts = [];
    stage.draw = (name, scene, state) => {
      if (name === 'tilt') frame.push({ card: state.el.querySelector('h3').id, rotX: state.rotX, rotY: state.rotY, lift: state.lift, glow: state.glow, clip: state.clip });
      return draw(name, scene, state);
    };
    const tick = () => { window.tilts.push(frame); frame = []; requestAnimationFrame(tick); };
    // The last frame drawn: at rest the stage draws none, and its picture stays as it was.
    window.lastTilts = () => window.tilts.findLast((f) => f.length) ?? [];
    requestAnimationFrame(tick);
  });
  const cards = await page.evaluate(() => [...document.querySelectorAll('#ops-strip article')].map((a) => {
    const r = a.getBoundingClientRect();
    return { id: a.querySelector('h3').id, x: r.x, y: r.y, w: r.width, h: r.height };
  }));
  const strip = await page.evaluate(() => { const r = document.querySelector('#ops-strip').getBoundingClientRect(); return { x: r.x, right: r.right }; });
  return { page, errors, cards, strip };
}

async function hoverCard(page, card, x) {
  await page.mouse.move(x, card.y + card.h + 100);
  for (let i = 0; i <= 8; i++) {
    await page.mouse.move(x, card.y + card.h * (1 - i * 0.08));
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(700);
}

async function leaving(browser, path) {
  const { page, errors, cards } = await open(browser);
  try {
    const card = cards[1];
    await hoverCard(page, card, card.x + card.w * 0.75);
    await page.evaluate(() => { window.tilts.length = 0; });
    await page.mouse.move(card.x + card.w * 0.75, card.y + card.h + 120, { steps: 3 });
    await page.waitForTimeout(1500);
    // From the frame the pointer is off the card: its glare starts to fade.
    const all = await page.evaluate(() => window.tilts.map((f) => f[0] ?? null));
    const off = all.findIndex((f) => f && f.glow < 0.999);
    assert.ok(off >= 0, 'the glare fades once the pointer is off');
    const frames = all.slice(Math.max(0, off - 1));
    const drawn = frames.map(Boolean);
    const first = drawn.indexOf(true);
    const last = drawn.lastIndexOf(true);
    assert.ok(first >= 0 && last > first + 10, 'the card settles over several frames');
    assert.ok(drawn.slice(first, last + 1).every(Boolean), `drawn without a gap until it rests: ${drawn.map(Number).join('')}`);
    const shown = frames.filter(Boolean);
    for (let i = 1; i < shown.length; i++) {
      const [a, b] = [shown[i - 1], shown[i]];
      assert.ok(Math.sign(a.rotX) * b.rotX >= -1e-9 && Math.sign(a.rotY) * b.rotY >= -1e-9, `no swing past flat (frame ${i}: ${a.rotX}, ${a.rotY} -> ${b.rotX}, ${b.rotY})`);
      assert.ok(Math.abs(b.rotX) <= Math.abs(a.rotX) + 1e-9 && Math.abs(b.rotY) <= Math.abs(a.rotY) + 1e-9, `the angles only shrink (frame ${i})`);
      assert.ok(b.lift >= 1 - 1e-9 && b.lift <= a.lift + 1e-9, `the lift only falls, to 1 (frame ${i}: ${b.lift})`);
      assert.ok(b.glow <= a.glow + 1e-9, `the glare only fades (frame ${i})`);
    }
    assert.ok(shown.at(-1).glow < 0.01, `the glare has faded when the card stops being drawn: ${shown.at(-1).glow}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'leaving', shown.length, 'frames');
  } finally { await page.close(); }
}

async function cut(browser, path) {
  const { page, errors, cards, strip } = await open(browser);
  try {
    // The card the strip's right edge cuts, the pointer on its visible part.
    const card = cards.find((c) => c.x < strip.right && c.x + c.w > strip.right);
    assert.ok(card, 'a card is cut by the strip');
    const x = (card.x + strip.right) / 2;
    await hoverCard(page, card, x);
    const now = await page.evaluate(() => window.lastTilts()[0]);
    assert.equal(now?.card, card.id);
    const canvas = await page.evaluate(() => { const r = document.querySelector('#archive canvas').getBoundingClientRect(); return r.x; });
    assert.ok(Math.abs(now.clip[1] + canvas - strip.right) < 1.5, `the card shows up to the strip's edge: ${now.clip}`);
    // Beyond the edge, the page as it is at rest: a band right of the strip, above the lens.
    const band = { x: Math.round(strip.right + 2), y: Math.round(card.y + 4), width: 10, height: 40 };
    const lit = await page.screenshot({ clip: band });
    await page.mouse.move(x, card.y + card.h + 160);
    await page.waitForTimeout(1200);
    const rest = await page.screenshot({ clip: band });
    const diff = await page.evaluate(async ([a, b]) => {
      const read = async (data) => {
        const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
        const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height).data;
      };
      const [pa, pb] = [await read(a), await read(b)];
      let worst = 0;
      for (let i = 0; i < pa.length; i += 4) worst = Math.max(worst, Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]));
      return worst;
    }, [lit.toString('base64'), rest.toString('base64')]);
    assert.ok(diff <= 12, `nothing of the turned card beyond the strip's edge: ${diff}`);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'cut', diff);
  } finally { await page.close(); }
}

async function scrolled(browser, path) {
  const { page, errors, cards, strip } = await open(browser);
  try {
    const card = cards[1];
    const x = card.x + card.w * 0.6;
    await hoverCard(page, card, x);
    // The strip moves a slide under the still pointer.
    await page.evaluate(() => document.querySelector('#ops-strip').scrollBy({ left: 212, behavior: 'smooth' }));
    await page.waitForTimeout(1500);
    const under = await page.evaluate((x) => [...document.querySelectorAll('#ops-strip article')]
      .find((a) => { const r = a.getBoundingClientRect(); return x >= r.left && x < r.right; })?.querySelector('h3').id, x);
    const turned = await page.evaluate(() => window.lastTilts().filter((t) => t.glow > 0.5).map((t) => t.card));
    assert.notEqual(under, card.id, 'another card is under the pointer');
    assert.deepEqual(turned, [under], 'the card under the pointer turns, and only it');
    assert.ok(strip.x < x, 'the pointer is over the strip');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'scrolled', card.id, '->', under);
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await leaving(browser, path);
      await cut(browser, path);
      await scrolled(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
