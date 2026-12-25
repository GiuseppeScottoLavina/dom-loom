// The guide: every page loads DomLoom in full, marks the section being read, and turns each
// example into a live stage with its code underneath. The code shown is the source that
// runs: the markup comes from the example's <script type="text/html">, and its script from
// <script type="text/plain" class="example-js">, which this module runs as a module of its
// own once the stages are in place. Both are shown as written.
import '@fontsource/chakra-petch/400.css';
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource-variable/big-shoulders-display';
import '@fontsource-variable/jetbrains-mono';
import '../src/loom.css';
import './guide.css';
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

/* ---------------------------------------------------------------- highlighting */
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Drops the indentation that every non-empty line shares, and the blank lines around. */
function dedent(text) {
  const lines = text.replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
}

function highlightHtml(code) {
  return escape(code)
    .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="tok-comment">$1</span>')
    .replace(/(&lt;\/?)([a-z][\w-]*)([\s\S]*?)(\/?&gt;)/gi, (m, open, name, attrs, close) => {
      const a = attrs.replace(/([\w:-]+)(=)("[^"]*")?/g, (x, n, eq, v) => `<span class="tok-attr">${n}</span>${eq}${v ? `<span class="tok-string">${v}</span>` : ''}`)
        .replace(/(\s)([\w:-]+)(?=\s|$)/g, '$1<span class="tok-attr">$2</span>');
      return `<span class="tok-punct">${open}</span><span class="tok-tag">${name}</span>${a}<span class="tok-punct">${close}</span>`;
    });
}

const JS_WORDS = /\b(import|from|export|const|let|var|function|return|await|async|if|else|for|of|new|true|false|null|undefined|class|extends|this|=&gt;)\b/g;
function highlightJs(code) {
  // Strings and comments first, kept out of the keyword pass by placeholders.
  // Placeholders carry no digits, so the number pass cannot touch them.
  const kept = [];
  const keep = (cls) => (m) => `\u0000${String.fromCharCode(0xe000 + kept.push(`<span class="${cls}">${m}</span>`) - 1)}\u0000`;
  let out = escape(code)
    .replace(/\/\/[^\n]*/g, keep('tok-comment'))
    .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, keep('tok-string'));
  out = out.replace(JS_WORDS, '<span class="tok-key">$1</span>').replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  return out.replace(/\u0000([\ue000-\uf8ff])\u0000/g, (m, c) => kept[c.charCodeAt(0) - 0xe000]);
}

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

const LANGS = { html: 'HTML', css: 'CSS', js: 'JavaScript', sh: 'Terminal' };

/** A code block with a label and a copy button. */
function codeBlock(source, lang) {
  const figure = document.createElement('figure');
  figure.className = 'code';
  const bar = document.createElement('figcaption');
  bar.append(Object.assign(document.createElement('span'), { textContent: LANGS[lang] }));
  const copy = Object.assign(document.createElement('button'), { type: 'button', className: 'copy', textContent: 'Copy' });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(source);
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
  bar.append(copy);
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.innerHTML = lang === 'html' ? highlightHtml(source) : lang === 'js' ? highlightJs(source) : escape(source);
  pre.append(code);
  scrolls.observe(pre);
  figure.append(bar, pre);
  return figure;
}

/* ---------------------------------------------------------------- examples */
globalThis.__domloomGuide = loom;
for (const example of document.querySelectorAll('.example')) {
  const markup = example.querySelector('script[type="text/html"]');
  const behaviour = example.querySelector('script.example-js');
  const style = example.querySelector('style.example-css');
  const live = document.createElement('div');
  live.className = 'live';
  const codes = document.createElement('div');
  codes.className = 'codes';
  if (markup) {
    const source = dedent(markup.textContent);
    live.innerHTML = source;
    codes.append(codeBlock(source, 'html'));
  }
  if (style) codes.append(codeBlock(dedent(style.textContent), 'css'));
  if (behaviour) codes.append(codeBlock(dedent(behaviour.textContent), 'js'));
  (markup ?? behaviour ?? style).before(live, codes);
  if (behaviour) {
    // Run the example's script as written, as a module of its own. A module made from text
    // cannot resolve the package name, so `import { … } from 'dom-loom'` takes the same
    // exports from the library this page has already loaded.
    const code = behaviour.textContent.replace(/import\s*\{([^}]*)\}\s*from\s*'dom-loom';/g, 'const {$1} = globalThis.__domloomGuide;');
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    import(/* @vite-ignore */ url).catch((error) => console.error(`Example ${example.id}:`, error)).finally(() => URL.revokeObjectURL(url));
  }
}

/* ---------------------------------------------------------------- plain code samples */
for (const pre of document.querySelectorAll('pre[data-lang]')) {
  pre.replaceWith(codeBlock(dedent(pre.textContent), pre.dataset.lang));
}

// The examples above are taller now than when the browser went to the section in the address.
if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
follow();
