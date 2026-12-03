// Watch a video, and take a video from a link.
//
// watchVideo: an agent looks at a video the way a person skims it: a budget of frames, spent where it matters. Moments
// the agent names (`at`) come first, then the moments its cue words are spoken (`cues`, found in the transcript), then
// the cuts (each new shot), then even spacing for whatever budget is left, all inside an optional focus range. Each
// frame comes back with its time and the words spoken around it, so a frame can be read with what is being said.
//
// fetchVideo: a link instead of a file. A direct video address (…/clip.mp4, or a server that answers with a video) is
// downloaded as it is. A video page (YouTube, Instagram, TikTok and the like) needs yt-dlp, which the person installs
// themselves if they want it (`yt-dlp` on the PATH, or YTDLP=<path>); its captions are read first, so the words are
// known even before the picture is studied. Everything fetched goes to a temporary folder and is deleted afterwards:
// a reference is studied, never reused.

import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { findCuts } from './studio-highlights.mjs';

const FFMPEG = () => process.env.FFMPEG || 'ffmpeg';
const FFPROBE = () => process.env.FFPROBE || 'ffprobe';
const YTDLP = () => process.env.YTDLP || 'yt-dlp';
const r2 = (x) => Math.round(x * 100) / 100;
const MAX_FRAMES = 40;
const MAX_DOWNLOAD = 1.5e9;

function run(cmd, args, { timeout = 10 * 60e3 } = {}) {
  return new Promise((ok, bad) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill(); bad(new Error(`${basename(cmd)} took too long`)); }, timeout);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    p.on('error', (e) => { clearTimeout(timer); bad(e); });
    p.on('exit', (c) => { clearTimeout(timer); c === 0 ? ok({ out, err }) : bad(new Error(`${basename(cmd)} failed: ${err.trim().split('\n').slice(-2).join(' ')}`)); });
  });
}

async function probe(file) {
  const { out } = await run(FFPROBE(), ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file]);
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  return { duration: r2(Number(j.format?.duration) || 0), width: v?.width || 0, height: v?.height || 0, audio: (j.streams || []).some((s) => s.codec_type === 'audio') };
}

/** Is yt-dlp installed? (The person installs it; the kit never does.) */
export async function ytdlpAvailable() {
  try { await run(YTDLP(), ['--version'], { timeout: 15000 }); return true; } catch { return false; }
}

/** WebVTT captions to timed lines. */
export function parseVtt(text) {
  const lines = [];
  const toS = (h, m, s) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s.replace(',', '.'));
  for (const block of String(text).replace(/\r/g, '').split(/\n\n+/)) {
    const m = block.match(/(?:(\d+):)?(\d{2}):(\d{2}[.,]\d{3})\s+-->\s+(?:(\d+):)?(\d{2}):(\d{2}[.,]\d{3})/);
    if (!m) continue;
    const words = block.split('\n').slice(block.split('\n').findIndex((l) => l.includes('-->')) + 1).join(' ')
      .replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!words) continue;
    const prev = lines[lines.length - 1];
    if (prev && prev.text === words) continue; // auto captions repeat each line as it scrolls
    lines.push({ t: r2(toS(m[1], m[2], m[3])), end: r2(toS(m[4], m[5], m[6])), text: words });
  }
  return lines;
}

/**
 * A video from a link, in a temporary folder: { file, captions, source, cleanup() }. Call cleanup() when done.
 * Direct video addresses are downloaded; video pages need yt-dlp (installed by the person).
 */
export async function fetchVideo(url, { onStep = () => {} } = {}) {
  let u;
  try { u = new URL(url); } catch { throw Object.assign(new Error(`"${url}" is not a web address.`), { code: 400 }); }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('Only http and https addresses can be fetched.'), { code: 400 });
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1)/.test(u.hostname)) throw Object.assign(new Error('That address is on this computer or its network: give the file instead.'), { code: 400 });
  const dir = mkdtempSync(join(tmpdir(), 'upw-watch-'));
  const cleanup = () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ } };
  try {
    // A direct video file: the address itself answers with video.
    onStep('Looking at the address');
    // A video page's own answer can be too big for Node's fetch (YouTube's headers overflow it): that is a page, not a
    // file, so it goes on to yt-dlp instead of failing with "fetch failed".
    let head = null;
    try { head = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Unyson+ Kinetic Scenes)' } }); } catch { head = null; }
    const type = head?.headers.get('content-type') || '';
    if (head?.ok && (/^video\//.test(type) || (/octet-stream/.test(type) && /\.(mp4|webm|mov|m4v|mkv)(\?|$)/i.test(u.pathname)))) {
      const size = Number(head.headers.get('content-length') || 0);
      if (size > MAX_DOWNLOAD) throw Object.assign(new Error('That video is over 1.5 GB: trim it first, or give a shorter one.'), { code: 400 });
      onStep('Downloading the video');
      const file = join(dir, `video${/webm/.test(type) ? '.webm' : '.mp4'}`);
      await pipeline(Readable.fromWeb(head.body), createWriteStream(file));
      return { file, captions: [], source: 'file', cleanup };
    }
    try { await head?.body?.cancel(); } catch { /* nothing to cancel */ }
    // A video page: yt-dlp, if the person has it.
    if (!(await ytdlpAvailable())) {
      throw Object.assign(new Error('That address is a web page, not a video file. To read video pages (YouTube, Instagram, TikTok, Vimeo and others), '
        + 'install yt-dlp (https://github.com/yt-dlp/yt-dlp) and the kit uses it; or download the video yourself and give the file. '
        + 'Only study videos you may use for reference.'), { code: 400 });
    }
    // The creator's captions first (no video yet): the words, with their times.
    onStep('Reading its captions');
    let captions = [];
    try {
      await run(YTDLP(), ['--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', 'en.*,en', '--sub-format', 'vtt', '--no-playlist', '-o', join(dir, 'subs.%(ext)s'), url], { timeout: 120000 });
      const vtt = readdirSync(dir).find((f) => f.endsWith('.vtt'));
      if (vtt) captions = parseVtt(readFileSync(join(dir, vtt), 'utf8'));
    } catch { /* no captions: the transcript comes from the sound instead */ }
    onStep('Downloading the video (720p at most)');
    await run(YTDLP(), ['-f', 'bv*[height<=720]+ba/b[height<=720]/b', '--merge-output-format', 'mp4', '--no-playlist', '--max-filesize', '1500M', '-o', join(dir, 'video.%(ext)s'), url]);
    const file = readdirSync(dir).map((f) => join(dir, f)).find((f) => /video\.(mp4|webm|mkv|mov)$/.test(f));
    if (!file || !statSync(file).size) throw new Error('yt-dlp did not give a video for that address.');
    return { file, captions, source: 'page', cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}

/** Times to look at, within the budget: named moments, cue words, cuts, then even spacing. */
export function chooseTimes({ duration, from = 0, to = duration, budget = 12, at = [], cueTimes = [], cuts = [] }) {
  const lo = Math.max(0, Math.min(from, duration)), hi = Math.max(lo, Math.min(to, duration));
  const inside = (t) => t >= lo && t <= hi;
  const chosen = [];
  const near = (t, gap) => chosen.some((c) => Math.abs(c.t - t) < gap);
  const add = (t, why, gap) => { if (chosen.length < budget && inside(t) && !near(t, gap)) chosen.push({ t: r2(t), why }); };
  for (const t of at) add(Number(t), 'asked', 0.05);
  for (const c of cueTimes) add(c.t, `said "${c.word}"`, 0.2);
  // A frame just after each cut shows the new shot settled.
  for (const t of cuts) if (t >= lo && t < hi) add(Math.min(hi, t + 0.25), 'new shot', Math.max(0.5, (hi - lo) / (budget * 2)));
  // Even spacing for the rest, filling the largest gaps first.
  for (let guard = 0; chosen.length < budget && guard < 200; guard++) {
    const ts = [lo, ...chosen.map((c) => c.t).sort((a, b) => a - b), hi];
    let best = 0, at2 = lo;
    for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > best) { best = ts[i] - ts[i - 1]; at2 = (ts[i] + ts[i - 1]) / 2; }
    if (best < 0.2) break;
    chosen.push({ t: r2(chosen.length === 0 && lo === 0 ? Math.min(hi, 0.3) : at2), why: 'spacing' });
  }
  return chosen.sort((a, b) => a.t - b.t);
}

/**
 * Looks at a video: { duration, width, height, frames: [{ t, why, file, words }], transcript, captions }.
 * file: a local video. budget: how many frames (default 12, at most 40). from/to: the part to look at (seconds).
 * at: moments to see for sure. cues: words or phrases; each time one is spoken a frame is taken there.
 * transcribe: a function file → { words: [{w, t, d}] } (the kit's speech recognition), used when there are cues, or
 * words are wanted, and no captions came with it.
 */
export async function watchVideo({ file, budget = 12, from, to, at = [], cues = [], captions = [], transcribe = null, words: wantWords = true, outDir, onStep = () => {} }) {
  if (!file || !existsSync(file)) throw Object.assign(new Error(`There is no file at ${file}.`), { code: 400 });
  onStep('Reading the video');
  const info = await probe(file);
  if (!info.duration || !info.width) throw Object.assign(new Error(`No video found in ${file}.`), { code: 400 });
  budget = Math.max(1, Math.min(MAX_FRAMES, Math.round(budget)));
  // The words: the captions that came with it, else speech recognition on its sound (when asked for, or needed for cues).
  let spoken = captions.map((c) => ({ w: c.text, t: c.t, d: r2(c.end - c.t) }));
  let wordsFrom = spoken.length ? 'captions' : 'none';
  if (!spoken.length && info.audio && transcribe && (cues.length || wantWords)) {
    onStep('Listening to its words');
    try { const tr = await transcribe(file); spoken = (tr?.words || []).map((w) => ({ w: w.w, t: w.t, d: w.d })); wordsFrom = spoken.length ? 'speech recognition' : 'none'; } catch { /* no speech recognition installed */ }
  }
  const cueTimes = [];
  for (const cue of cues) {
    const parts = String(cue).toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    spoken.forEach((w, i) => {
      const span = spoken.slice(i, i + parts.length).map((x) => x.w.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ''));
      const joined = span.join(' ');
      if (parts.length === 1 ? span[0]?.split(' ').includes(parts[0]) || span[0] === parts[0] : joined.includes(parts.join(' '))) cueTimes.push({ t: w.t, word: cue });
    });
  }
  onStep('Finding the cuts');
  const cuts = (await findCuts(file, 0.3)).filter((c) => c > 0.15 && c < info.duration - 0.15);
  const times = chooseTimes({ duration: info.duration, from: from ?? 0, to: to ?? info.duration, budget, at, cueTimes, cuts });
  const dir = outDir || mkdtempSync(join(tmpdir(), 'upw-watch-frames-'));
  mkdirSync(dir, { recursive: true });
  const frames = [];
  for (let i = 0; i < times.length; i++) {
    onStep(`Taking frame ${i + 1} of ${times.length}`);
    const f = join(dir, `frame-${String(i + 1).padStart(2, '0')}-${times[i].t.toFixed(2)}s.jpg`);
    await run(FFMPEG(), ['-y', '-loglevel', 'error', '-ss', String(times[i].t), '-i', file, '-frames:v', '1', '-vf', 'scale=640:640:force_original_aspect_ratio=decrease', '-q:v', '4', f]);
    const around = spoken.filter((w) => w.t + (w.d || 0) >= times[i].t - 1.5 && w.t <= times[i].t + 1.5).map((w) => w.w).join(' ');
    frames.push({ ...times[i], file: f, words: around });
  }
  const transcript = spoken.length ? spoken.map((w) => w.w).join(' ').replace(/\s+/g, ' ').trim() : '';
  return { duration: info.duration, width: info.width, height: info.height, cuts: cuts.length, wordsFrom, frames, transcript, dir };
}
