/**
 * Guards for the "looks" part of the picture check: a video whose picture (words hidden) stands still for long, and a
 * video whose beats nearly all look the same. Pure functions, no browser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookDistance, lookFindings } from './studio-seen.mjs';

const CELLS = 9 * 16;
const flat = (r, g, b) => { const a = new Float32Array(CELLS * 3); for (let i = 0; i < CELLS; i++) { a[i * 3] = r; a[i * 3 + 1] = g; a[i * 3 + 2] = b; } return a; };
const wobble = (look, n) => look.map((v, i) => v + ((i * 7 + n * 13) % 9) - 4); // footage: a little change every sample
const WALL = flat(20, 70, 50), GOLD = flat(240, 180, 60), BLUE = flat(50, 90, 220);

/** Samples every 0.5 s from [[from, to, look, moving?], ...]. */
function film(parts) {
  const out = [];
  for (const [from, to, look, moving] of parts) for (let t = from; t < to - 1e-6; t += 0.5) out.push({ t, look: moving ? wobble(look, t * 2) : look });
  return out;
}

test('distance: the same look is 0, black against white is 1', () => {
  assert.equal(lookDistance(WALL, WALL), 0);
  assert.ok(Math.abs(lookDistance(flat(0, 0, 0), flat(255, 255, 255)) - 1) < 0.01);
});

test('text on one wall with two picture breaks: long still stretches and alike beats are reported', () => {
  const f = lookFindings(film([[0, 10, WALL], [10, 14, GOLD], [14, 20, WALL], [20, 23, BLUE], [23, 30, WALL]]), 0.5, 30);
  assert.ok(f.some((i) => i.severity === 'warn' && /stands still from 0 s to 10 s/.test(i.message)));
  assert.ok(f.some((i) => i.severity === 'warn' && /3 of the scene's 5 beats look the same/.test(i.message)));
});

test('a well-paced video: a new picture every 3 s is clean', () => {
  const looks = [WALL, GOLD, BLUE, flat(200, 40, 60), flat(120, 200, 120), flat(30, 30, 30), flat(230, 230, 230), flat(140, 60, 160), flat(60, 160, 170), flat(250, 120, 0)];
  assert.deepEqual(lookFindings(film(looks.map((l, i) => [i * 3, i * 3 + 3, l])), 0.5, 30), []);
});

test('moving footage gets longer than a still picture before it is reported', () => {
  assert.deepEqual(lookFindings(film([[0, 8, WALL, true], [8, 12, GOLD], [12, 16, BLUE]]), 0.5, 16), []);
  const f = lookFindings(film([[0, 13, WALL, true], [13, 16, GOLD]]), 0.5, 16);
  assert.ok(f.some((i) => i.severity === 'warn' && /same shot stays on screen/.test(i.message)));
  const g = lookFindings(film([[0, 7, WALL], [7, 16, GOLD, true]]), 0.5, 16);
  assert.ok(g.some((i) => i.severity === 'info' && /stands still from 0 s to 7 s/.test(i.message)));
});

test('a hook and an end card on the same wall around real beats are not "alike"', () => {
  const f = lookFindings(film([[0, 3, WALL], [3, 6, GOLD], [6, 9, BLUE], [9, 12, flat(200, 40, 60)], [12, 15, flat(30, 30, 30)], [15, 18, WALL]]), 0.5, 18);
  assert.deepEqual(f, []);
});

test('a big photo arriving on the same wall starts a new picture, and a closing end card may hold', () => {
  const photo = WALL.map((v, i) => (Math.floor(i / 3) % 9 >= 2 && Math.floor(i / 3) % 9 <= 6 && Math.floor(i / 27) >= 6 && Math.floor(i / 27) <= 10 ? 200 : v));
  const END = flat(25, 75, 55);
  assert.deepEqual(lookFindings(film([[0, 3, GOLD], [3, 6, BLUE], [6, 10, WALL], [10, 14, photo], [14, 23, END]]), 0.5, 23), []);
});
