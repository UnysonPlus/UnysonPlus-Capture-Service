import { test } from 'node:test';
import assert from 'node:assert/strict';
import { briefPoints, fastestMoves, keyWords, matchBrief } from './studio-review.mjs';

const text = (id, t, start, end, clips = [{ id: `${id}-in`, preset: 'text-rise', start, duration: 0.6 }]) => ({ id, type: 'text', text: t, start, end, box: { x: 50, y: 50, w: 80 }, style: { fontSize: 5 }, clips });
const scene = (layers, audio = []) => ({ format: 'unysonplus-scene', duration: 12, layers, audio });

test('key words drop small words, punctuation and endings', () => {
  assert.deepEqual(keyWords('Free shipping on *every* order!'), ['fre', 'ship', 'every', 'order']);
  assert.deepEqual(keyWords('$300 billion'), ['300', 'billion']);
  assert.deepEqual(keyWords('Ofertas en móviles'), ['oferta', 'movil']);
});

test('a brief splits on lines, semicolons and bullets', () => {
  assert.deepEqual(briefPoints('- Free shipping\n- Order by Friday'), ['Free shipping', 'Order by Friday']);
  assert.deepEqual(briefPoints('Free shipping; Order by Friday'), ['Free shipping', 'Order by Friday']);
  assert.deepEqual(briefPoints(['a price', '']), ['a price']);
});

test('a point is found on screen when its words are up together, even in two layers', () => {
  const s = scene([text('pill', 'A U.S. Navy website', 2, 8), text('year', '19100', 4, 8), text('other', 'Something else', 9, 12)]);
  const [m] = matchBrief(s, ['The Navy website showed 19100']);
  assert.equal(m.shown.at, 4.8);
});

test('a point only said, and one missing, are told apart', () => {
  const voice = { id: 'v', src: 'v.wav', start: 1, role: 'voice', words: [{ w: 'Order', t: 0, d: 0.3 }, { w: 'by', t: 0.3, d: 0.2 }, { w: 'Friday', t: 0.5, d: 0.4 }] };
  const [said, gone] = matchBrief(scene([text('h', 'Big sale', 0, 12)], [voice]), ['Order by Friday', 'Free shipping on every order']);
  assert.equal(said.shown, null);
  assert.equal(said.said.at, 2.1);
  assert.equal(gone.shown, null);
  assert.equal(gone.said, null);
});

test('with captions, a point said is shown', () => {
  const voice = { id: 'v', src: 'v.wav', start: 1, role: 'voice', words: [{ w: 'Order', t: 0, d: 0.3 }, { w: 'by', t: 0.3, d: 0.2 }, { w: 'Friday', t: 0.5, d: 0.4 }] };
  const caps = { id: 'c', type: 'captions', follows: 'v', box: { x: 50, y: 80, w: 80 }, style: { fontSize: 4 }, clips: [] };
  const [m] = matchBrief(scene([caps], [voice]), ['Order by Friday']);
  assert.equal(m.shown.at, 2.1);
  assert.match(m.shown.text, /captions/);
});

test('a text gone before the other lands does not count as together', () => {
  const s = scene([text('a', 'Navy website', 0, 3), text('b', '19100', 5, 9)]);
  const [m] = matchBrief(s, ['Navy website 19100 glitch']);
  assert.equal(m.shown, null);
});

test('the fastest moves, one per moment, slowest dropped', () => {
  const box = (t, x) => ({ t, x, y: 0, w: 100, h: 100 });
  const samples = {
    fly: [box(1, 0), box(1.05, 200), box(1.1, 300)],
    child: [box(1, 0), box(1.05, 190), box(1.1, 290)],
    slow: [box(5, 0), box(5.05, 1), box(5.1, 2)],
    late: [box(8, 0), box(8.05, 120), box(8.1, 130)],
  };
  const m = fastestMoves(samples, { stage: { w: 1000, h: 1000 }, step: 0.05 });
  assert.deepEqual(m.map((x) => x.layer), ['fly', 'late']);
  assert.equal(m[0].at, 1.05);
});
