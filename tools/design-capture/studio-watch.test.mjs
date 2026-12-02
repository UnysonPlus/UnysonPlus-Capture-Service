import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseTimes, parseVtt } from './studio-watch.mjs';

test('captions: times read, tags dropped, scrolling repeats joined', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello <c>there</c>\n\n00:00:02.500 --> 00:00:04.000\nHello there\n\n00:01:05.250 --> 00:01:06.000\nLater words';
  const lines = parseVtt(vtt);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], { t: 1, end: 2.5, text: 'Hello there' });
  assert.equal(lines[1].t, 65.25);
});

test('frames: asked moments first, then cue words, then new shots, then spacing, within the budget and range', () => {
  const t = chooseTimes({ duration: 60, from: 10, to: 40, budget: 6, at: [12], cueTimes: [{ t: 20, word: 'price' }], cuts: [25, 33, 50] });
  assert.equal(t.length, 6);
  assert.ok(t.every((f) => f.t >= 10 && f.t <= 40), 'inside the range');
  assert.deepEqual(t.filter((f) => f.why !== 'spacing').map((f) => [f.t, f.why]), [[12, 'asked'], [20, 'said "price"'], [25.25, 'new shot'], [33.25, 'new shot']]);
  assert.ok(!t.some((f) => f.t > 40), 'the cut at 50 s is outside the range');
});

test('frames: a budget of one keeps the asked moment', () => {
  const t = chooseTimes({ duration: 30, budget: 1, at: [7], cuts: [3, 9] });
  assert.deepEqual(t, [{ t: 7, why: 'asked' }]);
});
