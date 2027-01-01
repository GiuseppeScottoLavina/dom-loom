import assert from 'node:assert/strict';
import test from 'node:test';
import { rgbOf } from '../src/core/color.js';

test('a colour as it is mostly written is read without a canvas, and a variable on its element', () => {
  const near = (value, rgb, el) => rgbOf(value, el).forEach((c, i) => assert.ok(Math.abs(c - rgb[i] / 255) < 1e-9, `${value}: ${c * 255}`));
  near('#ffbf5b', [255, 191, 91]);
  near(' #FB5 ', [255, 187, 85]);
  near('rgb(255, 191, 91)', [255, 191, 91]);
  near('rgb(255 191 91)', [255, 191, 91]);
  const own = { '--loom-holo': ' #7ff0ff', '--c': '#57e6a0' };
  globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => own[name] ?? '' });
  near(undefined, [127, 240, 255], {});
  near('var(--c)', [87, 230, 160], {});
  near('var(--none, #102030)', [16, 32, 48], {});
  delete own['--loom-holo'];
  near('', [127, 240, 255], {});
});
