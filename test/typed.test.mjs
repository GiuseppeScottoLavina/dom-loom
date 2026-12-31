import test from 'node:test';
import assert from 'node:assert/strict';
import { typed } from '../src/behaviors/fields.js';

test('a letter that is typed is the one before the caret', () => {
  assert.deepEqual(typed('', 'a', 1), [0, 1]);
  assert.deepEqual(typed('Nigh', 'Night', 5), [4, 5]);
  assert.deepEqual(typed('boilie', 'boxilie', 3), [2, 3]);
  // Between letters like itself.
  assert.deepEqual(typed('11', '111', 1), [0, 1]);
  assert.deepEqual(typed('11', '111', 2), [1, 2]);
});

test('a keyboard that composes a word at each key marks the new letter, or what it corrects', () => {
  assert.deepEqual(typed('una cia', 'una ciao', 8), [7, 8]);
  assert.deepEqual(typed('una perche', 'una perché ', 11), [9, 11]);
});

test('a paste marks all of it, a letter taken away the one before the caret', () => {
  assert.deepEqual(typed('abcabc', 'abcabcabc', 3), [0, 3]);
  assert.deepEqual(typed('one', 'one two', 7), [3, 7]);
  assert.deepEqual(typed('Night', 'Nigh', 4), [3, 4]);
  assert.deepEqual(typed('Night', '', 0), [0, 0]);
  assert.deepEqual(typed('Night', 'ight', 0), [0, 0]);
});

test('a field that does not say where the caret is: from what has changed', () => {
  assert.deepEqual(typed('1234', '12934', null), [2, 3]);
  assert.deepEqual(typed('100', '1000', null), [3, 4]);
  assert.deepEqual(typed('1234', '194', null), [1, 2]); // 23 selected, 9 typed
  assert.deepEqual(typed('1234', '124', null), [1, 2]);
  assert.deepEqual(typed('12', '12', null), [1, 2]); // "12." is still 12
});
