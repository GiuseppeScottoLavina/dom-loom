// The app that skills/domloom/starter gives to copy: each of its moments works and is drawn, on
// Chrome's own HTML-in-Canvas and on the polyfill, and the page works the same without motion.
// Then the recipes of SKILL.md, pasted in one page as they are written there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, root, startServer } from './harness.mjs';

const every = ['native', 'polyfill', 'reduced'];
const paths = every.filter((path) => !every.some((p) => process.argv.includes(`--${p}`)) || process.argv.includes(`--${path}`));
const { server, url } = await startServer();
let failed = 0;

async function run(path) {
  const browser = await launch({ polyfill: path === 'polyfill' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: path === 'reduced' ? 'reduce' : 'no-preference' });
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) problems.push(message.text()); });
  const drawn = path !== 'reduced';
  const check = async (name, body) => {
    const start = Date.now();
    try {
      await body();
      console.log(`  ok   ${path}: ${name} (${Date.now() - start} ms)`);
    } catch (error) {
      failed++;
      console.log(`  FAIL ${path}: ${name}: ${error.message.split('\n').slice(0, 4).join(' ')}`);
    }
  };
  const settled = async () => {
    await page.evaluate(() => Promise.all([...document.querySelectorAll('loom-stage')].map((stage) => stage.atRest?.())));
    await page.waitForTimeout(80);
  };
  // The colour of the page at a point, in each of some screenshots.
  const colours = (shots, [x, y]) => page.evaluate(async ([all, px, py]) => {
    const found = [];
    for (const data of all) {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      found.push([...context.getImageData(px, py, 1, 1).data].slice(0, 3));
    }
    return found;
  }, [shots.map((shot) => shot.toString('base64')), x, y]);
  const names = () => page.locator('.part-name').allTextContents();
  const total = () => page.locator('.total strong').textContent();
  const layers = () => page.locator('[vessel] > i').count();

  await check('every stage starts on the GPU and the ring fills', async () => {
    await page.goto(`${url}skills/domloom/starter/index.html`);
    await page.waitForFunction(() => [...document.querySelectorAll('.panel, .hero')].every((stage) => stage.dataset.renderer === 'webgpu'), null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('[vessel] > i').length === 3);
    assert.equal(await total(), '320');
    await settled();
  });

  // At 1x a trace this small is not drawn at all.
  await check('on a dense screen the round corners of a panel are clean', async () => {
    const phone = await browser.newPage({ viewport: { width: 411, height: 770 }, deviceScaleFactor: 3, reducedMotion: path === 'reduced' ? 'reduce' : 'no-preference' });
    await phone.goto(`${url}skills/domloom/starter/index.html`);
    await phone.waitForFunction((gpu) => [...document.querySelectorAll('.panel')].every((stage) => !gpu || stage.dataset.renderer === 'webgpu'), drawn, { timeout: 30000 });
    await phone.evaluate(() => Promise.all([...document.querySelectorAll('.panel')].map((stage) => stage.atRest?.())));
    await phone.waitForTimeout(300);
    const [x, y] = await phone.evaluate(() => { const r = document.querySelector('.panel').getBoundingClientRect(); return [r.x * 3, r.y * 3].map(Math.round); });
    const shot = await phone.screenshot();
    const [around] = await colours([shot], [x - 9, y - 9]);
    const [tip] = await colours([shot], [x, y]);
    assert.ok(tip.every((v, i) => Math.abs(v - around[i]) < 6), `the tip of the corner is ${tip}, the page ${around}`);
    await phone.close();
  });

  await check('an amount changes the total and the shares', async () => {
    await page.locator('.parts li').first().getByRole('button', { name: '+5' }).click();
    await page.waitForFunction(() => document.querySelector('.total strong').textContent === '325');
    assert.equal(await page.locator('.share').first().textContent(), '57%');
    await settled();
  });

  await check('a new part flies from the window to its row', async () => {
    await page.locator('.add').click();
    await settled(); // the flight leaves from a window that is drawn: nobody types in its first instant
    await page.locator('#window input[name=name]').fill('<b>Kenya</b>');
    // A flight goes over the page on a canvas of its own, which stays there clear when nothing flies.
    if (drawn) await page.evaluate(() => {
      window.__flights = 0;
      new MutationObserver(() => { window.__flights += document.querySelectorAll('[data-loom-sky=open]').length; }).observe(document.body, { childList: true, subtree: true, attributeFilter: ['data-loom-sky'] });
    });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#window').open);
    assert.deepEqual(await names(), ['Ethiopia Guji', 'Brazil Cerrado', 'Sumatra Mandheling', '<b>Kenya</b>'], 'typed text stays text');
    assert.equal(await total(), '375');
    assert.equal(await layers(), 4);
    assert.ok(await page.getByRole('button', { name: 'Remove Ethiopia Guji', exact: true }).count(), 'the ✕ is named after its part');
    await settled();
    assert.ok(await page.locator('.parts li').last().isVisible());
    if (drawn) assert.ok(await page.evaluate(() => window.__flights) > 0, 'the flight was drawn');
  });

  await check('a part breaks into shards and comes back with Undo', async () => {
    await page.locator('.parts li').nth(1).locator('.loom-remove').click();
    await page.waitForFunction(() => document.querySelector('.total strong').textContent === '280');
    await page.waitForFunction(() => document.querySelectorAll('.parts li').length === 3);
    await page.locator('#notices button', { hasText: 'Undo' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.parts li').length === 4);
    assert.deepEqual((await names())[1], 'Brazil Cerrado', 'it is back in its place');
    assert.equal(await total(), '375');
    await settled();
  });

  await check('saving turns the icon into a check and says so', async () => {
    await page.locator('.save').click();
    // A light runs from the button to the title.
    if (drawn) await page.waitForSelector('[data-loom-sky=open]', { state: 'attached', timeout: 1000 });
    await page.waitForFunction(() => document.querySelector('.save path').getAttribute('d').startsWith('M1 13'));
    await page.locator('#notices li', { hasText: 'Sunday filter is on the shelf.' }).waitFor();
    await settled();
  });

  await check('the page turns, and a card opens with its title', async () => {
    // The field of an amount is a faint light over its panel: while the page turns too. This one
    // turn is slow, or on a busy computer the pictures are of the crest or of the new page.
    const pace = (times) => page.evaluate((k) => { document.querySelector('#pages').skin.transition.ms *= k; }, times);
    if (drawn) await pace(6);
    const at = await page.locator('.amount input').first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x + 6), Math.round(r.y + r.height / 2)]; });
    const shots = [await page.screenshot()];
    await page.locator('.topbar nav a').nth(1).click();
    if (drawn) for (let i = 0; i < 2; i++) shots.push(await page.screenshot());
    if (drawn) await pace(1 / 6);
    const [rest, ...turning] = await colours(shots, at);
    for (const colour of turning) assert.ok(colour.every((c, i) => Math.abs(c - rest[i]) < 12), `the field is ${rest} at rest and ${colour} in the turn`);
    await page.locator('h1', { hasText: 'Saved blends' }).waitFor();
    await settled();
    assert.equal(await page.locator('.card').count(), 3);
    assert.equal(await page.locator('.topbar nav a[aria-current]').textContent(), 'Shelf');
    const turn = drawn ? page.evaluate(() => new Promise((resolve) => {
      const look = () => (document.querySelector('#pages').dataset.renderer === 'webgpu' ? resolve(true) : requestAnimationFrame(look));
      look();
      setTimeout(resolve, 3000, false);
    })) : true;
    await page.locator('.card', { hasText: 'Morning espresso' }).click();
    await page.locator('h1', { hasText: 'Morning espresso' }).waitFor();
    assert.ok(await turn, 'the page stage drew the turn');
    await settled();
    assert.equal(await total(), '400');
  });

  await check('a new thing starts empty and its first part fills it', async () => {
    await page.goBack();
    await page.locator('.create').waitFor();
    await settled();
    await page.locator('.create').click();
    await page.locator('#window input[name=name]').fill('Night shift');
    await page.keyboard.press('Enter');
    await page.locator('h1', { hasText: 'Night shift' }).waitFor();
    await settled();
    assert.ok(await page.locator('.empty').isVisible());
    await page.locator('.add').click();
    await page.locator('#window input[name=name]').fill('Peru');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.total strong').textContent === '50');
    assert.ok(await page.locator('.empty').isHidden());
    await settled();
  });

  await check('what was saved is there after a reload', async () => {
    await page.reload();
    await page.locator('h1', { hasText: 'Sunday filter' }).waitFor();
    assert.deepEqual(await names(), ['Ethiopia Guji', 'Brazil Cerrado', 'Sumatra Mandheling', '<b>Kenya</b>']);
    assert.equal(await total(), '375');
  });

  await check('on a phone nothing sticks out and controls are 44 px', async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    await settled();
    const found = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll('#view button, .topbar nav a')].filter((el) => el.checkVisibility()).map((el) => [el.textContent.trim(), el.offsetWidth, el.offsetHeight]).filter(([, w, h]) => w < 44 || h < 44),
    }));
    assert.deepEqual(found, { over: 0, small: [] });
  });

  await check('a word or a list left out of content.js does not stop it', async () => {
    await page.evaluate(() => localStorage.clear());
    await page.route('**/starter/content.js*', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/^  (remove|saved): .*$/gm, '').replace(/^  (suggestions|shelfStart): \[[\s\S]*?\],$/gm, '');
      assert.ok(!/remove:|saved: '|suggestions|shelfStart/.test(body), 'they are left out');
      await route.fulfill({ response, body });
    });
    await page.goto(`${url}skills/domloom/starter/index.html`);
    await page.locator('.parts li').nth(2).waitFor();
    await settled();
    await page.locator('.add').click();
    await settled();
    await page.locator('#window input[name=name]').fill('Peru');
    await page.keyboard.press('Enter');
    await page.locator('.parts li').nth(3).waitFor();
    await page.locator('.save').click();
    await page.locator('#notices li', { hasText: 'Sunday filter' }).waitFor();
  });

  await check('nothing was logged', async () => assert.deepEqual(problems, []));
  await browser.close();
}

// The recipes: { '1': { html: [...], css: [...], js: [...] }, … }
const skill = readFileSync(`${root}skills/domloom/SKILL.md`, 'utf8');
const recipes = Object.fromEntries([...skill.matchAll(/^### (\d+)\. .*\n([\s\S]*?)(?=^##)/gm)].map(([, n, text]) => {
  const blocks = { html: [], css: [], js: [] };
  for (const [, lang, code] of text.matchAll(/^```(\w+)\n([\s\S]*?)^```/gm)) blocks[lang].push(code);
  return [n, blocks];
}));

async function runRecipes(path) {
  const browser = await launch({ polyfill: path === 'polyfill' });
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  const markup = (n) => recipes[n].html.join('\n');
  const code = (n) => JSON.stringify(recipes[n].js.join('\n'));
  const theme = skill.match(/^### Colours[\s\S]*?```css\n([\s\S]*?)```/m)[1];
  await page.route('**/recipes.html', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en" boot="none" fps="60"><link rel="icon" href="data:,">
    <link rel="stylesheet" href="/src/loom.css"><style>body { margin: 0; background: #12140f; color: #f1eee2; } .dot { display: inline-block; width: 14px; height: 14px; border-radius: 50%; background: #f0b45c; }
    .cover { padding: 60px 20px; background: repeating-linear-gradient(60deg, #1b1e17 0 20px, #3a4033 21px); } ${theme} ${recipes[4].css.join('')}</style>
    <script type="module">
      import '/src/index.js'; import '/src/components/organic.js';
      import { flare } from '/src/components/material.js'; import { transfer } from '/src/components/transport.js';
      import { trail } from '/src/components/trail.js'; import { glint } from '/src/components/glint.js'; import { splash } from '/src/components/splash.js';
      Object.assign(window, { flare, transfer, trail, glint, splash });
      window.recipe = (code, names, ...values) => new Function(...names, code)(...values);
      window.started = true;
    </script>
    <body>${markup(6)}
    ${markup(1).replace('…', () => `${markup(10)}
      <loom-stage id="box"><section>${markup(4)}${markup(5)}
        <ul id="list">${markup(3)}<li removable="row" exit="shatter" data-id="8">Apples</li><li removable="row" exit="shatter" data-id="9">Rye bread</li></ul>
        <p id="from"><i class="dot"></i></p>${markup(9)}</section></loom-stage>`)}
    ${markup(7)}</body></html>` }));
  const check = async (name, body) => {
    try {
      await body();
      console.log(`  ok   ${path}, recipes: ${name}`);
    } catch (error) {
      failed++;
      console.log(`  FAIL ${path}, recipes: ${name}: ${error.message.split('\n').slice(0, 4).join(' ')}`);
    }
  };
  const settled = () => page.evaluate(() => document.querySelector('#box').atRest());
  const texts = () => page.locator('#list li').evaluateAll((rows) => rows.map((row) => row.firstChild.textContent.trim()));

  await check('every one is there, and the page starts', async () => {
    assert.deepEqual(Object.keys(recipes), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
    await page.goto(`${url}recipes.html`);
    await page.waitForFunction(() => window.started && ['#box', 'loom-stage[fps]'].every((s) => document.querySelector(s).dataset.renderer === 'webgpu'), null, { timeout: 30000 });
    await settled();
  });
  await check('4, the ring gets its layers', async () => {
    await page.evaluate(`recipe(${code(4)} + '; return pour;', [])([{ id: 'a', share: 60, colour: '#f0b45c' }, { id: 'b', share: 40, colour: '#3fa796' }])`);
    assert.equal(await page.locator('[vessel] > i').count(), 2);
    await settled();
  });
  await check('2, an item flies to its row', async () => {
    assert.equal(await page.evaluate(`(() => {
      const row = document.createElement('li'); row.setAttribute('removable', 'row'); row.dataset.id = 10; row.innerHTML = 'Miso <i class="dot"></i>';
      return recipe(${code(2)}.replace('transfer(', 'return transfer('), ['list', 'row', 'mark'], document.querySelector('#list'), row, document.querySelector('#from .dot'));
    })()`), true, 'the flight lands');
    await settled();
  });
  await check('8, the rows are sorted and filtered', async () => {
    const [sort, filter] = recipes[8].js[0].split(/(?<=\/\/ sort\n)/);
    await page.evaluate(`recipe(${JSON.stringify(sort)}.replace(/^stage/m, 'return stage'), ['list'], document.querySelector('#list'))`);
    assert.deepEqual(await texts(), ['Apples', 'Miso', 'Oat milk', 'Rye bread']);
    await settled();
    await page.evaluate(`recipe(${JSON.stringify(filter)}.replace(/^stage/m, 'return stage'), ['list', 'stage', 'found'], document.querySelector('#list'), document.querySelector('#box'), [...document.querySelectorAll('#list li')].slice(1))`);
    assert.deepEqual(await texts(), ['Miso', 'Oat milk', 'Rye bread']);
    await settled();
  });
  await check('3, a row that is removed leaves by itself', async () => {
    await page.evaluate(`window.gone = []; recipe(${code(3)}, ['list', 'removeFromData'], document.querySelector('#list'), (id) => gone.push(id))`);
    await page.locator('#list li', { hasText: 'Oat milk' }).locator('.loom-remove').click();
    await page.waitForFunction(() => document.querySelectorAll('#list li').length === 2);
    assert.deepEqual(await page.evaluate(() => window.gone), ['7']);
    await settled();
  });
  await check('5, the icon becomes a check', async () => {
    await page.evaluate(`recipe(${code(5)}, [])`);
    await page.waitForFunction(() => document.querySelector('#save path').getAttribute('d').startsWith('M1 13'));
    await settled();
  });
  await check('11, a light runs to the number, and a large one falls in the water', async () => {
    assert.equal(await page.evaluate(`(() => {
      const [save, number] = ['#save', '.total strong'].map((s) => document.querySelector(s));
      return recipe(${code(11)}.replace('trail(', 'return trail(').replace('  if (landed)', '  window.lit = landed; if (landed)'), ['from', 'to', 'text'], save, number, '1250').then(() => window.lit);
    })()`), true, 'it lands');
    assert.equal(await page.locator('.total strong').textContent(), '1250');
    const large = skill.match(/^### 11[\s\S]*?`(trail\(save[^`]*)`/m)[1];
    await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await page.evaluate(`recipe(${JSON.stringify(large)}.replace('trail(', 'return trail(').replace('if (landed) splash', 'return landed && splash'), ['save', 'title', 'cover'], document.querySelector('#save'), document.querySelector('.cover h1'), document.querySelector('.cover'))`), true, 'and the water is calm again');
    await settled();
  });
  await check('7, the window opens and the notice shows', async () => {
    await page.evaluate(`recipe(${code(7)}, [])`);
    await page.locator('#window input').fill('Tofu');
    await page.locator('#notices li', { hasText: 'Saved.' }).waitFor({ state: 'attached' });
    await page.evaluate(() => document.querySelector('#window loom-stage').atRest()); // it is a line of light at first
    await page.locator('#window button').click();
    await page.waitForFunction(() => !document.querySelector('#window').open);
  });
  await check('1, the page turns', async () => {
    assert.equal(await page.evaluate(`recipe(${code(1)} + '; return goTo;', [])('stats', '<h1>Stats</h1>')`), true);
    assert.equal(await page.locator('#view h1').textContent(), 'Stats');
  });
  await check('no error', async () => assert.deepEqual(problems, []));
  await browser.close();
}

for (const path of paths) await run(path);
for (const path of paths) if (path !== 'reduced') await runRecipes(path);
await server.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
