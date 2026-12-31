// The guide's code blocks and examples, written into the page: it shows whole at once, before
// any script runs. In a source, an example keeps its markup in <script type="text/html"> and
// its script in <script type="text/plain" class="example-js">, and a sample is <pre data-lang>.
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

const LANGS = { html: 'HTML', css: 'CSS', js: 'JavaScript', sh: 'Terminal', http: 'HTTP header' };

/** A code block with a label and a copy button (guide.js copies). */
function codeBlock(source, lang) {
  const code = lang === 'html' ? highlightHtml(source) : lang === 'js' ? highlightJs(source) : escape(source);
  return `<figure class="code"><figcaption><span>${LANGS[lang]}</span><button type="button" class="copy">Copy</button></figcaption><pre><code>${code}</code></pre></figure>`;
}

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** The body with each example live, its code underneath, and each sample as a code block. */
export function writeCode(body) {
  return body
    .replace(/<section class="example"[\s\S]*?\n {6}<\/section>/g, (example) => {
      const markup = /<script type="text\/html">([\s\S]*?)<\/script>/.exec(example);
      const style = /<style class="example-css">([\s\S]*?)<\/style>/.exec(example);
      const behaviour = /<script type="text\/plain" class="example-js">([\s\S]*?)<\/script>/.exec(example);
      const codes = [[markup, 'html'], [style, 'css'], [behaviour, 'js']].filter(([m]) => m).map(([m, lang]) => codeBlock(dedent(m[1]), lang));
      const shown = `<div class="live">${markup ? dedent(markup[1]) : ''}</div>\n        <div class="codes">${codes.join('\n')}</div>`;
      const first = (markup ?? behaviour ?? style)[0];
      return example.replace(first, () => (markup ? shown : `${shown}\n        ${first}`));
    })
    .replace(/<pre data-lang="(\w+)">([\s\S]*?)<\/pre>/g, (m, lang, text) => codeBlock(dedent(unescape(text)), lang));
}
