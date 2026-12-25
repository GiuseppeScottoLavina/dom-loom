import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// Safari and Firefox write such a rule back without its shorthand (`border: solid var(--c); border-width: 0 2px`),
// and the picture the polyfill makes of a stage loses it: a tick without a stroke, a badge in the wrong font.
const LONGHANDS = {
  font: /^(font-|line-height$)/,
  border: /^border-(?!radius|collapse|spacing|image)/,
  background: /^background-/,
  padding: /^padding-/,
  margin: /^margin-/,
  outline: /^outline-(?!offset)/,
  transition: /^transition-/,
  animation: /^animation-/,
};

test('no rule of the library sets a shorthand with var() and then one of its longhands', () => {
  const skin = new URL('../src/skins/holo/', import.meta.url);
  const files = [new URL('../src/base.css', import.meta.url), ...readdirSync(skin).filter((name) => name.endsWith('.css')).map((name) => new URL(name, skin))];
  const found = [];
  for (const file of files) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[^]*?\*\//g, '');
    for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) {
      const declarations = body.split(';').map((text) => text.split(':').map((part) => part.trim())).filter(([, value]) => value);
      declarations.forEach(([name, value], i) => {
        if (!LONGHANDS[name] || !value.includes('var(')) return;
        for (const [other] of declarations.slice(i + 1)) if (LONGHANDS[name].test(other)) found.push(`${file.pathname.split('/').pop()}: ${name}: ${value}; ${other}`);
      });
    }
  }
  assert.deepEqual(found, []);
});
