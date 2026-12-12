// Check scene's font pass: what it makes of the fonts a page really has (fontFindings, nearestWeight).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fontFindings, nearestWeight } from './studio-seen.mjs';

const face = (weight, status = 'loaded', style = 'normal') => ({ weight: String(weight), style, status });
const group = (o) => ({ weight: 400, style: 'normal', ids: ['t1'], faces: [face(400), face(700)], local: false, missing: [], ...o });

test('the browser shows the nearest weight the way CSS picks it', () => {
  assert.equal(nearestWeight(800, [[400, 400], [700, 700]]), 700);
  assert.equal(nearestWeight(600, [[400, 400], [900, 900]]), 900);
  assert.equal(nearestWeight(300, [[400, 400], [700, 700]]), 400);
  assert.equal(nearestWeight(400, [[300, 300], [700, 700]]), 300);
  assert.equal(nearestWeight(650, [[100, 900]]), 650);
});

test('a font that loaded, in a weight it has, with every letter: nothing to say', () => {
  assert.deepEqual(fontFindings([group({ family: 'Josefin Sans', weight: 700 })]), []);
});

test('a font that is not loaded anywhere is a warning, said once for the family', () => {
  const out = fontFindings([group({ family: 'Made Up', faces: [], ids: ['a'] }), group({ family: 'Made Up', weight: 700, faces: [], ids: ['b'] })]);
  assert.equal(out.length, 1);
  assert.equal(out[0].severity, 'warn');
  assert.match(out[0].message, /"Made Up" isn't loaded, so a, b show in a fallback font/);
});

test('a link that failed is a warning', () => {
  const [i] = fontFindings([group({ family: 'Josefin Sans', faces: [face(700, 'error')] })]);
  assert.equal(i.severity, 'warn');
  assert.match(i.message, /did not load/);
});

test('a font from this computer only is a note; a web-safe one is not', () => {
  const [i] = fontFindings([group({ family: 'My Desk Font', faces: [], local: true })]);
  assert.equal(i.severity, 'info');
  assert.match(i.message, /comes from this computer/);
  assert.deepEqual(fontFindings([group({ family: 'Arial', faces: [], local: true })]), []);
});

test('a bold the font lacks: a note when a real bold stands in, a warning when the browser fakes it', () => {
  const [near] = fontFindings([group({ family: 'Josefin Sans', weight: 800 })]);
  assert.equal(near.severity, 'info');
  assert.match(near.message, /no weight 800 in its link \(it has 400, 700\), so t1 shows at 700/);
  const [fake] = fontFindings([group({ family: 'Lobster', weight: 700, faces: [face(400)] })]);
  assert.equal(fake.severity, 'warn');
  assert.match(fake.message, /fakes/);
  assert.deepEqual(fontFindings([group({ family: 'Inter', weight: 650, faces: [face('100 900')] })]), []);
});

test('italic asked of a font with no italic is a note', () => {
  const [i] = fontFindings([group({ family: 'Josefin Sans', style: 'italic' })]);
  assert.equal(i.severity, 'info');
  assert.match(i.message, /no italic/);
});

test('letters the font has no glyph for are a warning; a missing sign alone is a note', () => {
  const [l] = fontFindings([group({ family: 'Bebas Neue', missing: ['ế', 'ộ'], ids: ['a', 'b', 'c', 'd'] })], { nameOf: (id) => id.toUpperCase(), startOf: () => 4 });
  assert.equal(l.severity, 'warn');
  assert.equal(l.t, 4);
  assert.match(l.message, /has no "ế" "ộ", so those letters in A, B, C and 1 more come from another font/);
  const [s] = fontFindings([group({ family: 'Josefin Sans', missing: ['₱'] })]);
  assert.equal(s.severity, 'info');
});

test('a missing sign names only the texts that have it', () => {
  const [i] = fontFindings([group({ family: 'Josefin Sans', ids: ['a', 'b'], missing: ['→'], missingIn: ['b'] })]);
  assert.match(i.message, /signs in b come/);
  assert.equal(i.layerId, 'b');
});
