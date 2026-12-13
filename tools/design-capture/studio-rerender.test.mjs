// Re-render only what changed: which pieces of a video keep their fingerprint after an edit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPlan, compare } from './studio-rerender.mjs';

const text = (id, start, end, words = id) => ({ id, type: 'text', text: words, start, end, box: { x: 50, y: 50 }, style: { fontSize: 5 }, clips: [{ id: `${id}-in`, preset: 'text-rise', start: 0, duration: 0.6 }] });
const scene = (layers, extra = {}) => ({ format: 'unysonplus-scene', version: 1, title: 'T', duration: 12, playback: { trigger: 'load' }, stage: { background: '#000', breakpoints: [{ id: 'd', minWidth: 0, aspect: [9, 16] }] }, layers, audio: [], ...extra });
const opts = { fps: 30, total: 360, chunkSeconds: 3, settings: { w: 1080, h: 1920 } };
const changed = (a, b) => compare(renderPlan(b, opts), { pieces: renderPlan(a, opts).map((p) => ({ hash: p.hash, file: `seg-${p.index}` })) }).filter((p) => !p.reuse).map((p) => p.index);

const acts = () => [text('a', 0, 3), text('b', 3, 6), text('c', 6, 9), text('d', 9, 12)];

test('nothing changed: every piece is reused', () => {
  assert.deepEqual(changed(scene(acts()), scene(acts())), []);
});

test('a change in one act re-renders only its stretch (and the frame either side)', () => {
  const b = acts(); b[2] = text('c', 6, 9, 'new words');
  assert.deepEqual(changed(scene(acts()), scene(b)), [1, 2, 3]);
});

test('moving a layer re-renders where it was and where it is', () => {
  const b = acts(); b[0] = { ...b[0], start: 9.5, end: 11 };
  assert.deepEqual(changed(scene(acts()), scene(b)), [0, 1, 3]); // it ended at 3 s, which touches the second piece
});

test('the stage, the camera or the render settings re-render everything', () => {
  assert.equal(changed(scene(acts()), scene(acts(), { stage: { background: '#111', breakpoints: [] } })).length, 4);
  assert.equal(changed(scene(acts()), scene(acts(), { camera: { keys: [{ t: 0, zoom: 1.1 }] } })).length, 4);
  const a = renderPlan(scene(acts()), opts), b = renderPlan(scene(acts()), { ...opts, settings: { w: 720, h: 1280 } });
  assert.ok(a.every((p, i) => p.hash !== b[i].hash));
});

test('music and volumes never re-render; the voice does when captions follow it', () => {
  const music = [{ id: 'm', src: 'music.mp3', start: 0, volume: 0.25 }];
  assert.deepEqual(changed(scene(acts(), { audio: music }), scene(acts(), { audio: [{ ...music[0], volume: 0.5 }] })), []);
  const voice = (words) => [{ id: 'v', src: 'v.wav', role: 'voice', start: 0, words }];
  const caps = [...acts(), { id: 'cap', type: 'captions', box: { x: 50, y: 80 }, clips: [] }];
  assert.equal(changed(scene(caps, { audio: voice([{ w: 'hi', t: 0 }]) }), scene(caps, { audio: voice([{ w: 'hi', t: 0.4 }]) })).length, 4);
  assert.deepEqual(changed(scene(acts(), { audio: voice([{ w: 'hi', t: 0 }]) }), scene(acts(), { audio: voice([{ w: 'hi', t: 0.4 }]) })), []);
});

test('a layer that follows another re-renders when that one changes', () => {
  const path = { id: 'p', type: 'path', d: 'M 0 0 L 100 100', start: 0, end: 3, box: { x: 50, y: 50, w: 50, h: 50 }, clips: [] };
  const dot = { id: 'dot', type: 'shape', shape: 'ellipse', start: 9, end: 12, box: { x: 50, y: 50, w: 5 }, clips: [{ id: 'f', preset: 'follow-path', start: 0, duration: 3, params: { path: 'p' } }] };
  const b = { ...path, d: 'M 0 0 L 100 0' };
  assert.deepEqual(changed(scene([path, dot]), scene([b, dot])), [0, 1, 2, 3]);
});

test('a file replaced under the same name counts', () => {
  const img = { id: 'i', type: 'image', src: 'https://example.test/a.png', start: 0, end: 3, box: { x: 50, y: 50, w: 50 }, clips: [] };
  const a = renderPlan(scene([img]), { ...opts, stamps: { 'https://example.test/a.png': '100:Mon' } });
  const b = renderPlan(scene([img]), { ...opts, stamps: { 'https://example.test/a.png': '120:Tue' } });
  assert.notEqual(a[0].hash, b[0].hash);
  assert.equal(a[3].hash, b[3].hash);
});

test('layer order counts where layers overlap', () => {
  const a = [text('x', 0, 6), text('y', 0, 6), text('z', 9, 12)];
  assert.deepEqual(changed(scene(a), scene([a[1], a[0], a[2]])), [0, 1, 2]);
});

test('a file served for one render is the same file on the next, whatever its port', () => {
  const img = (port) => ({ id: 'i', type: 'image', src: `http://127.0.0.1:${port}/m0/photo.jpg`, start: 0, end: 3, box: { x: 50, y: 50, w: 50 }, clips: [] });
  const a = renderPlan(scene([img(51234)]), { ...opts, stamps: { 'http://127.0.0.1:51234/m0/photo.jpg': '9:Mon' } });
  const b = renderPlan(scene([img(60001)]), { ...opts, stamps: { 'http://127.0.0.1:60001/m0/photo.jpg': '9:Mon' } });
  const c = renderPlan(scene([img(60002)]), { ...opts, stamps: { 'http://127.0.0.1:60002/m0/photo.jpg': '9:Tue' } });
  assert.equal(a[0].hash, b[0].hash);
  assert.notEqual(a[0].hash, c[0].hash);
});
