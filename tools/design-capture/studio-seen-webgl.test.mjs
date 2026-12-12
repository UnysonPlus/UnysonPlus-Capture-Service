// Check scene's WebGL watch: what glFindings makes of failed shaders, refused or lost contexts and unbuilt layers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glFindings, glWatchHtml } from './studio-seen.mjs';

test('a shader that does not compile names its layer and its first error line', () => {
  const [i] = glFindings([{ kind: 'shader', layer: 'fx', stage: 'fragment', log: 'WARNING: 0:1: something\nERROR: 0:3: \'vUv\' : undeclared identifier\nERROR: 0:4: more' }], { nameOf: (id) => `Glow (${id})`, startOf: () => 2 });
  assert.equal(i.kind, 'webgl');
  assert.equal(i.severity, 'warn');
  assert.equal(i.layerId, 'fx');
  assert.equal(i.t, 2);
  assert.match(i.message, /The fragment shader in Glow \(fx\) does not compile, so it draws nothing \(ERROR: 0:3: 'vUv' : undeclared identifier\)/);
});

test('one issue per layer, however many shaders and programs fail', () => {
  const out = glFindings([{ kind: 'shader', layer: 'a', stage: 'vertex', log: 'ERROR: x' }, { kind: 'link', layer: 'a', log: 'bad' }, { kind: 'shader', layer: 'a', stage: 'fragment', log: 'ERROR: y' }, { kind: 'shader', layer: 'b', log: 'ERROR: z' }]);
  assert.deepEqual(out.map((i) => i.layerId), ['a', 'b']);
});

test('no WebGL, a lost context and an unbuilt layer each say what happened', () => {
  const out = glFindings([{ kind: 'nocontext', layer: 'cube' }, { kind: 'lost', layer: 'globe' }, { kind: 'unbuilt', layer: 'phone', log: 'TypeError: x is undefined' }]);
  assert.match(out[0].message, /asked for WebGL and this computer gave none/);
  assert.match(out[1].message, /lost its WebGL context/);
  assert.match(out[2].message, /could not be built, so it is missing from the picture \(TypeError: x is undefined\)/);
});

test('a canvas outside every layer is named as an off-screen one', () => {
  const [i] = glFindings([{ kind: 'shader', layer: null, log: 'ERROR: 0:1: syntax error' }]);
  assert.equal(i.layerId, undefined);
  assert.match(i.message, /off-screen/);
});

test('the watch goes first in the head', () => {
  assert.match(glWatchHtml('<html><head><script src="p.js"></script></head></html>'), /^<html><head><script>\(\(\) => \{/);
});

test('custom code that throws is reported on its layer', () => {
  const [i] = glFindings([{ kind: 'code', layer: 'bg', log: 'ReferenceError: THREE is not defined' }]);
  assert.match(i.message, /The custom code on bg stopped with an error, so it does nothing \(ReferenceError: THREE is not defined\)/);
});
