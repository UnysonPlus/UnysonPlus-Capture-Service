// Check scene's cost pass: which stretches of a live play cannot keep the screen's pace (costStretches).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costPieces, costStretches } from './studio-seen.mjs';

// Frames at `ms` each from `a` to `b` seconds of scene time.
const run = (a, b, ms, buffering = false) => { const out = []; for (let t = a; t < b; t += ms / 1000) out.push([t, ms, buffering]); return out; };

test('a scene at the screen\'s pace has no heavy stretch', () => {
  assert.deepEqual(costStretches(run(0, 6, 16.7), 16.7), []);
});

test('a stretch at half the frame rate is severe, and neighbouring seconds join', () => {
  const [s] = costStretches([...run(0, 2, 16.7), ...run(2, 4, 40), ...run(4, 6, 16.7)], 16.7);
  assert.deepEqual([s.from, s.to, s.severe, s.fps], [2, 4, true, 25]);
});

test('a stretch at 1.5 x the frame time is heavy but not severe', () => {
  const [s] = costStretches([...run(0, 3, 16.7), ...run(3, 4, 26)], 16.7);
  assert.equal(s.severe, false);
  assert.equal(s.from, 3);
});

test('frames spent buffering or a paused tab do not count', () => {
  assert.deepEqual(costStretches([...run(0, 3, 16.7), ...run(3, 4, 60, true), [4.5, 2500, false], ...run(4, 6, 16.7)], 16.7), []);
});

test('the worst stretch comes first', () => {
  const out = costStretches([...run(0, 1, 30), ...run(1, 3, 16.7), ...run(3, 4, 50)], 16.7);
  assert.deepEqual(out.map((s) => s.from), [3, 0]);
});

test('a light second between two heavy ones keeps them apart', () => {
  const out = costStretches([...run(0, 1, 40), ...run(1, 2, 16.7), ...run(2, 3, 40)], 16.7);
  assert.equal(out.length, 2);
});

test('a video is sampled in pieces spread over it, a web scene is played through', () => {
  assert.deepEqual(costPieces(12, true), [[0, 2], [4, 2], [8, 2]]);
  assert.equal(costPieces(60, true).length, 8);
  assert.deepEqual(costPieces(1.5, true), [[0, 1.5]]);
  assert.deepEqual(costPieces(45, false), [[0, 30]]);
});
