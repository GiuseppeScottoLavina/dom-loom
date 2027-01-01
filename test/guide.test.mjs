// The guide says everything DomLoom does: every attribute and event the library reads or gives,
// every CSS variable, export, entry, word and draw hook is on one of its pages. And its pages are
// what scripts/guide-page.mjs writes from their sources.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const under = (dir, end) => readdirSync(join(root, dir), { recursive: true }).filter((file) => file.endsWith(end)).map((file) => read(join(dir, file)));
const code = [...under('src', '.js'), ...under('src', '.css')];
const guide = under('guide/src', '.html').join('\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The whole word, not a part of a longer one. */
const says = (word) => new RegExp(`(?<![\\w-])${word.replace(/[$.*/]/g, '\\$&')}(?![\\w-])`).test(guide);
const found = (...patterns) => new Set(code.flatMap((text) => patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[1]))));
const missing = (words) => [...words].filter((word) => !says(word)).sort();

// What DomLoom keeps for itself, and the platform's own. A new name goes here only when no one
// who uses DomLoom has to know it: otherwise the guide says it.
const OWN = {
  attributes: ['data-dragged', 'data-draws', 'data-for-select', 'data-gliding', 'data-loom-active', 'data-loom-float', 'data-loom-list', 'data-loom-sky', 'data-over', 'data-unanchored'],
  platform: ['aria-activedescendant', 'aria-autocomplete', 'aria-description', 'aria-disabled', 'aria-invalid', 'aria-live', 'aria-orientation', 'aria-required', 'clip-path', 'contenteditable', 'drawable', 'inert'],
  polyfill: ['framecap', 'livefirst'],
  events: ['loom-behaviors', 'loom-primitives', 'loom-skin', 'loom-styles'],
  variables: ['--loom-charge', '--loom-fill', '--loom-round', '--loom-split', '--loom-swap-y', '--loom-value', '--loom-from'],
};

test('every attribute the library reads or sets is in the guide', () => {
  const names = found(/(?:get|has|remove|set|toggle)Attribute\(\s*'([a-z][a-z0-9-]*)'/g, /\[([a-z][a-z-]*[a-z])(?:[~|^$*]?=[^\]]*)?\]/g);
  for (const text of code) for (const [, key] of text.matchAll(/dataset\.([a-zA-Z]+)/g)) names.add(`data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  for (const name of [...OWN.attributes, ...OWN.platform, ...OWN.polyfill]) names.delete(name);
  // An index in square brackets is not an attribute: only names that are set, read or matched as one.
  const all = code.join('\n');
  const real = [...names].filter((name) => name.includes('-') || new RegExp(`Attribute\\(\\s*'${name}'|(?:closest|matches|querySelector(?:All)?|selector:?)[^\\n]*\\[${name}[\\]=~|^$*]`).test(all));
  assert.ok(real.length > 60, `${real.length} attributes found`);
  assert.deepEqual(missing(real), []);
});

test('every event the library gives is in the guide', () => {
  const names = found(/Event\(\s*'(loom-[a-z-]+)'/g);
  for (const name of OWN.events) names.delete(name);
  assert.ok(names.size >= 4, [...names].join(' '));
  assert.deepEqual(missing(names), []);
});

test('every CSS variable a page can set is in the guide', () => {
  const names = found(/(--loom-[a-z0-9-]+)/g);
  for (const name of OWN.variables) names.delete(name);
  assert.ok(names.size > 10, `${names.size} variables found`);
  assert.deepEqual(missing(names), []);
});

test('every entry of the package is in the guide', () => {
  const entries = readdirSync(join(root, 'src/components')).map((file) => `dom-loom/${file.replace('.js', '')}`);
  entries.push(...Object.keys(JSON.parse(read('package.json')).exports).filter((path) => path !== './package.json' && path !== '.' && !path.includes('*')).map((path) => path.replace('.', 'dom-loom')));
  assert.deepEqual(missing(new Set(entries)), []);
});

test('every draw hook and every word is in the guide', () => {
  assert.deepEqual(missing(found(/\bdraw\('([a-z]+)'/g)), [], 'hooks');
  const words = read('src/core/strings.js').match(/\['en', \{([\s\S]*?)\n {2}\}\]/)[1];
  assert.deepEqual(missing([...words.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1])), [], 'words');
});

test('what the types promise is what the modules export, and the guide names it', async () => {
  globalThis.HTMLElement ??= class {};
  const typed = (file) => new Set([...read(`types/${file}.d.ts`).matchAll(/export declare (?:class|function|const) ([\s\S]*?)(?=[;({<]|\sextends|$)/g)]
    .flatMap(([, names]) => names.split(',').map((name) => name.trim().split(/[:\s]/)[0]).filter(Boolean)));
  const modules = [['core', 'src/core/index.js'], ['index', 'src/index.js', 'core'], ['material', 'src/components/material.js'], ['history', 'src/components/history.js'], ['transport', 'src/components/transport.js'], ['trail', 'src/components/trail.js'], ['glint', 'src/components/glint.js'], ['splash', 'src/components/splash.js'], ['vue', 'src/vue/index.js']];
  for (const [file, module, base] of modules) {
    const promised = new Set([...typed(file), ...(base ? typed(base) : [])]);
    const real = Object.keys(await import(join(root, module)));
    assert.deepEqual([...promised].sort(), real.sort(), module);
    assert.deepEqual(missing(real.filter((name) => name !== 'default')), [], `${module} in the guide`);
  }
});

test('the pages of the guide are written from their sources, and the site map lists them all', () => {
  execFileSync(process.execPath, [join(root, 'scripts/guide-page.mjs'), '--check'], { encoding: 'utf8' });
  const map = read('public/sitemap.xml');
  for (const file of readdirSync(join(root, 'guide/src'))) assert.ok(map.includes(`/guide/${file === 'index.html' ? '' : file}<`), file);
});
