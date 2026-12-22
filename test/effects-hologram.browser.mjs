// Hologram on the demo's Intel map (Ops): opening the tab projects the plan. The projection waits
// for the tab's cut; the labels' plane (white, grey and the red drone route) comes in last and
// high, then everything lands, and the map is the page again, at rest. Every time the tab opens.
// With reduced motion nothing is projected.
//   node test/effects-hologram.browser.mjs            both paths
//   node test/effects-hologram.browser.mjs --native   only Chrome's own HTML-in-Canvas
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function open(browser, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference', ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#demo-loader', { state: 'detached' });
  await page.evaluate(() => document.querySelector('#ops').scrollIntoView({ block: 'center' }));
  await page.evaluate(() => document.querySelector('#ops').ready);
  await page.waitForTimeout(1500);
  return { page, errors };
}

/** The map on screen: its red pixels (the drone route and its labels) and its RGB. */
const shot = async (page) => {
  const clip = await page.evaluate(() => {
    const r = document.querySelector('.recon-map').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const png = await page.screenshot({ clip });
  return page.evaluate(async ([data, w, h]) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const ctx = new OffscreenCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 120) red++;
    return { red, rgb: [...d].filter((_, i) => i % 4 !== 3) };
  }, [png.toString('base64'), Math.round(clip.width), Math.round(clip.height)]);
};
const diff = (a, b) => a.rgb.reduce((sum, v, i) => sum + Math.abs(v - b.rgb[i]), 0) / a.rgb.length;
const projections = (page) => page.evaluate(() => document.querySelector('#ops').behavior('materials').projections.map((h) => h.t));
const settled = (page) => page.waitForFunction(() => !document.querySelector('#ops').behavior('materials').projections.length, null, { timeout: 5000 });

async function projection(browser, path) {
  const { page, errors } = await open(browser);
  // The same map, never projected: what the projection must end on.
  const plain = await open(browser);
  try {
    await plain.page.evaluate(() => {
      document.querySelector('.recon-map').removeAttribute('hologram');
      document.querySelector('#tab-intel').click();
    });
    await plain.page.waitForTimeout(1500);
    const flat = await shot(plain.page);

    await page.evaluate(() => document.querySelector('#tab-intel').click());
    // Under the tab's cut the projection waits.
    const held = await (await page.waitForFunction(() => {
      const stage = document.querySelector('#ops');
      const h = stage.behavior('materials').projections[0];
      return h && { cut: stage._transitioning, t: h.t };
    })).jsonValue();
    assert.deepEqual(held, { cut: true, t: 0 }, 'the projection waits for the cut');
    // Early on, the labels' plane has barely come in.
    await page.waitForFunction(() => document.querySelector('#ops').behavior('materials').projections[0]?.t > .12);
    const early = await shot(page);
    assert.ok(early.red < flat.red * .5, `the labels come in last: ${early.red} red pixels against ${flat.red}`);
    assert.ok(diff(early, flat) > 4, `the plan is not yet in place: ${diff(early, flat)}`);
    await settled(page);
    await page.waitForTimeout(150);
    const end = await shot(page);
    assert.ok(diff(end, flat) < 1, `it lands on the page as it is: ${diff(end, flat)}`);
    const idle = await page.evaluate(async () => {
      const canvas = document.querySelector('#ops canvas');
      let n = 0;
      const count = () => n++;
      canvas.addEventListener('effectframe', count);
      await new Promise((resolve) => setTimeout(resolve, 500));
      canvas.removeEventListener('effectframe', count);
      return n;
    });
    assert.equal(idle, 0, 'no frames at rest');
    // A mark takes its click once the plan has landed.
    await page.click('.recon-map .mark >> nth=0');
    await page.waitForFunction(() => document.querySelector('#recon-brief').textContent.includes('Relay dish'));
    // Every time the tab opens.
    await page.click('#tab-vitals');
    await page.waitForTimeout(700);
    assert.deepEqual(await projections(page), []);
    await page.click('#tab-intel');
    await page.waitForFunction(() => document.querySelector('#ops').behavior('materials').projections.length === 1);
    await settled(page);
    assert.deepEqual([...errors, ...plain.errors], []);
    console.log('ok', path, 'projection', early.red, 'red early against', flat.red, 'landed', diff(end, flat).toFixed(2));
  } finally {
    await page.close();
    await plain.page.close();
  }
}

async function reduced(browser, path) {
  const { page, errors } = await open(browser, { reducedMotion: 'reduce' });
  try {
    await page.evaluate(() => document.querySelector('#tab-intel').click());
    await page.waitForTimeout(200);
    assert.deepEqual(await projections(page), [], 'with reduced motion nothing is projected');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'reduced');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  for (const path of process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']) {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await projection(browser, path);
      await reduced(browser, path);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
