// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Re-render only what changed. A video is cut into short pieces (3 s by default), and each piece gets a fingerprint
// of everything that can change its pictures: the stage and camera, the render's own settings, and every top-level
// layer that can be on screen during it (its whole definition, the layers it refers to, the files it shows). A piece
// whose fingerprint matches the last render of the same scene is reused as it was encoded; only the others are
// rendered again. The sound is always mixed afresh: it is quick and not cut into pieces.
//
// The fingerprints are deliberately cautious. A layer with no out point counts as on screen to the end of the
// scene; a group counts as one layer, so a change inside it re-renders the group's whole stretch; anything at the top
// of the scene file the renderer does not know about counts for every piece. A wrong reuse would leave an old frame
// in the video, so when in doubt, a piece is rendered again.
import { createHash } from 'node:crypto';

/** Top-level scene fields that never change a rendered frame. Everything else counts for every piece. */
const NOT_SEEN = new Set(['layers', 'audio', 'title', 'playback', 'duration', 'markers', 'steps', 'transcript', 'notes']);

/**
 * A file served for one render only (a CLI render serves the scene's own files on a new port each time) is named
 * without its port, so the same file is the same address from one render to the next. Its size and date still count.
 */
const steady = (s) => s.replace(/https?:\/\/127\.0\.0\.1:\d+(\/m\d+\/)/g, 'local:$1');

const sha = (...parts) => {
  const h = createHash('sha1');
  for (const p of parts) h.update(typeof p === 'string' ? p : JSON.stringify(p ?? null)).update('\u0000');
  return h.digest('hex').slice(0, 20);
};

/** Every string inside a value (ids a layer refers to, file addresses it shows). */
function strings(v, out = new Set()) {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => strings(x, out));
  return out;
}

/** Ids inside a layer, its own included. */
function ids(l, out = []) {
  if (l && typeof l.id === 'string') out.push(l.id);
  for (const c of l?.layers || []) ids(c, out);
  if (l?.item) ids(l.item, out);
  return out;
}

/**
 * The parts of the sound that change pictures: the voice's words, which captions, mascots' mouths and word pins
 * follow. Only counted when the scene has one of those, so changing the music or a volume never re-renders.
 */
function seenSound(scene) {
  const json = JSON.stringify(scene.layers || []);
  if (!/"type":"(captions|mascot)"|"audio":"/.test(json)) return null;
  return (scene.audio || []).filter((a) => a && (a.role === 'voice' || Array.isArray(a.words)))
    .map((a) => ({ id: a.id, src: a.src, start: a.start, trim: a.trim, in: a.in, out: a.out, rate: a.rate, words: a.words }));
}

/** When a top-level layer can be on screen, in scene seconds: from its in point to its out point (or the end). */
export function layerWindow(l) {
  const start = typeof l.start === 'number' ? l.start : 0;
  const end = typeof l.end === 'number' ? l.end : Infinity;
  return [start, end];
}

/** Addresses of files a scene shows (not data: URLs, whose contents are already in the fingerprint). */
export function mediaAddresses(scene) {
  return [...strings(scene.layers || [])].filter((s) => /^(https?:|file:)/.test(s) && /\.[a-z0-9]{2,5}(\?|#|$)/i.test(s));
}

/**
 * The pieces of a render and each one's fingerprint.
 * opts: { fps, total (frames), chunkSeconds, settings (the render's own: size, format, encoder, player…),
 *         stamps: { [address]: "size:date" } for files the scene shows, so a file replaced under the same name counts }
 */
export function renderPlan(scene, opts) {
  const fps = opts.fps;
  const total = opts.total;
  const per = Math.max(1, Math.round((opts.chunkSeconds || 3) * fps));
  const stamps = opts.stamps || {};
  const global = sha(
    Object.fromEntries(Object.entries(scene).filter(([k]) => !NOT_SEEN.has(k)).sort(([a], [b]) => (a < b ? -1 : 1))),
    seenSound(scene), opts.settings || {},
  );

  const tops = scene.layers || [];
  const owner = new Map(); // any id → the top-level layer it belongs to
  tops.forEach((l, i) => ids(l).forEach((id) => owner.set(id, i)));
  const own = tops.map((l) => steady(JSON.stringify(l)));
  const layerKeys = tops.map((l, i) => {
    const seen = strings(l);
    // The layers it refers to (a path it follows, a layer it points at) and the files it shows.
    const refs = [...new Set([...seen].map((s) => owner.get(s)).filter((j) => j !== undefined && j !== i))].sort((a, b) => a - b);
    const files = [...seen].filter((s) => s in stamps).sort().map((s) => `${steady(s)}=${stamps[s]}`);
    return sha(own[i], refs.map((j) => own[j]), files);
  });
  const windows = tops.map(layerWindow);

  const pieces = [];
  for (let from = 0, k = 0; from < total; from += per, k++) {
    const to = Math.min(total, from + per);
    // A frame's moment is f / fps; a layer counts when its window touches the piece, give or take a frame.
    const t0 = from / fps - 1 / fps, t1 = to / fps + 1 / fps;
    const inside = tops.map((_, i) => i).filter((i) => windows[i][0] < t1 && windows[i][1] > t0);
    pieces.push({ index: k, from, to, layers: inside.map((i) => tops[i].id), hash: sha(global, fps, from, to, inside.map((i) => layerKeys[i])) });
  }
  return pieces;
}

/** Which pieces can be reused from the last render (its manifest), and which must be rendered. */
export function compare(plan, manifest) {
  const had = new Map((manifest?.pieces || []).map((p) => [p.hash, p]));
  return plan.map((p) => ({ ...p, reuse: had.has(p.hash) ? had.get(p.hash).file : null }));
}
