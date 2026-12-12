// Check scene's cut-off letters: what clipFinding makes of a word's ink past the clip round it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipFinding } from './studio-seen.mjs';

const word = (text, cut, size = 60) => ({ text, size, cut });

test('nothing past the clip, or only anti-aliasing: no find', () => {
  assert.equal(clipFinding(word('Hello', [0, 0, '', ''])), null);
  assert.equal(clipFinding(word('Hello', [1.2, 2, 'mask', 'mask'])), null);
  assert.equal(clipFinding({ text: 'x', size: 40 }), null);
});

test('accents cut at the top by a Rise mask', () => {
  const f = clipFinding(word('ÉCOLE', [9, 0, 'mask', '']));
  assert.equal(f.edge, 'top');
  assert.equal(f.part, 'the accents');
  assert.equal(f.by, 'mask');
  assert.equal(f.severity, 'warn');
});

test('a small cut is a note; a cut at the top without accents names the letters', () => {
  const f = clipFinding(word('HELLO', [3.5, 0, 'box', '']));
  assert.equal(f.severity, 'info');
  assert.equal(f.part, 'the tops of the letters');
});

test('tails and marks below', () => {
  assert.equal(clipFinding(word('gypsy', [0, 8, '', 'box'])).part, 'the tails of letters such as g, p and y');
  assert.equal(clipFinding(word('Çağ', [0, 8, '', 'box'])).part, 'the marks under the letters');
  assert.equal(clipFinding(word('gypsy', [0, 8, '', 'box'])).by, 'box');
});
