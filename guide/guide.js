// The guide: every page loads DomLoom in full, marks the section being read, copies the code
// and runs each example's script. The page itself, examples and code included, is written by
// scripts/guide-page.mjs: it shows whole before this module runs. Its styles are linked from
// the page (guide.css), never imported here: a style that a script brings comes after the
// first paint.
import * as loom from '../src/index.js';
import { glideLinks } from './glide.js';

/* ---------------------------------------------------------------- navigation */
// The section being read, marked in the list beside the text and in the menu.
const headings = [...document.querySelectorAll('main h2[id]')];
let reading;
// The one the reader asked for, until they scroll away themself: the next may start just under it.
let chosen = headings.find((h) => `#${h.id}` === location.hash);
function follow() {
  // The last heading above the upper third; at the very end of the page, the last one.
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const now = chosen ?? (end ? headings.at(-1) : headings.findLast((h) => h.getBoundingClientRect().top < innerHeight / 3));
  if (now === reading) return;
  reading = now;
  for (const a of document.querySelectorAll('.sections a')) {
    if (now && a.hash === `#${now.id}`) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  }
}
let queued = false;
const queue = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    follow();
  });
};
addEventListener('scroll', queue, { passive: true });
addEventListener('resize', queue);
for (const type of ['wheel', 'touchmove', 'pointerdown', 'keydown', 'popstate']) addEventListener(type, () => { chosen = undefined; }, { passive: true });
glideLinks((target) => {
  chosen = headings.find((h) => h === target);
  follow();
});

// The menu of a narrow screen shuts on a choice, on Escape and on a press outside it.
const menu = document.querySelector('.menu');
menu?.addEventListener('click', (event) => {
  if (event.target.closest('a')) menu.open = false;
});
addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !menu?.open) return;
  menu.open = false;
  menu.querySelector('summary').focus();
});
addEventListener('pointerdown', (event) => {
  if (menu?.open && !menu.contains(event.target)) menu.open = false;
});

/* ---------------------------------------------------------------- code blocks */
// What the copy buttons say to a screen reader.
const said = document.createElement('div');
said.className = 'said';
said.setAttribute('role', 'status');
document.body.append(said);

// A code block takes the focus only while it scrolls, so the arrow keys can move it.
const scrolls = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    if (target.scrollWidth > target.clientWidth) target.tabIndex = 0;
    else target.removeAttribute('tabindex');
  }
});

for (const pre of document.querySelectorAll('figure.code pre')) scrolls.observe(pre);

for (const copy of document.querySelectorAll('figure.code .copy')) {
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copy.closest('figure').querySelector('code').textContent);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Select and copy';
    }
    said.textContent = copy.textContent;
    setTimeout(() => {
      copy.textContent = 'Copy';
      said.textContent = '';
    }, 1600);
  });
}

/* ---------------------------------------------------------------- examples */
// Run each example's script as written, as a module of its own. A module made from text cannot
// resolve the package's names: `import { … } from 'dom-loom'` takes the same exports from the
// library this page has already loaded, and an optional entry (`dom-loom/glass`) is loaded for
// the example that imports it.
const optional = {
  glass: () => import('../src/components/glass.js'),
  glint: () => import('../src/components/glint.js'),
  magnetic: () => import('../src/components/magnetic.js'),
  material: () => import('../src/components/material.js'),
  organic: () => import('../src/components/organic.js'),
  portal: () => import('../src/components/portal.js'),
  splash: () => import('../src/components/splash.js'),
  trail: () => import('../src/components/trail.js'),
  transport: () => import('../src/components/transport.js'),
};
const entries = (globalThis.__domloomGuide = { 'dom-loom': loom });
async function run(example) {
  const code = example.textContent;
  await Promise.all([...code.matchAll(/^\s*import [^']*'dom-loom\/(\w+)';/gm)].map(async ([, name]) => {
    entries[`dom-loom/${name}`] = await optional[name]();
  }));
  const module = code.replace(/^(\s*)import (?:(\{[^}]*\}) from )?'(dom-loom[\w/]*)';/gm, (line, space, names, entry) =>
    (names ? `${space}const ${names} = globalThis.__domloomGuide['${entry}'];` : ''));
  const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
  await import(/* @vite-ignore */ url).finally(() => URL.revokeObjectURL(url));
}
for (const example of document.querySelectorAll('.example > script.example-js')) {
  run(example).catch((error) => console.error(`Example ${example.parentElement.id}:`, error));
}

follow();
