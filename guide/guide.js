// The guide: every page loads DomLoom in full, marks the section being read, copies the code
// and runs each example's script. The page itself, examples and code included, is written by
// scripts/guide-page.mjs: it shows whole before this module runs. Its styles are linked from
// the page (guide.css), never imported here: a style that a script brings comes after the
// first paint.
import * as loom from '../src/index.js';

/* ---------------------------------------------------------------- navigation */
// The section being read, marked in the list beside the text and in the menu.
const headings = [...document.querySelectorAll('main h2[id]')];
let reading;
function follow() {
  // The last heading above the upper third; at the very end of the page, the last one.
  const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const now = end ? headings.at(-1) : headings.findLast((h) => h.getBoundingClientRect().top < innerHeight / 3);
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
// Run each example's script as written, as a module of its own. A module made from text
// cannot resolve the package name, so `import { … } from 'dom-loom'` takes the same
// exports from the library this page has already loaded.
globalThis.__domloomGuide = loom;
for (const behaviour of document.querySelectorAll('.example > script.example-js')) {
  const code = behaviour.textContent.replace(/import\s*\{([^}]*)\}\s*from\s*'dom-loom';/g, 'const {$1} = globalThis.__domloomGuide;');
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  import(/* @vite-ignore */ url).catch((error) => console.error(`Example ${behaviour.parentElement.id}:`, error)).finally(() => URL.revokeObjectURL(url));
}

follow();
