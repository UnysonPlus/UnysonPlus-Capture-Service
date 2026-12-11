// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
/**
 * Check scene's second look: what a viewer can really see, measured on the rendered picture.
 *
 *   words    Every text is photographed with and without its words. The difference is the ink a viewer sees, so words
 *            too close in colour to what is behind them (a photo, footage, a gradient) and words hidden behind another
 *            layer are both found, whatever draws the background.
 *   orphans  A headline that wraps and leaves one short word alone on its last line.
 *   promises A layer's `expect` (on screen by, held for, gone by, inside the picture), followed through the whole scene.
 *
 * The moments photographed are chosen from a sweep of the scene, so every text is seen while it is fully up.
 */
import { PNG } from 'pngjs';

const r2 = (n) => Math.round(n * 100) / 100;
const MAX_SHOTS = 30;

/* ------------------------------------------------------------------ in the page */

/** Plays through the scene and notes, at every step, which layers are fully up, and where. Runs in the page. */
function sweepInPage({ from, to, step, ids }) {
  const P = window.P, S = P.canvas().getBoundingClientRect();
  const want = new Set(ids), out = {};
  const seen = (el, stop) => {
    let o = 1;
    for (let e = el; e && e !== stop; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      o *= Number(cs.opacity);
      if (o < 0.02) return 0;
    }
    return o;
  };
  // A wipe or an iris under way, on the layer or any group it is in: not up yet. Any other outline in motion (a soft
  // wipe, a torn edge) is told by its shape changing from step to step, so its text goes along in the row.
  const cut = (el) => {
    let note = '';
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e), cp = cs.clipPath, mk = cs.maskImage || cs.webkitMaskImage;
      if (cp && cp !== 'none') {
        note += cp;
        const ins = /^inset\(([^)]*?)(?: round .*)?\)/.exec(cp), cir = /^(?:circle|ellipse)\(([\d.]+)(%|px)/.exec(cp);
        if (ins) {
          const v = ins[1].trim().split(/\s+/).map((x) => (x.endsWith('px') ? (parseFloat(x) / (e.offsetWidth || 1)) * 100 : parseFloat(x)));
          if (v.some((n) => n > 2)) return null;
        }
        if (cir && Number(cir[1]) < (cir[2] === '%' ? 70 : Math.hypot(e.offsetWidth, e.offsetHeight) / 2)) return null;
      }
      if (mk && mk !== 'none') note += mk.slice(0, 400) + (cs.maskPosition || '') + (cs.maskSize || '');
    }
    return note;
  };
  // The layers' elements stay the same through the scene, unless the player rebuilds one.
  const find = () => [...document.querySelectorAll('[data-layer]')].filter((e) => want.has(e.dataset.layer) && e.dataset.hidden === undefined && e.dataset.ref === undefined);
  const bar = window.UPW_SEEN || (window.UPW_SEEN = {}); // each layer's own opacity, so a 70% layer counts as up at 70%
  for (let k = Math.round(from / step); k * step <= to + 1e-6; k++) {
    P.seek(k * step);
    for (const el of find()) {
      const id = el.dataset.layer, o = seen(el, document.body);
      if (o < 0.05) continue;
      const row = out[id] || (out[id] = []);
      let up = o >= 0.9 * (bar[id] ?? 1), box = null;
      const outline = up ? cut(el.querySelector('.upw-txt, .upw-cap, .upw-li') || el) : '';
      if (outline === null) up = false;
      const words = [...el.querySelectorAll('.upw-txt .upw-w')];
      if (words.length) {
        // Every word in: its wrapper and its first and last letter.
        for (const w of words) {
          if (!up) break;
          const cs = w.querySelectorAll('.upw-c'), wi = w.firstElementChild;
          for (const c of [cs[0], cs[cs.length - 1]]) if (c && seen(c, el) < 0.9) { up = false; break; }
          // Still behind its mask (a rise): its letters sit outside the wrapper that hides what overflows.
          const ws = getComputedStyle(w);
          if (up && wi && (ws.overflow !== 'visible' || ws.clipPath !== 'none')) {
            const a = w.getBoundingClientRect();
            for (const c of cs.length ? [cs[0], cs[cs.length - 1]] : [wi]) {
              const b = c.getBoundingClientRect();
              if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < b.height * 0.95) up = false;
            }
          }
        }
        const rs = words.map((w) => (w.firstElementChild || w).getBoundingClientRect()); // the part that moves as a word arrives
        box = [Math.min(...rs.map((r) => r.left)), Math.min(...rs.map((r) => r.top)), Math.max(...rs.map((r) => r.right)), Math.max(...rs.map((r) => r.bottom))];
      } else {
        const r = (el.querySelector('.upw-li') || el).getBoundingClientRect();
        // A group's frame has no size of its own when nothing in it does.
        box = [r.left, r.top, r.right, r.bottom];
      }
      let mark = 0;
      for (const ch of outline || '') mark = (mark * 31 + ch.charCodeAt(0)) | 0;
      row.push([k, up ? 1 : 0, ...box.map((v, i) => Math.round(((v - (i % 2 ? S.top : S.left)) / S.width) * 10000) / 100), mark]);
    }
  }
  return { rows: out, h: (S.height / S.width) * 100 };
}

/** Every word of the given texts on the frame now: its box, colour, size and how much ink it should show. Runs in the page. */
function wordsInPage(ids) {
  const want = new Set(ids), out = [];
  const cv = window.UPW_INK || (window.UPW_INK = document.createElement('canvas')), g = cv.getContext('2d', { willReadFrequently: true });
  const memo = window.UPW_INKS || (window.UPW_INKS = new Map());
  const ink = (font, text) => {
    const key = `${font}|${text}`;
    if (memo.has(key)) return memo.get(key);
    g.font = font;
    const m = g.measureText(text), size = parseFloat(/([\d.]+)px/.exec(font)?.[1] || '16');
    cv.width = Math.ceil(m.width + size); cv.height = Math.ceil(size * 2);
    g.font = font; g.fillStyle = '#000'; g.fillText(text, size / 2, size * 1.4);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) n += d[i];
    memo.set(key, n / 255);
    return n / 255;
  };
  const add = (el, host, leaf, id) => {
    let text = (leaf.textContent || '').trim();
    if (text.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return;
    const cs = getComputedStyle(leaf);
    let o = 1;
    for (let e = leaf; e && e !== document.body; e = e.parentElement) { const c = getComputedStyle(e); if (c.visibility === 'hidden' || c.display === 'none') return; o *= Number(c.opacity); }
    if (o < 0.85) return;
    if (cs.textTransform === 'uppercase') text = text.toUpperCase();
    const r = leaf.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || !leaf.offsetHeight) return;
    const fill = cs.webkitTextFillColor || cs.color;
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(fill);
    let painted = false; // letters filled with a gradient or a picture
    for (let e = leaf; e && e !== host.parentElement; e = e.parentElement) { const c = getComputedStyle(e); if (c.backgroundClip === 'text' || c.webkitBackgroundClip === 'text') painted = true; }
    const px = parseFloat(cs.fontSize), scale = r.height / leaf.offsetHeight;
    out.push({
      id, text, box: [r.left, r.top, r.right, r.bottom], size: px * scale,
      color: m && !painted && Number(m[4] ?? 1) >= 0.6 ? [Number(m[1]), Number(m[2]), Number(m[3])] : null,
      ink: ink(`${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`, text) * scale * scale,
    });
  };
  const orphans = {};
  for (const el of document.querySelectorAll('[data-layer]')) {
    const id = el.dataset.layer;
    if (!want.has(id) || el.dataset.hidden !== undefined || el.dataset.ref !== undefined) continue;
    const txt = el.querySelector('.upw-txt'), cap = el.querySelector('.upw-cap');
    const before = out.length;
    if (txt) for (const w of txt.querySelectorAll('.upw-w')) add(el, txt, w.querySelector('.upw-wi') || w, id);
    else if (cap) for (const w of cap.children) add(el, cap, w, id);
    if (txt && out.length > before && window.UnysonPlusScene.orphanOf) { const a = window.UnysonPlusScene.orphanOf(el); if (a) orphans[id] = a; }
  }
  return { words: out, orphans, short: Math.min(innerWidth, innerHeight) };
}

/* ------------------------------------------------------------------ the pictures */

const lin = new Float64Array(256).map((_, v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
const lum = (r, g, b) => 0.2126 * lin[r] + 0.7152 * lin[g] + 0.0722 * lin[b];
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const quantile = (list, q) => { if (!list.length) return 0; list.sort((x, y) => x - y); return list[Math.min(list.length - 1, Math.floor(list.length * q))]; };

/**
 * How well one word shows: `shown`, the share of its ink that can be seen, and `contrast`, its letters against what is
 * round them (a shadow or outline counts) or behind them, whichever is kinder. A: the frame; B: without the words.
 */
export function wordSeen(w, A, B) {
  const W = A.width, H = A.height, pad = 3;
  const x0 = Math.max(0, Math.floor(w.box[0]) - pad), x1 = Math.min(W, Math.ceil(w.box[2]) + pad);
  const y0 = Math.max(0, Math.floor(w.box[1]) - pad), y1 = Math.min(H, Math.ceil(w.box[3]) + pad);
  const bw = x1 - x0, bh = y1 - y0;
  if (bw < 4 || bh < 4) return null;
  const a = A.data, b = B.data, cover = new Float32Array(bw * bh);
  let ink = 0, most = 0;
  const diff = (i) => Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
  if (!w.color) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) most = Math.max(most, diff((y * W + x) * 4));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      let c = 0;
      if (w.color) {
        // How far the pixel has gone from the background (B) towards the letters' own colour.
        const dx = w.color[0] - b[i], dy = w.color[1] - b[i + 1], dz = w.color[2] - b[i + 2], len = dx * dx + dy * dy + dz * dz;
        if (len > 900) c = Math.max(0, Math.min(1, ((a[i] - b[i]) * dx + (a[i + 1] - b[i + 1]) * dy + (a[i + 2] - b[i + 2]) * dz) / len));
        if (c < 0.12) c = 0;
      } else if (most > 24) c = diff(i) / most;
      cover[(y - y0) * bw + (x - x0)] = c;
      ink += c;
    }
  }
  const letters = [], near = [], behind = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const k = y * bw + x, i = ((y + y0) * W + x + x0) * 4;
      behind.push(lum(b[i], b[i + 1], b[i + 2]));
      if (cover[k] > 0.75) { letters.push(lum(a[i], a[i + 1], a[i + 2])); continue; }
      if (cover[k] > 0.2) continue;
      let by = false;
      for (let v = -3; v <= 3 && !by; v++) for (let h = -3; h <= 3; h++) { const yy = y + v, xx = x + h; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw && cover[yy * bw + xx] > 0.75) { by = true; break; } }
      if (by) near.push(lum(a[i], a[i + 1], a[i + 2]));
    }
  }
  const own = letters.length > 4 ? quantile(letters, 0.5) : w.color ? lum(...w.color.map(Math.round)) : null;
  if (own === null) return null;
  // The harder third of what surrounds the word decides: a word is only as readable as its worst part.
  const c = (list) => quantile(list.map((l) => ratio(own, l)), 0.3);
  return { shown: w.color && w.ink > 12 ? ink / w.ink : 1, contrast: letters.length > 4 ? Math.max(c(near), c(behind)) : c(behind), behind: c(behind) };
}

/** The fewest moments that see every stretch: [from, to] windows, each needing one photo inside it. */
export function pickMoments(windows, max = MAX_SHOTS) {
  const out = [];
  for (const [a, b] of [...windows].sort((x, y) => x[1] - y[1])) {
    if (out.some((t) => t >= a - 1e-6 && t <= b + 1e-6)) continue;
    out.push(b);
  }
  if (out.length <= max) return out;
  return Array.from({ length: max }, (_, i) => out[Math.floor((i * out.length) / max)]);
}

/* ------------------------------------------------------------------ the check */

const flat = (layers, out = []) => { for (const l of layers || []) { out.push(l); if (l.type === 'group') flat(l.layers, out); } return out; };

/** A layer's promises against what the sweep saw: [{ severity, t, layerId, message }]. */
export function promiseIssues(layers, rows, step, duration, h, nameOf) {
  const out = [];
  for (const l of layers) {
    const x = l.expect;
    if (!x) continue;
    const row = rows[l.id] || [];
    const name = nameOf(l);
    const add = (t, message) => out.push({ kind: 'expect', severity: 'warn', t: r2(Math.max(0, Math.min(t, duration))), layerId: l.id, message });
    const up = row.filter((r) => r[1]);
    if (!up.length) { if (x.inBy !== undefined || x.hold !== undefined || x.inFrame) add(x.inBy ?? 0, `${name} must be seen, but is never fully on screen.`); } else {
      const first = up[0][0] * step;
      if (x.inBy !== undefined && first > x.inBy + step + 0.01) add(x.inBy, `${name} must be on screen by ${r2(x.inBy)} s, but is only fully there at ${r2(first)} s.`);
      let best = 0, run = 0, at = first;
      for (let i = 0; i < up.length; i++) { run = i && up[i][0] === up[i - 1][0] + 1 ? run + 1 : 1; if (run > best) { best = run; at = up[i - run + 1][0] * step; } }
      const held = best * step;
      if (x.hold !== undefined && held < x.hold - step - 0.01) add(at, `${name} must stay up for ${r2(x.hold)} s, but is fully on screen for ${r2(held)} s.`);
      if (x.inFrame) {
        const cut = up.filter((r, i) => i && i < up.length - 1 && Math.abs(r[2] - up[i - 1][2]) < 0.6 && Math.abs(r[3] - up[i - 1][3]) < 0.6)
          .find((r) => r[2] < -0.5 || r[3] < -0.5 || r[4] > 100.5 || r[5] > h + 0.5);
        if (cut) add(cut[0] * step, `${name} must stay inside the picture, but is cut off by its edge.`);
      }
    }
    if (x.goneBy !== undefined) {
      const late = row.filter((r) => r[0] * step > x.goneBy + step + 0.01);
      if (late.length) add(late[0][0] * step, `${name} must be gone by ${r2(x.goneBy)} s, but ${late[late.length - 1][0] * step >= duration - 2 * step ? 'is still there at the end' : `is on screen until ${r2(late[late.length - 1][0] * step)} s`}.`);
    }
  }
  return out;
}

/**
 * Measures a scene already mounted in a page (studio-render's pageHtml: window.P). Returns
 * [{ kind: 'contrast' | 'hidden' | 'orphan' | 'expect', severity, t, layerId, message }].
 */
export async function seenIssues(page, scene, opts = {}) {
  const bps = scene.stage?.breakpoints || [];
  // A video: the shape it is made in. A web scene: its widest layout, and its narrowest (a phone).
  const shapes = bps.length < 2 || scene.mode === 'video' ? bps.slice(0, 1) : [bps[0], [...bps].sort((a, b) => (a.minWidth || 0) - (b.minWidth || 0))[0]].filter((b, i, all) => all.indexOf(b) === i);
  const found = [];
  for (const [n, bp] of shapes.entries()) {
    const aspect = bp?.aspect ? bp.aspect[0] / bp.aspect[1] : 16 / 9;
    const narrow = n > 0;
    const width = narrow ? Math.min(420, bps.map((b) => b.minWidth || 0).filter(Boolean).sort((a, b) => a - b)[0] ? Math.max(360, Math.min(...bps.map((b) => b.minWidth || 0).filter(Boolean)) - 1) : 420) : Math.round(aspect >= 1 ? Math.min(1280, Math.max(720 * aspect, (bp?.minWidth || 0) + 1)) : 720);
    const part = await measureShape(page, scene, { width, height: Math.round(width / aspect), max: narrow ? 12 : MAX_SHOTS, ...opts });
    const where = narrow ? ` (${bp.label || bp.id} layout)` : '';
    for (const i of part) if (!found.some((f) => f.kind === i.kind && f.layerId === i.layerId && f.word === i.word)) found.push({ ...i, message: where ? i.message.replace(/([.]?)$/, `${where}$1`) : i.message });
  }
  return found;
}

async function measureShape(page, scene, { width, height, max }) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(300);
  // The scene as it plays: lists written out as their copies, pinned words on their times.
  const playing = await page.evaluate(() => JSON.parse(JSON.stringify(window.P.scene, (k, v) => (k === 'src' && typeof v === 'string' ? '' : k === 'levels' || k === 'words' || k === 'beats' || k === 'envelope' ? undefined : v)))).catch(() => null) || scene;
  const layers = flat(playing.layers);
  const byId = new Map(layers.map((l) => [l.id, l]));
  const duration = Number(playing.duration) || 6;
  const step = duration > 120 ? 0.2 : 0.1;
  const nameOf = (l) => (l.name && l.name !== l.id ? l.name : l.type === 'text' ? `"${String(l.text).split('\n')[0].slice(0, 30)}"` : l.id);
  const texts = layers.filter((l) => l.type === 'text' || l.type === 'captions');
  const ids = [...new Set([...texts, ...layers.filter((l) => l.expect)].map((l) => l.id))];
  if (!ids.length) return [];

  // Follow every text and every promised layer through the scene (in short pieces, so a long scene can't time out).
  await page.evaluate((o) => { window.UPW_SEEN = o; }, Object.fromEntries(layers.map((l) => [l.id, l.opacity ?? 1])));
  const rows = {};
  let h = (height / width) * 100;
  for (let from = 0; from < duration; from = r2(from + 10)) {
    const s = await page.evaluate(sweepInPage, { from, to: Math.min(duration - 0.02, from + 10 - step), step, ids });
    h = s.h;
    for (const [id, list] of Object.entries(s.rows)) (rows[id] ||= []).push(...list);
  }
  const issues = promiseIssues(layers, rows, step, duration, h, nameOf);

  // Photograph each text while it is up and still: in the middle of every stretch, and near both ends of a long one
  // (the picture behind it changes).
  const windows = [], still = {};
  for (const l of texts) {
    // Up and still: the same as a step before, and (for text) a step after too, so nothing is caught as it arrives or goes.
    const same = (a, b) => a && b && a[1] && b[1] && Math.abs(a[0] - b[0]) === 1 && [2, 3, 4, 5].every((n) => Math.abs(a[n] - b[n]) < 0.6) && a[6] === b[6];
    const row = (rows[l.id] || []).filter((r, i, all) => same(r, all[i - 1]) && (l.type === 'captions' || same(r, all[i + 1])));
    still[l.id] = row;
    for (let i = 0; i < row.length;) {
      let j = i;
      while (j + 1 < row.length && row[j + 1][0] === row[j][0] + 1) j++;
      const a = row[i][0] * step, b = row[j][0] * step, len = b - a;
      const spots = l.type === 'captions' ? Array.from({ length: Math.ceil(len / 2) || 1 }, (_, k) => k * 2 + Math.min(1, len / 2)) : len > 2.5 ? [len * 0.12, len / 2, len * 0.88] : [len / 2];
      for (const s of spots) windows.push([Math.max(a, a + s - 0.25), Math.min(b, a + s + 0.25)]);
      i = j + 1;
    }
  }
  const worst = new Map(); // layer → its worst find
  for (const t of pickMoments(windows.map(([a, b]) => [r2(a), r2(b)]), max)) {
    await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, t);
    const ok = await page.waitForFunction(() => [...document.querySelectorAll('video')].every((v) => !v.seeking && v.readyState >= 2), null, { timeout: 4000 }).then(() => true).catch(() => false);
    if (ok) await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, t);
    const near = (l) => (still[l.id] || []).some((r) => Math.abs(r[0] * step - t) < step * 0.6);
    const now = texts.filter(near).map((l) => l.id);
    if (!now.length) continue;
    const { words, orphans, short } = await page.evaluate(wordsInPage, now);
    for (const [id, word] of Object.entries(orphans)) {
      const big = Math.max(0, ...words.filter((w) => w.id === id).map((w) => w.size)) >= short * 0.045;
      if (big && !issues.some((i) => i.kind === 'orphan' && i.layerId === id)) issues.push({ kind: 'orphan', severity: 'info', t, layerId: id, message: `${nameOf(byId.get(id))} wraps and leaves "${word}" alone on its last line. Make the box wider, the text a little smaller, or break the line where you want it.` });
    }
    const shoot = async () => PNG.sync.read(await page.screenshot({ type: 'png' }));
    const A = await shoot();
    await page.evaluate(() => { const s = document.createElement('style'); s.id = 'upw-seen-off'; s.textContent = '.upw-txt,.upw-txt *,.upw-cap,.upw-cap *{visibility:hidden!important}'; document.head.appendChild(s); });
    const B = await shoot();
    await page.evaluate(() => document.getElementById('upw-seen-off')?.remove());
    for (const w of words) {
      if (w.box[2] < 2 || w.box[0] > width - 2 || w.box[3] < 2 || w.box[1] > height - 2) continue; // off the stage: the layout check's
      const s = wordSeen(w, A, B);
      if (!s) continue;
      const large = w.size >= short * 0.035;
      const blends = s.contrast < (large ? 2 : 2.6);
      let find = null;
      if (s.shown < 0.5 && s.behind >= 1.6) find = { kind: 'hidden', severity: 'warn', bad: 10 - s.shown * 10, how: s.shown < 0.15 ? 'is hidden behind something' : 'is partly hidden behind something' };
      else if (blends) find = { kind: 'contrast', severity: 'warn', bad: 5 - s.contrast };
      else if (s.contrast < (large ? 2.8 : 3.4)) find = { kind: 'contrast', severity: 'info', bad: 1 - s.contrast / 10 };
      if (!find) continue;
      const was = worst.get(w.id);
      const words2 = words.filter((o) => o.id === w.id).length;
      if (!was || find.bad > was.bad) worst.set(w.id, { ...find, t, word: w.text, of: words2, contrast: s.contrast, large });
    }
  }
  for (const [id, f] of worst) {
    const l = byId.get(id);
    const which = f.of > 1 || l.type === 'captions' ? `"${f.word}" in ${nameOf(l)}` : nameOf(l);
    issues.push(f.kind === 'hidden'
      ? { kind: 'hidden', severity: 'warn', t: f.t, layerId: id, message: `${which} ${f.how}. Bring it to the front, move it, or change when one of them is on screen.` }
      : { kind: 'contrast', severity: f.severity, t: f.t, layerId: id, message: `${which} is ${f.severity === 'warn' ? 'hard to read' : 'a little faint'}: its colour is close to what is behind it (contrast ${f.contrast.toFixed(1)} to 1; aim for ${f.large ? 3 : '4.5'}). Darken the picture behind it, add a shadow, or change the colour.` });
  }
  return tidy(issues);
}

/** The same find on many layers (forty caption lines) as a few lines and a count. */
function tidy(issues) {
  const out = [], count = {};
  for (const i of issues.sort((a, b) => (a.severity === b.severity ? a.t - b.t : a.severity === 'warn' ? -1 : 1))) {
    const key = `${i.kind}:${i.severity}`;
    count[key] = (count[key] || 0) + 1;
    if (i.kind === 'expect' || count[key] <= 5) out.push(i);
  }
  for (const [key, n] of Object.entries(count)) if (!key.startsWith('expect') && n > 5) { const last = out.filter((i) => `${i.kind}:${i.severity}` === key).pop(); last.message += ` (and ${n - 5} more like this)`; }
  return out;
}
