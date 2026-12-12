// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// One command for a fuller review of a scene: a storyboard (16 frames across the whole scene on one sheet), close-ups
// of its fastest moves (the frame where each moves fastest, cropped round the layer and enlarged: a smear, a blur
// or words too fast to read show there and nowhere else), and one frame for each point of the brief, at the moment
// the scene shows or says it. A point the scene never shows or says is reported: that is the check in it.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchRenderer, pageHtml } from './studio-render.mjs';
import { glWatchHtml } from './studio-seen.mjs';
import { playerBase, withLocalMedia } from './studio-tools.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
const STOP = new Set('the a an and or but of to in on at for with by from your you our we it its is are be this that these those as into than then so can will just very more most all any each how what when why who which do does did not no yes get got has have had was were there their them they he she his her my me i us about up out over off'.split(' '));

/** The words of a phrase worth matching: lower case, no punctuation or small words, a plain stem. */
export function keyWords(s) {
  return [...new Set(String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[*_]/g, '')
    .split(/[^a-z0-9%$€£₱]+/).filter(Boolean)
    .map((w) => w.replace(/[$€£₱]/g, '')).filter((w) => w && (/\d/.test(w) || (w.length > 2 && !STOP.has(w))))
    .map((w) => (/\d/.test(w) ? w : w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '').replace(/(.)\1$/, '$1'))))];
}

/** The brief as points: an array, or text split into lines, bullets or sentences. */
export function briefPoints(brief) {
  if (!brief) return [];
  if (Array.isArray(brief)) return brief.map(String).map((s) => s.trim()).filter(Boolean);
  const lines = String(brief).split(/\r?\n|;/).map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  return (lines.length > 1 ? lines : String(brief).split(/(?<=[.!?])\s+/)).map((s) => s.trim()).filter((s) => keyWords(s).length);
}

/** Every text in the scene with when it has landed, and the spoken words with their scene times. */
export function sceneWords(scene) {
  const texts = [];
  const dirOf = (c) => (c.params && c.params.direction) || 'in';
  const walk = (list, off, end) => {
    for (const l of list || []) {
      if (!l || l.hidden) continue;
      const s = off + (l.start ?? 0);
      const e = l.end != null ? off + l.end : end;
      const words = l.type === 'text' ? l.text : l.type === 'model' && l.model?.kind === 'text' ? l.model.text : l.type === 'image' || l.type === 'video' ? l.alt : '';
      if (words && keyWords(words).length) {
        const ins = (l.clips || []).filter((c) => dirOf(c) !== 'out');
        const outs = (l.clips || []).filter((c) => dirOf(c) === 'out');
        const landed = Math.max(s, ...ins.map((c) => off + c.start + c.duration)) + 0.2;
        const gone = Math.min(e, ...outs.map((c) => off + c.start));
        texts.push({ text: String(words).replace(/\s+/g, ' ').trim(), layer: l.id, at: r2(Math.min(landed, e - 0.05)), until: r2(gone), keys: keyWords(words) });
      }
      if (l.type === 'group') walk(l.layers, s, e);
    }
  };
  const dur = Number(scene.duration) || 6;
  walk(scene.layers, 0, dur);
  const spoken = [];
  for (const a of scene.audio || []) {
    if (!Array.isArray(a.words) || a.role === 'music' || a.role === 'sfx') continue;
    for (const w of a.words) spoken.push({ w: w.w, t: r2(a.start + (w.t - (a.offset || 0))), d: w.d ?? 0.3 });
  }
  spoken.sort((x, y) => x.t - y.t);
  return { texts, spoken, duration: dur };
}

/** Where the scene shows or says each point: { point, shown: {at, text, layer} | null, said: {at, words} | null }. */
export function matchBrief(scene, brief) {
  const { texts, spoken, duration } = sceneWords(scene);
  // Captions put the narration on screen: a point said under captions is shown too.
  const hasCaptions = (list) => (list || []).some((l) => l && !l.hidden && (l.type === 'captions' || hasCaptions(l.layers)));
  const captioned = hasCaptions(scene.layers);
  // Short points need every word but one (both when two); long ones half, since a scene words things its own way.
  const need = (keys) => (keys.length <= 2 ? keys.length : keys.length <= 4 ? keys.length - 1 : Math.ceil(keys.length / 2));
  return briefPoints(brief).map((point) => {
    const keys = keyWords(point);
    const hits = (have) => keys.filter((k) => have.has(k)).length;
    // On screen: the moment most of the point's words are up together (a label, a headline and a number at once).
    let shown = null;
    for (const t of texts) {
      const near = texts.filter((o) => o.at <= t.at + 0.05 && o.until > t.at);
      const have = new Set(near.flatMap((o) => o.keys));
      const n = hits(have);
      if (n >= need(keys) && (!shown || n > shown.n || (n === shown.n && t.at < shown.at))) shown = { at: t.at, text: t.text, layer: t.layer, n };
    }
    // Said: a run of up to 14 spoken words holding them.
    let said = null;
    for (let i = 0; i < spoken.length; i++) {
      const run = spoken.slice(i, i + 14);
      const have = new Set(run.flatMap((w) => keyWords(w.w)));
      const n = hits(have);
      if (n >= need(keys) && (!said || n > said.n)) {
        const last = [...run].reverse().find((w) => keyWords(w.w).some((k) => keys.includes(k))) || run[run.length - 1];
        said = { at: r2(Math.min(duration - 0.05, last.t + last.d + 0.2)), words: run.map((w) => w.w).join(' '), n };
      }
    }
    if (!shown && said && captioned) shown = { at: said.at, text: `${said.words} (captions)`, layer: null };
    return { point, keys, shown: shown && { at: shown.at, text: shown.text, layer: shown.layer }, said: said && { at: said.at, words: said.words } };
  });
}

/** The fastest moves from boxes sampled over time: [{ layer, at, speed (stage diagonals a second), box }]. */
export function fastestMoves(samples, { stage, step, top = 4, gap = 0.6, min = 0.8 } = {}) {
  const diag = Math.hypot(stage.w, stage.h);
  const peaks = [];
  for (const [layer, track] of Object.entries(samples)) {
    let best = null;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1], b = track[i];
      if (!a || !b || a.w * a.h < 16 || b.w * b.h < 16) continue;
      const move = Math.hypot(b.x + b.w / 2 - (a.x + a.w / 2), b.y + b.h / 2 - (a.y + a.h / 2)) + Math.abs(b.w - a.w) / 2 + Math.abs(b.h - a.h) / 2;
      const speed = move / diag / step;
      if (!best || speed > best.speed) best = { layer, at: r2(b.t), speed, box: b };
    }
    if (best && best.speed >= min) peaks.push(best);
  }
  peaks.sort((x, y) => y.speed - x.speed);
  const out = [];
  for (const p of peaks) {
    if (out.some((o) => Math.abs(o.at - p.at) < gap)) continue;
    out.push({ ...p, speed: r2(p.speed) });
    if (out.length >= top) break;
  }
  return out.sort((x, y) => x.at - y.at);
}

/** The review folder: storyboard.jpg, fast-N.jpg, point-N.jpg and review.md. */
export async function sceneReview(scene, opts = {}) {
  const out = resolve(opts.out || 'review');
  mkdirSync(out, { recursive: true });
  const width = opts.width || 960;
  const brief = matchBrief(scene, opts.brief);
  return withLocalMedia(scene, async (sc) => {
    const base = await playerBase(opts.player);
    const bp = (sc.stage?.breakpoints || [])[0];
    const aspect = bp ? bp.aspect[0] / bp.aspect[1] : 16 / 9;
    const height = Math.round(width / aspect);
    const dur = Number(sc.duration) || 6;
    const { browser } = await launchRenderer();
    try {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
      await page.setContent(glWatchHtml(pageHtml(sc, base, { composite: true })), { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 45000 }).catch(() => {});
      const bad = await page.evaluate(() => window.__error || '');
      if (bad) throw new Error(`The scene did not play: ${bad}`);
      const seek = async (t) => {
        await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, t);
        await page.waitForFunction(() => [...document.querySelectorAll('video')].every((v) => !v.seeking && v.readyState >= 2), null, { timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(80);
      };
      const issues = await page.evaluate((s) => (window.UnysonPlusScene.lintScene ? window.UnysonPlusScene.lintScene(s).map((i) => `${i.severity}: ${i.message}`) : []), sc).catch(() => []);

      // 1. Storyboard: 16 frames, the middle of 16 equal slices, on one sheet.
      const N = 16;
      const shots = [];
      for (let i = 0; i < N; i++) {
        const t = r2(((i + 0.5) / N) * dur);
        await seek(t);
        shots.push({ t, data: (await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64') });
      }
      const cols = aspect >= 1 ? 4 : 8;
      const cell = aspect >= 1 ? 400 : 200;
      const sheet = await browser.newPage({ viewport: { width: cols * cell + (cols + 1) * 8, height: 400 }, deviceScaleFactor: 1 });
      await sheet.setContent(`<style>body{margin:0;background:#111;font:600 13px system-ui;color:#ddd}.g{display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:8px;padding:8px}figure{margin:0}img{width:100%;display:block;border-radius:3px}figcaption{padding:3px 0 2px}</style><div class="g">${shots.map((s) => `<figure><img src="data:image/jpeg;base64,${s.data}"><figcaption>${s.t} s</figcaption></figure>`).join('')}</div>`);
      const storyboard = join(out, 'storyboard.jpg');
      await sheet.screenshot({ path: storyboard, type: 'jpeg', quality: 78, fullPage: true });
      await sheet.close();

      // 2. The fastest moves: every layer's box sampled every 1/20 s (up to 2,400 samples), the peak of each.
      const step = dur > 120 ? dur / 2400 : 0.05;
      const samples = await page.evaluate(({ dur, step }) => {
        const tracks = {};
        // The player moves a layer's inner box (.upw-li), not the layer itself; seen = its opacity through every parent.
        const els = [...document.querySelectorAll('[data-layer]')].filter((e) => e.dataset.ref === undefined);
        const seen = (el) => {
          let o = 1;
          for (let e = el; e && e !== document.body; e = e.parentElement) {
            const cs = getComputedStyle(e);
            if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
            o *= Number(cs.opacity);
            if (o < 0.05) return 0;
          }
          return o;
        };
        for (let t = 0; t <= dur + 1e-6; t += step) {
          window.P.seek(t);
          for (const layer of els) {
            const id = layer.dataset.layer;
            const el = layer.querySelector(':scope > .upw-li') || layer;
            const r = el.getBoundingClientRect();
            const on = seen(el) > 0.05 && r.width > 0 && r.height > 0;
            (tracks[id] ||= []).push(on ? { t: Math.round(t * 100) / 100, x: r.x, y: r.y, w: r.width, h: r.height } : null);
          }
        }
        return tracks;
      }, { dur, step });
      // One close-up per moment: a group carrying its children peaks at the same time, so only the fastest is kept.
      const moves = fastestMoves(samples, { stage: { w: width, h: height }, step, top: opts.fast ?? 4 });
      const names = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-layer]')].map((e) => [e.dataset.layer, e.getAttribute('aria-label') || ''])));
      const nameOf = (id) => {
        const find = (list) => { for (const l of list || []) { if (l.id === id) return l; const k = find(l.layers); if (k) return k; } return null; };
        const l = find(sc.layers);
        if (!l) return names[id] || id;
        if (l.name) return l.name;
        if (l.type === 'text') return `"${String(l.text).slice(0, 40)}"`;
        if (l.alt) return `the ${l.type} "${String(l.alt).slice(0, 40)}"`;
        const file = typeof l.src === 'string' && !l.src.startsWith('data:') ? l.src.split(/[\\/]/).pop().slice(0, 40) : '';
        return file ? `the ${l.type} ${file}` : `the ${l.type} ${id}`;
      };
      const fast = [];
      for (const [i, m] of moves.entries()) {
        await seek(m.at);
        const box = await page.evaluate((id) => { const l = document.querySelector(`[data-layer="${CSS.escape(id)}"]`); const e = l && (l.querySelector(':scope > .upw-li') || l); const r = e && e.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; }, m.layer) || m.box;
        const pw = Math.max(box.w * 1.6, width * 0.3), ph = Math.max(box.h * 1.6, height * 0.3);
        const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
        const clip = { x: Math.max(0, Math.min(width - Math.min(pw, width), cx - pw / 2)), y: Math.max(0, Math.min(height - Math.min(ph, height), cy - ph / 2)), width: Math.min(pw, width), height: Math.min(ph, height) };
        const file = join(out, `fast-${i + 1}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 82, clip });
        fast.push({ file, at: m.at, layer: m.layer, name: nameOf(m.layer), speed: m.speed });
      }

      // 3. One frame per point of the brief, at the moment it is shown (else said), with the layout measured on it.
      const points = [];
      const layout = [];
      for (const [i, p] of brief.entries()) {
        const at = p.shown?.at ?? p.said?.at;
        let file = null;
        if (at != null) {
          await seek(at);
          file = join(out, `point-${i + 1}.jpg`);
          await page.screenshot({ path: file, type: 'jpeg', quality: 78 });
          const found = await page.evaluate((s) => (window.UnysonPlusScene.layoutIssues ? window.UnysonPlusScene.layoutIssues(window.P.canvas(), window.P.scene, s) : []), at).catch(() => []);
          for (const f of found) layout.push(`${f.severity} at ${at}s: ${f.message}`);
        }
        points.push({ ...p, file, at: at ?? null });
      }
      const missing = points.filter((p) => !p.shown && !p.said);
      const onlySaid = points.filter((p) => !p.shown && p.said);
      const findings = [
        ...missing.map((p) => ({ severity: 'warn', message: `The brief's point "${p.point}" is not shown or said anywhere in the scene.` })),
        ...onlySaid.map((p) => ({ severity: 'info', message: `The brief's point "${p.point}" is only said (at ${p.said.at} s), never shown: put its key words on screen too, for viewers watching without sound.` })),
      ];

      const md = [
        `# Review`, '',
        `![Storyboard](storyboard.jpg)`, '', `Storyboard: ${N} frames, one every ${r2(dur / N)} s.`, '',
        '## Fastest moves', '',
        ...(fast.length ? fast.map((f, i) => `${i + 1}. ${f.name} at ${f.at} s, ${f.speed} screen diagonals a second: fast-${i + 1}.jpg`) : ['Nothing moves fast.']), '',
        '## The brief', '',
        ...(points.length ? points.map((p, i) => `${i + 1}. ${p.point}: ${p.shown ? `shown at ${p.shown.at} s ("${p.shown.text.slice(0, 80)}")` : p.said ? `only said, at ${p.said.at} s` : '**not in the scene**'}${p.file ? `, point-${i + 1}.jpg` : ''}`) : ['No brief given (--brief): give its points to get a frame for each and to find the ones the scene leaves out.']), '',
        ...(findings.length ? ['## Findings', '', ...findings.map((f) => `- ${f.severity}: ${f.message}`), ''] : []),
        ...(layout.length ? ['## Layout (on the brief frames)', '', ...layout.map((l) => `- ${l}`), ''] : []),
        ...(issues.length ? ['## Check scene', '', ...issues.map((l) => `- ${l}`), ''] : []),
      ].join('\n');
      const report = join(out, 'review.md');
      writeFileSync(report, md);
      return { dir: out, storyboard, frames: shots.map((s) => s.t), fast, points, findings, layout, issues, report };
    } finally {
      await browser.close();
    }
  });
}
