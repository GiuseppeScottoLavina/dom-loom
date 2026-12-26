// Wraps a guide page's body (guide/src/<name>.html) in the shared head, bar and layout,
// and writes guide/<name>.html. The first lines of the source are front matter:
//   title: …
//   description: …
//   ---
//   …body (main content)…
//   node scripts/guide-page.mjs            every page
//   node scripts/guide-page.mjs controls   one page
//   node scripts/guide-page.mjs --check    writes nothing: fails if a page is not what its source gives
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../test/harness.mjs';
import { writeCode } from './guide-code.mjs';

const SITE = 'https://giuseppescottolavina.github.io/dom-loom/';
const src = join(root, 'guide/src');
const check = process.argv.includes('--check');
const only = process.argv.slice(2).filter((arg) => arg !== '--check');
// The guide's pages, in reading order.
const PAGES = [
  ['index.html', 'Getting started'],
  ['controls.html', 'Controls'],
  ['feedback.html', 'Feedback and data'],
  ['transitions.html', 'Transitions'],
  ['effects.html', 'Effects'],
  ['materials.html', 'Material effects'],
  ['overlays.html', 'Overlays'],
  ['skins.html', 'Skins and theming'],
  ['frameworks.html', 'Frameworks'],
  ['reference.html', 'Reference'],
];
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The body, set for reading: typographic quotes, section links, short code kept on one line.
    Scripts, styles and code keep every character as written. */
function typeset(body) {
  let before = ' ';
  return body
    .split(/(<(script|style|pre|code)\b[\s\S]*?<\/\2>|<!--[\s\S]*?-->|<[^>]+>)/)
    .map((part, i) => {
      // split() also returns the name of the element (the inner group): not part of the text.
      if (i % 3 === 2) return '';
      if (i % 3 === 1) {
        // The narrow screen lays tables out as lists: the roles keep them tables for a screen reader.
        const role = { '<table>': 'table', '<thead>': 'rowgroup', '<tbody>': 'rowgroup', '<tr>': 'row', '<th>': 'columnheader', '<td>': 'cell' }[part];
        if (role) return part.replace('>', ` role="${role}">`);
        if (!part.startsWith('<code>')) return part;
        before = 'x';
        const text = part.slice(6, -7).replace(/&\w+;/g, '.');
        return text.length <= 22 ? part.replace('<code>', '<code class="short">') : part;
      }
      return part.replace(/["']|[^"']+/g, (t) => {
        const opens = /[\s([]/.test(before);
        const out = t === '"' ? (opens ? '“' : '”') : t === "'" ? (opens ? '‘' : '’') : t;
        before = out.at(-1);
        return out;
      });
    })
    .join('')
    .replace(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g, (m, id, text) =>
      `<h2 id="${id}">${text} <a class="anchor" href="#${id}" aria-label="Link to “${text.replace(/<[^>]+>/g, '')}”">#</a></h2>`);
}

/** The guide's pages and the sections of this one: beside the text, or in the menu of a narrow screen. */
function lists(file, body) {
  const pages = PAGES.map(([href, label]) => `<li><a href="${href}"${href === file ? ' aria-current="page"' : ''}>${label}</a></li>`);
  const sections = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
    .map(([, id, text]) => `<li><a href="#${id}">${text.replace(/<[^>]+>/g, '')}</a></li>`);
  const block = (cls, label, items) => `<nav class="${cls}" aria-label="${label}">
        <p>${label}</p>
        <ol>
          ${items.join('\n          ')}
        </ol>
      </nav>`;
  return `${block('pages', 'Guide', pages)}
      ${block('sections', 'On this page', sections)}`;
}

function pager(file) {
  const i = PAGES.findIndex(([href]) => href === file);
  const link = (page, rel, label) => (page ? `
        <a href="${page[0]}" rel="${rel}"><span>${label}</span> ${page[1]}</a>` : '');
  return `<nav id="guide-pager" aria-label="Previous and next page">${link(PAGES[i - 1], 'prev', 'Previous')}${link(PAGES[i + 1], 'next', 'Next')}
      </nav>`;
}

for (const file of readdirSync(src).filter((f) => f.endsWith('.html'))) {
  const name = file.replace(/\.html$/, '');
  if (only.length && !only.includes(name)) continue;
  const [front, body] = readFileSync(join(src, file), 'utf8').split(/\n---\n/);
  const meta = Object.fromEntries(front.split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  const url = `${SITE}guide/${name === 'index' ? '' : `${name}.html`}`;
  const title = `${meta.title} · DomLoom guide`;
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${attr(meta.description)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="DomLoom">
  <meta property="og:title" content="${attr(title)}">
  <meta property="og:description" content="${attr(meta.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE}social-preview.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#0a0e24">
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <link rel="icon" href="../favicon-48.png" sizes="48x48" type="image/png">
  <link rel="apple-touch-icon" href="../apple-touch-icon.png">
  <style>html { background: #0a0e24; color: #e8f4ff; }</style>
  <link rel="stylesheet" href="./guide.css">
  <script type="speculationrules">{ "prefetch": [{ "where": { "selector_matches": ".pages a, #guide-pager a" }, "eagerness": "moderate" }] }</script>
  <script>
    // Which way the reader goes, for the change of page in guide.css.
    addEventListener('pagereveal', ({ viewTransition }) => {
      const from = globalThis.navigation?.activation?.from?.url;
      if (!viewTransition?.types || !from) return;
      const pages = [...document.querySelectorAll('.side .pages a')];
      const at = (url) => pages.findIndex((a) => a.pathname === new URL(url).pathname.replace(/index\.html$/, ''));
      const way = at(location.href) - at(from);
      if (way) viewTransition.types.add(way > 0 ? 'next' : 'previous');
    });
  </script>
  <script data-after-styles>for (const font of document.fonts) font.load();</script>
  <script type="module" src="./guide.js"></script>
</head>
<body>
  <a class="skip" href="#content">Skip to the content</a>
  <!-- Generated by scripts/guide-page.mjs from guide/src/${file}: edit the source. -->
  <header class="bar">
    <div>
      <a class="mark" href="../">Dom<span>Loom</span></a>
      <nav aria-label="Site">
        <a href="../">Demo</a>
        <a href="./" aria-current="true">Guide</a>
        <a href="https://github.com/GiuseppeScottoLavina/dom-loom">GitHub</a>
      </nav>
    </div>
  </header>

  <details class="menu">
    <summary><span>Guide</span> ${PAGES.find(([href]) => href === file)[1]}</summary>
    <div>
      ${lists(file, body)}
    </div>
  </details>

  <div class="layout">
    <div class="side">
      ${lists(file, body)}
    </div>

    <main id="content">
${writeCode(typeset(body.trimEnd()))}

      ${pager(file)}
    </main>
  </div>
</body>
</html>
`;
  if (!check) {
    writeFileSync(join(root, 'guide', file), html);
    console.log(`guide/${file}`);
  } else if (readFileSync(join(root, 'guide', file), 'utf8') !== html) {
    console.error(`guide/${file} is not what guide/src/${file} gives: run node scripts/guide-page.mjs`);
    process.exitCode = 1;
  }
}
