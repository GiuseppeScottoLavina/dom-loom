// keystroke="glitch": each character typed tears where it stands and settles. No error look
// or sound, valid or not; nothing left to draw at rest; off with reduced motion.
//   node test/effects-keystroke.browser.mjs            both paths
//   node test/effects-keystroke.browser.mjs --native   only the native path
import assert from 'node:assert/strict';
import { launch, startServer } from './harness.mjs';

async function open(browser, reducedMotion = 'no-preference') {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#demo-loader', { state: 'detached' });
  // The loader goes after 2.5 s in any case: on a busy machine the GPU may not draw the panel yet.
  assert.equal(await page.evaluate(() => document.querySelector('#loadout').ready), 'webgpu');
  await page.evaluate(() => {
    const stage = document.querySelector('#loadout');
    const { draw, play } = stage;
    window.seen = { marks: [], glitches: 0, sounds: [] };
    stage.draw = function (name, scene, state) {
      if (name === 'keystroke') window.seen.marks.push(state.marks.map((m) => ({ ...m, x: m.x - state.rect[0] })));
      if (name === 'field' && state.glitch < 520) window.seen.glitches++;
      return draw.call(this, name, scene, state);
    };
    stage.play = function (name, ...rest) { window.seen.sounds.push(name); return play.call(this, name, ...rest); };
  });
  return { page, errors };
}
const left = (page) => page.evaluate(() => [...document.querySelector('#loadout').behavior('fields').states.values()].reduce((n, s) => n + s.marks.length, 0));

async function letters(browser, path) {
  const { page, errors } = await open(browser);
  try {
    const field = page.locator('[name=callsign]');
    await field.click();
    // One letter is not a valid callsign yet: it still is not an error.
    for (const [text, align] of [['Nig', 'left'], ['h', 'center'], ['t', 'right']]) {
      await field.evaluate((el, a) => { el.style.textAlign = a; window.seen.marks = []; }, align);
      await page.keyboard.type(text, { delay: 30 });
      await page.waitForFunction(() => window.seen.marks.length);
      const [mark, real] = await field.evaluate((el) => {
        // The same text laid out in the page, to measure its last letter.
        const cs = getComputedStyle(el);
        const span = document.createElement('span');
        Object.assign(span.style, { position: 'fixed', whiteSpace: 'pre', font: cs.font, letterSpacing: cs.letterSpacing });
        span.textContent = el.value;
        document.body.append(span);
        const whole = span.getBoundingClientRect().width;
        span.textContent = el.value.slice(0, -1);
        const before = span.getBoundingClientRect().width;
        span.remove();
        const pad = parseFloat(cs.paddingLeft);
        const free = el.clientWidth - 2 * pad - whole;
        return [window.seen.marks.at(-1).at(-1), { x: pad + before + free * { left: 0, center: 0.5, right: 1 }[cs.textAlign], width: whole - before }];
      });
      assert.ok(Math.abs(mark.x - real.x) < 2 && Math.abs(mark.width - real.width) < 2, `${align}: ${JSON.stringify({ mark, real })}`);
    }
    const seen = await page.evaluate(() => window.seen);
    assert.equal(seen.glitches, 0, 'not the invalid glitch');
    assert.ok(!seen.sounds.includes('error'), 'no error sound');
    // An email field does not tell its caret; deleting tears too.
    await field.evaluate((el) => { el.type = 'email'; window.seen.marks = []; });
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => window.seen.marks.length);
    await page.waitForTimeout(700);
    assert.equal(await left(page), 0, 'nothing is left once the letters settle');
    // Without the attribute a field only pulses.
    await field.evaluate((el) => { el.removeAttribute('keystroke'); window.seen.marks = []; });
    await page.keyboard.type('a');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.seen.marks.length), 0);
    assert.deepEqual(errors, []);
    console.log('ok', path, 'letters');
  } finally { await page.close(); }
}

async function reduced(browser, path) {
  const { page, errors } = await open(browser, 'reduce');
  try {
    await page.click('[name=callsign]');
    await page.keyboard.type('Night', { delay: 20 });
    assert.equal(await left(page), 0);
    assert.equal(await page.evaluate(() => window.seen.marks.length), 0, 'nothing tears with reduced motion');
    assert.deepEqual(errors, []);
    console.log('ok', path, 'reduced');
  } finally { await page.close(); }
}

const { server, url } = await startServer();
try {
  await Promise.all((process.argv.includes('--native') ? ['native'] : ['native', 'polyfill']).map(async (path) => {
    const browser = await launch({ polyfill: path === 'polyfill' });
    try {
      await letters(browser, path);
      await reduced(browser, path);
    } finally { await browser.close(); }
  }));
} finally { await server.close(); }
