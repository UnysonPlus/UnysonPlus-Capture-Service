// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
/**
 * Check scene's second look: what a viewer can really see, measured on the rendered picture.
 *
 *   words    Every text is photographed with and without its words. The difference is the ink a viewer sees, so words
 *            too close in colour to what is behind them (a photo, footage, a gradient) and words hidden behind another
 *            layer are both found, whatever draws the background.
 *   orphans  A headline that wraps and leaves one short word alone on its last line.
 *   clipped  Letters cut off by a clip round them (a Rise word mask, a box that hides its overflow): accents on capitals,
 *            the tails of g and y, as tight line heights and translations bring.
 *   promises A layer's `expect` (on screen by, held for, gone by, inside the picture), followed through the whole scene.
 *   looks    A video's picture with its words hidden, sampled through the scene: a stretch where it hardly changes, and a
 *            scene whose beats nearly all look the same (the same wall, only the words change).
 *   fonts    Every font a text asks for: its file loaded, the weight exists, and each letter is drawn from it (not from a
 *            fallback because the font has no glyph for it, as happens with a translation).
 *   cost     The scene played live, every frame timed: stretches that cannot keep the screen's pace (a web scene's
 *            visitors see them stutter; a video's preview stutters and its export is slower), and the layer to blame.
 *   webgl    Shaders that do not compile or link, WebGL refused or lost, layers the player could not build: each one a
 *            layer that is silently blank (needs the page made with glWatchHtml).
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
  // How far the word's ink reaches past the tightest clip around it (a Rise word mask, a box that hides its overflow):
  // [px cut at the top, px cut at the bottom, what cuts it]. The ink comes from the font's own glyph bounds at the
  // word's baseline, found with a zero-size probe.
  const clipCut = (leaf, text, font, scale) => {
    g.font = font;
    const m = g.measureText(text);
    const probe = document.createElement('span');
    probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;padding:0;margin:0;border:0';
    leaf.appendChild(probe);
    const base = probe.getBoundingClientRect().bottom;
    probe.remove();
    const top = base - m.actualBoundingBoxAscent * scale, bottom = base + m.actualBoundingBoxDescent * scale;
    let cTop = -Infinity, cBottom = Infinity, byTop = '', byBottom = '';
    for (let e = leaf; e && !e.classList.contains('upw-stage'); e = e.parentElement) {
      const c = getComputedStyle(e), r = e.getBoundingClientRect(), k = e.offsetHeight ? r.height / e.offsetHeight : 1;
      const what = c.clipPath !== 'none' && e.classList.contains('upw-w') ? 'mask' : 'box';
      let lo = null, hi = null;
      if (c.overflowY !== 'visible' && e !== leaf) { lo = r.top; hi = r.bottom; }
      const ins = /^inset\(([^)]*)\)/.exec(c.clipPath);
      if (ins) {
        const v = ins[1].split(/\s+round\s+/)[0].trim().split(/\s+/).map((s) => {
          const n = parseFloat(s);
          return s.endsWith('em') ? n * parseFloat(c.fontSize) * k : s.endsWith('%') ? (n / 100) * r.height : n * k;
        });
        const t0 = r.top + v[0], b0 = r.bottom - (v[2] ?? v[0]);
        lo = lo === null ? t0 : Math.max(lo, t0); hi = hi === null ? b0 : Math.min(hi, b0);
      }
      if (lo !== null && lo > cTop) { cTop = lo; byTop = what; }
      if (hi !== null && hi < cBottom) { cBottom = hi; byBottom = what; }
    }
    return [Math.max(0, cTop - top), Math.max(0, bottom - cBottom), byTop, byBottom];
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
      cut: clipCut(leaf, text, `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`, scale),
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
/**
 * A word whose letters are cut off by a clip (w.cut: [px at the top, px at the bottom, what cuts the top, the bottom]).
 * Returns null, or { severity, edge, part, by, share } for the worse edge: a cut under 4% of the letter size (or 1.5 px)
 * is anti-aliasing, not a cut; from 8% it is plain to see.
 */
export function clipFinding(w) {
  if (!w?.cut) return null;
  const [top, bottom, byTop, byBottom] = w.cut;
  const tol = Math.max(1.5, w.size * 0.04);
  const edge = top - tol >= bottom - tol ? 'top' : 'bottom';
  const px = edge === 'top' ? top : bottom;
  if (px <= tol) return null;
  const marks = [...String(w.text).normalize('NFD')].filter((c) => /\p{M}/u.test(c));
  const below = /[\u0316-\u0333\u0339-\u033c\u0345\u0347-\u0349\u034d\u034e\u0353-\u0356\u0359\u035a]/u;
  const part = edge === 'top'
    ? (marks.some((c) => !below.test(c)) ? 'the accents' : 'the tops of the letters')
    : (marks.some((c) => below.test(c)) ? 'the marks under the letters' : 'the tails of letters such as g, p and y');
  return { severity: px >= w.size * 0.08 ? 'warn' : 'info', edge, part, by: edge === 'top' ? byTop : byBottom, share: px / w.size };
}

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
 * [{ kind: 'contrast' | 'hidden' | 'orphan' | 'clipped' | 'expect' | 'look' | 'font' | 'webgl' | 'cost', severity, t, layerId?, message }].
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
    // Measured at this shape's own size, before the picture pace shrinks the window.
    if (!narrow && opts.cost !== false) found.push(...(await costIssues(page, scene).catch((e) => { console.error(`[studio-seen] cost: ${e.message}`); return []; })));
    for (const i of part) if (!found.some((f) => f.kind === i.kind && f.layerId === i.layerId && f.word === i.word)) found.push({ ...i, message: where ? i.message.replace(/([.]?)$/, `${where}$1`) : i.message });
    if (!narrow && scene.mode === 'video' && opts.looks !== false) found.push(...(await lookIssues(page, scene, { aspect }).catch((e) => { console.error(`[studio-seen] looks: ${e.message}`); return []; })));
  }
  if (opts.fonts !== false) found.push(...(await fontIssues(page, scene).catch((e) => { console.error(`[studio-seen] fonts: ${e.message}`); return []; })));
  // Last: by now the whole scene has been played through, so every shader has been compiled.
  found.push(...(await glIssues(page, scene).catch((e) => { console.error(`[studio-seen] webgl: ${e.message}`); return []; })));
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
  const cuts = new Map(); // layer → its worst cut-off letters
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
      const cut = clipFinding(w);
      if (cut && (!cuts.has(w.id) || cut.share > cuts.get(w.id).share)) cuts.set(w.id, { ...cut, t, word: w.text, of: words.filter((o) => o.id === w.id).length });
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
  for (const [id, c] of cuts) {
    const l = byId.get(id);
    const which = c.of > 1 || l.type === 'captions' ? `"${c.word}" in ${nameOf(l)}` : nameOf(l);
    const fix = c.by === 'mask'
      ? `the Rise's word mask leaves little room ${c.edge === 'top' ? 'above' : 'below'} the line. Give the text more line height, or set the Rise's mask off (params.mask: false).`
      : `the box it sits in hides what overflows. Make the box taller, the text smaller, or the line height larger.`;
    issues.push({ kind: 'clipped', severity: c.severity, t: c.t, layerId: id, message: `${c.part[0].toUpperCase()}${c.part.slice(1)} in ${which} are cut off (about ${Math.round(c.share * 100)}% of the letter size): ${fix}` });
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

/* ------------------------------------------------------------------ looks */

const LOOK_CUT = 0.075;   // this far from a look's first frame, the picture has become another look
const LOOK_SAME = 0.06;   // two looks this close are the same picture shown again
const LOOK_STILL = 0.008; // an average change per half second below this: nothing moves

/** A picture as a small grid of average colours: [r, g, b, r, g, b, ...] over cols x rows cells. */
export function lookOf(png, cols, rows) {
  const out = new Float32Array(cols * rows * 3), n = new Uint32Array(cols * rows);
  const { width: W, height: H, data } = png;
  for (let y = 0; y < H; y += 2) {
    const cy = Math.min(rows - 1, Math.floor((y * rows) / H));
    for (let x = 0; x < W; x += 2) {
      const c = cy * cols + Math.min(cols - 1, Math.floor((x * cols) / W)), i = (y * W + x) * 4;
      out[c * 3] += data[i]; out[c * 3 + 1] += data[i + 1]; out[c * 3 + 2] += data[i + 2]; n[c]++;
    }
  }
  for (let c = 0; c < n.length; c++) for (let k = 0; k < 3; k++) out[c * 3 + k] /= n[c] || 1;
  return out;
}

/** How different two looks are: 0 the same, 1 black against white everywhere. */
export function lookDistance(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i += 3) d += Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
  return d / (a.length / 3) / 441.7;
}

/** A new picture: the whole has moved far enough, or something big has come or gone (a photo over a fifth of the frame). */
export function isNewLook(a, b) {
  if (lookDistance(a, b) > LOOK_CUT) return true;
  let big = 0;
  for (let i = 0; i < a.length; i += 3) if (Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]) > 66) big++;
  return big / (a.length / 3) >= 0.12;
}

/**
 * Looks over time ([{ t, look }], evenly spaced) → the issues: a stretch that hardly changes, and a scene whose beats
 * nearly all look the same. Pure, so it can be tested without a browser.
 */
export function lookFindings(samples, step, duration) {
  if (samples.length < 4) return [];
  // Stretches: a new one starts when the picture has moved far enough from where the stretch began.
  const runs = [];
  for (const s of samples) {
    const cur = runs[runs.length - 1];
    if (cur && !isNewLook(s.look, cur.first)) { cur.move += lookDistance(s.look, cur.all[cur.all.length - 1]); cur.to = s.t; cur.all.push(s.look); }
    else runs.push({ from: s.t, to: s.t, first: s.look, all: [s.look], move: 0 });
  }
  for (const r of runs) {
    r.len = r.to - r.from + step;
    r.still = r.move / Math.max(1, r.all.length - 1) < LOOK_STILL; // nothing moves but the words (footage and camera moves do)
    r.mean = r.all[0].map((_, i) => r.all.reduce((a, l) => a + l[i], 0) / r.all.length);
  }
  const out = [];
  const r1 = (n) => Math.round(n * 10) / 10;
  // A long stretch: viewers of a short video expect the picture to change every few seconds.
  // A still picture tires sooner than a moving shot (footage, a camera move), which gets longer.
  // The closing stretch, when it is short enough to be an end card, is left alone: it is meant to hold.
  const card = (x) => x === runs[runs.length - 1] && runs.length > 1 && x.to >= duration - 2 * step && x.len <= 10;
  for (const r of runs.filter((x) => !card(x) && x.len >= (x.still ? 6 : 9)).sort((a, b) => b.len - a.len).slice(0, 3)) {
    const span = `from ${r1(r.from)} s to ${r1(Math.min(duration, r.to + step))} s (${r1(r.len)} s)`;
    out.push({ kind: 'look', severity: r.len >= (r.still ? 9 : 12) ? 'warn' : 'info', t: r2(r.from), message: r.still
      ? `The picture stands still ${span}: only the words change. Show something new about every 3 to 5 seconds: a photo or cut-out of what the words name, a piece of footage, another background, or a camera move.`
      : `The same shot stays on screen ${span}. Cut to another picture, angle or piece of footage partway through to keep the pace.` });
  }
  // Beats that all look alike: real beats (a second or more), grouped by how they look.
  const beats = runs.filter((r) => r.len >= 1);
  if (duration >= 15 && beats.length >= 3) {
    const fams = [];
    for (const b of beats) {
      const f = fams.find((x) => lookDistance(x.look, b.mean) <= LOOK_SAME);
      if (f) { f.beats.push(b); f.len += b.len; } else fams.push({ look: b.mean, beats: [b], len: b.len });
    }
    const big = fams.sort((a, b) => b.len - a.len)[0];
    const total = beats.reduce((a, b) => a + b.len, 0);
    if (big.beats.length >= 3 && big.len / total >= 0.6) {
      out.push({ kind: 'look', severity: big.len / total >= 0.75 ? 'warn' : 'info', t: r2(big.beats[1].from), message: `${big.beats.length} of the scene's ${beats.length} beats look the same behind the words (${Math.round((100 * big.len) / total)}% of the time; at ${big.beats.slice(0, 5).map((b) => `${r1(b.from)} s`).join(', ')}${big.beats.length > 5 ? ', ...' : ''}). A video of text on one background reads as basic: give the beats their own pictures, footage or backgrounds, and keep the shared look for the hook and the end card.` });
    }
  }
  return out;
}

/** Samples a video's picture with its words hidden, through the whole scene, and judges how much it changes. */
async function lookIssues(page, scene, { aspect }) {
  const duration = Number(scene.duration) || 6;
  if (duration < 8 || duration > 180) return []; // a loop or a long screencast: not a short video's pacing
  const step = duration > 90 ? 1 : 0.5;
  const width = aspect >= 1 ? 320 : 180, height = Math.round(width / aspect);
  const [cols, rows] = aspect >= 1 ? [16, Math.max(4, Math.round(16 / aspect))] : [Math.max(4, Math.round(16 * aspect)), 16];
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(200);
  await page.evaluate(() => { const s = document.createElement('style'); s.id = 'upw-look-off'; s.textContent = '.upw-txt,.upw-txt *,.upw-cap,.upw-cap *{visibility:hidden!important}'; document.head.appendChild(s); });
  const samples = [];
  try {
    for (let t = 0; t < duration - 0.05; t = r2(t + step)) {
      await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, t);
      const ok = await page.waitForFunction(() => [...document.querySelectorAll('video')].every((v) => !v.seeking && v.readyState >= 2), null, { timeout: 3000 }).then(() => true).catch(() => false);
      if (ok) await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, t);
      samples.push({ t, look: lookOf(PNG.sync.read(await page.screenshot({ type: 'png' })), cols, rows) });
    }
  } finally {
    await page.evaluate(() => document.getElementById('upw-look-off')?.remove()).catch(() => {});
  }
  return lookFindings(samples, step, duration);
}

/* ------------------------------------------------------------------ fonts */

/**
 * Every font the scene's texts ask for (family, weight, style) with the letters set in it, and what the page really
 * has: the font's files and their state, whether it comes from this computer instead, and the letters that are drawn
 * from another font because this one has no glyph for them. Runs in the page. capWords: the words captions will show.
 */
async function fontsInPage(capWords) {
  const GENERIC = /^(system-ui|-apple-system|blinkmacsystemfont|sans-serif|serif|monospace|cursive|fantasy|math|emoji|ui-[a-z-]+)$/i;
  const groups = new Map();
  const note = (id, leaf, text) => {
    const cs = getComputedStyle(leaf);
    const family = (cs.fontFamily.split(',')[0] || '').trim().replace(/^["']|["']$/g, '');
    if (!family || GENERIC.test(family)) return;
    if (cs.textTransform === 'uppercase') text = text.toUpperCase();
    const weight = Number(cs.fontWeight) || 400, style = cs.fontStyle === 'normal' ? 'normal' : 'italic';
    const key = `${family}|${weight}|${style}`;
    const g = groups.get(key) || { family, weight, style, ids: [], chars: new Set(), by: {} };
    if (!g.ids.includes(id)) g.ids.push(id);
    for (const c of text) { g.chars.add(c); (g.by[id] ||= new Set()).add(c); }
    groups.set(key, g);
  };
  for (const el of document.querySelectorAll('[data-layer]')) {
    const id = el.dataset.layer;
    if (el.dataset.ref !== undefined || el.dataset.hidden !== undefined) continue;
    const own = (sel) => [...el.querySelectorAll(sel)].find((n) => n.closest('[data-layer]') === el);
    const txt = own('.upw-txt'), cap = own('.upw-cap');
    if (txt) {
      const leaves = [...txt.querySelectorAll('.upw-wi')];
      for (const leaf of leaves.length ? leaves : [...txt.querySelectorAll('.upw-w')].length ? [...txt.querySelectorAll('.upw-w')] : [txt]) note(id, leaf, leaf.textContent || '');
    } else if (cap && capWords) note(id, cap.firstElementChild || cap, capWords);
  }
  const cv = document.createElement('canvas');
  cv.width = 72; cv.height = 72;
  const g2 = cv.getContext('2d', { willReadFrequently: true });
  const out = [];
  for (const g of groups.values()) {
    const font = (fam, px = 44) => `${g.style} ${g.weight} ${px}px ${fam}`;
    const pic = (fam, c) => {
      g2.clearRect(0, 0, 72, 72); g2.font = font(fam); g2.fillStyle = '#000'; g2.fillText(c, 10, 52);
      const d = g2.getImageData(0, 0, 72, 72).data;
      let h = 0;
      for (let i = 3; i < d.length; i += 4) h = (Math.imul(h, 31) + d[i]) >>> 0;
      return `${g2.measureText(c).width.toFixed(2)}:${h}`;
    };
    // A letter comes from the font when it looks the same whatever stands behind the font in the list, and not like
    // that fallback on its own.
    const fam = `"${g.family.replace(/"/g, '')}"`;
    const from = (c) => { const a = pic(`${fam}, monospace`, c); return a === pic(`${fam}, serif`, c) && a !== pic('monospace', c); };
    const text = [...g.chars].filter((c) => /\S/.test(c) && !/[\p{Extended_Pictographic}\p{M}​-‏︎️]/u.test(c)).join('');
    const isFace = (f) => f.family.replace(/["']/g, '') === g.family;
    if ([...document.fonts].some(isFace)) await document.fonts.load(font(fam, 16), text || 'A').catch(() => {});
    const faces = [...document.fonts].filter(isFace).map((f) => ({ weight: String(f.weight), style: f.style, status: f.status }));
    const local = !faces.length && ['a', 'R', 'g', '5'].some(from);
    const usable = faces.some((f) => f.status === 'loaded') || local;
    // A sign the font lacks matters among words; a text that is only a sign (a tick, a cross) is an icon.
    const word = (c) => /[\p{L}\p{N}]/u.test(c);
    const lacking = usable ? [...text].filter((c) => !from(c)) : [];
    const missingIn = g.ids.filter((id) => { const hit = lacking.filter((c) => g.by[id].has(c)); return hit.some(word) || (hit.length > 0 && [...g.by[id]].some(word)); });
    const missing = lacking.filter((c) => missingIn.some((id) => g.by[id].has(c)));
    out.push({ family: g.family, weight: g.weight, style: g.style, ids: g.ids, faces, local, missing, missingIn });
  }
  return out;
}

const WEB_SAFE = new Set(['arial', 'helvetica', 'helvetica neue', 'georgia', 'times new roman', 'times', 'courier new', 'courier', 'verdana', 'tahoma', 'trebuchet ms', 'impact', 'segoe ui', 'roboto', 'menlo', 'consolas']);

/** The weight a browser shows for `want` when the font only has `have` (CSS font matching), as [lo, hi] ranges. */
export function nearestWeight(want, ranges) {
  if (ranges.some(([lo, hi]) => want >= lo && want <= hi)) return want;
  const above = ranges.filter(([lo]) => lo > want).map(([lo]) => lo).sort((a, b) => a - b);
  const below = ranges.filter(([, hi]) => hi < want).map(([, hi]) => hi).sort((a, b) => b - a);
  if (want > 500) return above[0] ?? below[0];
  if (want < 400) return below[0] ?? above[0];
  // 400 and 500: up to 500 first, then lighter, then heavier.
  const near500 = above.find((w) => w <= 500);
  return near500 ?? below[0] ?? above[0];
}

/**
 * Judges what fontsInPage found. Pure, so it can be tested. Returns check issues of kind 'font'.
 * groups: [{ family, weight, style, ids, faces: [{ weight: '700' | '100 900', style, status }], local, missing: [chars], missingIn: [ids] }]
 */
export function fontFindings(groups, { nameOf = (id) => id, startOf = () => 0 } = {}) {
  const out = [];
  const who = (ids) => { const n = ids.map(nameOf); return n.length > 3 ? `${n.slice(0, 3).join(', ')} and ${n.length - 3} more` : n.join(', '); };
  const issue = (g, severity, message) => out.push({ kind: 'font', severity, t: startOf(g.ids[0]), layerId: g.ids[0], message });
  const seen = new Set();
  for (const g of groups) {
    const loaded = g.faces.some((f) => f.status === 'loaded');
    // The family itself: once, however many weights ask for it.
    if (!seen.has(g.family)) {
      const all = groups.filter((x) => x.family === g.family).flatMap((x) => x.ids).filter((id, i, a) => a.indexOf(id) === i);
      if (!g.faces.length && !g.local) { seen.add(g.family); issue(g, 'warn', `The font "${g.family}" isn't loaded, so ${who(all)} show${all.length > 1 ? '' : 's'} in a fallback font. Add it to stage.fonts with its stylesheet link, or pick a font that is.`); continue; }
      if (g.faces.length && !loaded) { seen.add(g.family); issue(g, 'warn', `The font "${g.family}" did not load (its link in stage.fonts failed or has another family name), so ${who(all)} show${all.length > 1 ? '' : 's'} in a fallback font.`); continue; }
      if (!g.faces.length && g.local && !WEB_SAFE.has(g.family.toLowerCase())) issue(g, 'info', `The font "${g.family}" comes from this computer, not from the scene: on another computer ${who(all)} show${all.length > 1 ? '' : 's'} in a fallback font. Add it to stage.fonts with its stylesheet link.`);
      seen.add(g.family);
    } else if (!loaded && !g.local) continue;
    // The weight and the slant.
    if (loaded) {
      const italic = g.style !== 'normal';
      const sameStyle = g.faces.filter((f) => (f.style !== 'normal') === italic);
      const pool = sameStyle.length ? sameStyle : g.faces;
      const ranges = pool.map((f) => String(f.weight).split(/\s+/).map(Number)).map(([lo, hi]) => [lo, hi ?? lo]).filter(([lo]) => lo > 0);
      const shown = ranges.length ? nearestWeight(g.weight, ranges) : g.weight;
      if (shown !== g.weight) {
        const has = [...new Set(ranges.map(([lo, hi]) => (lo === hi ? `${lo}` : `${lo}-${hi}`)))].sort((a, b) => parseInt(a) - parseInt(b)).join(', ');
        const fake = g.weight >= 600 && shown < 600;
        issue(g, fake ? 'warn' : 'info', `"${g.family}" has no weight ${g.weight} in its link (it has ${has}), so ${who(g.ids)} show${g.ids.length > 1 ? '' : 's'} at ${shown}${fake ? ', with a bold the browser fakes (smudged letters)' : ''}. Add ${g.weight} to the link in stage.fonts, or use ${shown}.`);
      }
      if (italic && !sameStyle.length) issue(g, 'info', `"${g.family}" has no italic in its link, so the browser slants ${who(g.ids)} itself. Add the italic to the link in stage.fonts, or drop the italic.`);
    }
    // Letters the font has no glyph for.
    if (g.missing.length) {
      const letters = g.missing.filter((c) => /[\p{L}\p{N}]/u.test(c));
      const list = g.missing.slice(0, 12).map((c) => `"${c}"`).join(' ') + (g.missing.length > 12 ? ` and ${g.missing.length - 12} more` : '');
      const where = g.missingIn?.length ? g.missingIn : g.ids;
      out.push({ kind: 'font', severity: letters.length ? 'warn' : 'info', t: startOf(where[0]), layerId: where[0], message: `"${g.family}"${g.weight !== 400 ? ` ${g.weight}` : ''} has no ${list}, so ${letters.length ? 'those letters' : 'those signs'} in ${who(where)} come from another font and look out of place. ${letters.length ? 'Pick a font that covers this language, or add its subset to the link in stage.fonts.' : 'Use another sign, or a font that has it.'}` });
    }
  }
  return out;
}

/** The scene's texts and captions: is every font, weight and letter really drawn from the font asked for? */
async function fontIssues(page, scene) {
  const layers = flat(scene.layers);
  const capWords = (scene.audio || []).flatMap((a) => (a.words || []).map((w) => w.w)).join(' ');
  const groups = await page.evaluate(fontsInPage, capWords);
  const byId = new Map(layers.map((l) => [l.id, l]));
  const nameOf = (id) => { const l = byId.get(id); return !l ? id : l.name && l.name !== l.id ? l.name : l.type === 'text' ? `"${String(l.text).split('\n')[0].slice(0, 30)}"` : l.type === 'captions' ? 'the captions' : l.id; };
  return fontFindings(groups, { nameOf, startOf: (id) => r2(Number(byId.get(id)?.start) || 0) });
}

/* ------------------------------------------------------------------ cost */

/**
 * Plays the scene live from `from` for `secs` seconds and times every frame: [[scene time, ms since the last frame,
 * buffering]]. Runs in the page. With idle: true it only times frames with the scene paused (the screen's own pace).
 */
function playInPage({ from, secs, idle }) {
  const P = window.P;
  return new Promise((done) => {
    const out = [];
    let last = 0, t0 = 0;
    if (!idle) { P.seek(from); P.play(); }
    const tick = (now) => {
      if (!t0) { t0 = now; last = now; requestAnimationFrame(tick); return; }
      out.push([Math.round(P.time * 100) / 100, now - last, P.buffering != null]);
      last = now;
      if (!idle && P.waiting) P.next();
      const over = now - t0 > secs * 1000 || (!idle && !P.playing && !P.waiting && P.buffering == null);
      if (over) { if (!idle) P.pause(); done(out); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/**
 * Stretches of a live play where frames take too long. Pure, so it can be tested. frames: [[t, ms, buffering]];
 * base: the screen's own frame time. A second of scene time whose average frame takes 1.5 x base or more is heavy
 * (2 x base: the frame rate is halved, it visibly stutters). Neighbouring heavy seconds are joined. Returns
 * [{ from, to, ms, fps, severe }], the worst first.
 */
export function costStretches(frames, base) {
  const secs = new Map();
  for (const [t, ms, buffering] of frames) {
    if (buffering || ms > 1000) continue; // waiting for pictures or sound, or the tab paused: not drawing
    const s = Math.floor(t);
    const v = secs.get(s) || { n: 0, ms: 0 };
    v.n++; v.ms += ms;
    secs.set(s, v);
  }
  const heavy = [...secs.entries()].filter(([, v]) => v.n >= 5 && v.ms / v.n >= base * 1.5).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, v] of heavy) {
    const prev = out[out.length - 1];
    if (prev && s === prev.to) { prev.to = s + 1; prev.n += v.n; prev.sum += v.ms; } else out.push({ from: s, to: s + 1, n: v.n, sum: v.ms });
  }
  return out.map((o) => { const ms = o.sum / o.n; return { from: o.from, to: o.to, ms: Math.round(ms * 10) / 10, fps: Math.round(1000 / ms), severe: ms >= base * 2 }; })
    .sort((a, b) => b.ms - a.ms);
}

/** What to play, as [from, seconds]: a web scene through (up to 30 s), a video in up to eight 2-second pieces spread over it. */
export function costPieces(duration, video) {
  if (!video) return [[0, Math.min(30, duration)]];
  const n = Math.min(8, Math.max(1, Math.floor(duration / 4)));
  return Array.from({ length: n }, (_, i) => [r2((duration / n) * i), Math.min(2, duration)]);
}

/**
 * Plays the scene live and reports where it cannot keep up. A web scene plays live for its visitors, on phones
 * slower than this computer, so a heavy stretch is a warning when it halves the frame rate here and a note when it
 * takes half again the time. A video is rendered frame by frame, so its file never stutters: a heavy stretch only
 * makes the Studio's preview stutter and the export slower, a note. The layer to blame is found by playing the
 * worst stretch again with each layer on screen then taken out in turn.
 */
async function costIssues(page, scene) {
  const gpu = await page.evaluate(() => { try { const g = document.createElement('canvas').getContext('webgl'); const d = g && g.getExtension('WEBGL_debug_renderer_info'); return d ? String(g.getParameter(d.UNMASKED_RENDERER_WEBGL)) : ''; } catch (e) { return ''; } });
  if (!gpu || /swiftshader|software|llvmpipe|basic render/i.test(gpu)) return []; // no graphics card: every frame looks slow
  const duration = Number(scene.duration) || 6;
  const video = scene.mode === 'video';
  const pieces = costPieces(duration, video);
  const idle = await page.evaluate(playInPage, { secs: 0.6, idle: true });
  // The budget is 60 frames a second (most visitors' screens), or the screen's own pace when it is slower.
  const base = Math.max(1000 / 60, quantile(idle.map((f) => f[1]), 0.5) || 0);
  const frames = [];
  for (const [from, secs] of pieces) {
    await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, from);
    frames.push(...(await page.evaluate(playInPage, { from, secs })).slice(3)); // the first frames after a seek pay for it
  }
  await page.evaluate(() => { window.P.pause(); });
  const stretches = costStretches(frames, base).filter((s) => !video || s.severe).slice(0, 3);
  if (!stretches.length) return [];
  const layers = flat(scene.layers);
  const nameOf = (l) => (l.name && l.name !== l.id ? l.name : l.type === 'text' ? `"${String(l.text).split('\n')[0].slice(0, 30)}"` : `the ${l.type} layer "${l.id}"`);
  // Which layer costs it: the worst stretch again, with each top-level layer on screen then taken out in turn.
  const w = stretches[0], span = Math.min(2, w.to - w.from);
  const on = (scene.layers || []).filter((l) => (Number(l.start) || 0) < w.to && (l.end ?? duration) > w.from && !l.hidden).slice(0, 8);
  const timeIt = async () => { await page.evaluate(async (s) => { window.P.seek(s); if (window.P.settle) await window.P.settle(); }, w.from); const f = (await page.evaluate(playInPage, { from: w.from, secs: span })).slice(3).filter((x) => !x[2] && x[1] < 1000); await page.evaluate(() => window.P.pause()); return f.length ? f.reduce((a, x) => a + x[1], 0) / f.length : 0; };
  const full = await timeIt();
  let blame = null;
  if (on.length > 1) for (const l of on) {
    await page.evaluate((id) => { const s = document.createElement('style'); s.id = 'upw-cost-off'; s.textContent = `[data-layer="${CSS.escape(id)}"]{display:none!important}`; document.head.appendChild(s); }, l.id);
    const ms = await timeIt().finally(() => page.evaluate(() => document.getElementById('upw-cost-off')?.remove()));
    if (ms && full && ms <= full * 0.75 && (!blame || ms < blame.ms)) blame = { l, ms };
  }
  const issues = [];
  for (const [n, s] of stretches.entries()) {
    const when = s.to - s.from >= duration - 0.5 ? 'all through the scene' : `from ${s.from} s to ${s.to} s`;
    const who = n === 0 && blame ? ` Most of it is ${nameOf(blame.l)}: without it a frame takes ${Math.round(blame.ms)} ms. Lighten it (smaller, fewer effects or particles, less blur) or keep it off screen there.` : n === 0 ? ' No single layer is to blame: it is everything on screen together. Take something out or lighten the effects there.' : '';
    issues.push({
      kind: 'cost', severity: video ? 'info' : s.severe ? 'warn' : 'info', t: s.from, ...(n === 0 && blame ? { layerId: blame.l.id } : {}),
      message: video
        ? `The scene is heavy to draw ${when} (${s.fps} frames a second here, ${s.ms} ms a frame). The video itself is fine, as it is rendered frame by frame, but the preview stutters there and the export takes longer.${who}`
        : `The scene ${s.severe ? 'stutters' : 'is heavy to draw'} ${when}: ${s.fps} frames a second on this computer (${s.ms} ms a frame; smooth is ${Math.round(base * 10) / 10} ms)${s.severe ? '' : ', so a phone is likely to stutter there'}.${who}`,
    });
  }
  return issues;
}

/* ------------------------------------------------------------------ WebGL */

/**
 * Put in the page before the player (see glWatchHtml): notes every shader that fails to compile or link, with its
 * log, every canvas that asks for WebGL and gets none, every WebGL context that is lost, and the player's own
 * "could not be built" warnings, each with the layer it belongs to.
 */
export const GL_WATCH = `(() => {
  if (window.__upwGL) return;
  const W = window.__upwGL = [];
  const layerOf = (c) => { try { const l = c && c.closest && c.closest('[data-layer]'); return l ? l.dataset.layer : null; } catch (e) { return null; } };
  const note = (kind, canvas, extra) => { W.push(Object.assign({ kind: kind, layer: layerOf(canvas), canvas: canvas || null }, extra || {})); };
  [window.WebGLRenderingContext, window.WebGL2RenderingContext].filter(Boolean).forEach((P) => {
    const cs = P.prototype.compileShader, lp = P.prototype.linkProgram;
    P.prototype.compileShader = function (s) {
      cs.call(this, s);
      try { if (!this.isContextLost() && !this.getShaderParameter(s, this.COMPILE_STATUS)) note('shader', this.canvas, { stage: this.getShaderParameter(s, this.SHADER_TYPE) === this.VERTEX_SHADER ? 'vertex' : 'fragment', log: String(this.getShaderInfoLog(s) || '').slice(0, 400) }); } catch (e) {}
    };
    P.prototype.linkProgram = function (p) {
      lp.call(this, p);
      try { if (!this.isContextLost() && !this.getProgramParameter(p, this.LINK_STATUS)) note('link', this.canvas, { log: String(this.getProgramInfoLog(p) || '').slice(0, 400) }); } catch (e) {}
    };
  });
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind) {
    const ctx = gc.apply(this, arguments);
    if (/webgl/i.test(String(kind))) {
      if (!ctx) note('nocontext', this);
      else if (!this.__upwLost) { this.__upwLost = 1; const c = this; c.addEventListener('webglcontextlost', () => note('lost', c)); }
    }
    return ctx;
  };
  const warn = console.warn;
  console.warn = function () {
    try { const t = Array.prototype.map.call(arguments, String).join(' '); const m = /layer "([^"]+)" could not be built:?\\s*(.{0,200})/.exec(t); if (m) W.push({ kind: 'unbuilt', layer: m[1], log: m[2] }); const k = /custom code clip "([^"]+)" failed:?\\s*(.{0,200})/.exec(t); if (k) W.push({ kind: 'code', clip: k[1], log: k[2] }); } catch (e) {}
    return warn.apply(this, arguments);
  };
})();`;

/** The render page's html with the WebGL watch first in its head, so it is in place before the player loads. */
export const glWatchHtml = (html) => html.replace('<head>', `<head><script>${GL_WATCH}</script>`);

/**
 * Judges what the WebGL watch saw. Pure, so it can be tested. Each entry: { kind: 'shader' | 'link' | 'nocontext' |
 * 'lost' | 'unbuilt', layer, stage?, log? }. One issue per layer and kind; a shader's first error line is quoted.
 */
export function glFindings(seen, { nameOf = (id) => id, startOf = () => 0 } = {}) {
  const out = [], done = new Set();
  const first = (log) => String(log || '').split(/\r?\n/).map((l) => l.trim()).find((l) => /error/i.test(l)) || String(log || '').trim().split(/\r?\n/)[0] || '';
  for (const e of seen) {
    const key = `${e.kind === 'link' ? 'shader' : e.kind}|${e.layer || ''}`;
    if (done.has(key)) continue;
    done.add(key);
    const who = e.layer ? nameOf(e.layer) : 'A layer drawn off-screen (the Painted look, or custom code)';
    const quote = first(e.log) ? ` (${first(e.log).slice(0, 160)})` : '';
    const msg = e.kind === 'shader' ? `The ${e.stage || ''}${e.stage ? ' ' : ''}shader in ${who} does not compile, so it draws nothing${quote}. Fix the shader code.`
      : e.kind === 'link' ? `The shaders in ${who} do not link, so it draws nothing${quote}. Check that the vertex and fragment shaders match.`
      : e.kind === 'nocontext' ? `${who} asked for WebGL and this computer gave none, so it is blank here and in a render made here. Turn on the graphics card (hardware acceleration) or render on another computer.`
      : e.kind === 'code' ? `The custom code on ${who} stopped with an error, so it does nothing${quote}. Fix the code.`
      : e.kind === 'lost' ? `${who} lost its WebGL context and went blank, usually from too many 3D layers or effects on screen at once. Use fewer at the same time.`
      : `${who} could not be built, so it is missing from the picture${quote}.`;
    out.push({ kind: 'webgl', severity: 'warn', t: e.layer ? startOf(e.layer) : 0, ...(e.layer ? { layerId: e.layer } : {}), message: msg });
  }
  return out;
}

/** What the WebGL watch saw while the scene was measured (nothing when the page had no watch). */
async function glIssues(page, scene) {
  const seen = await page.evaluate(() => (window.__upwGL || []).map((e) => ({ kind: e.kind, layer: e.layer || (e.canvas && e.canvas.closest && e.canvas.closest('[data-layer]')?.dataset.layer) || null, clip: e.clip, stage: e.stage, log: e.log }))).catch(() => []);
  if (!seen.length) return [];
  const layers = flat(scene.layers), byId = new Map(layers.map((l) => [l.id, l]));
  for (const e of seen) if (e.kind === 'code' && !e.layer) e.layer = layers.find((l) => (l.clips || []).some((c) => c.id === e.clip))?.id || null;
  const nameOf = (id) => { const l = byId.get(id); return !l ? `layer "${id}"` : l.name && l.name !== l.id ? l.name : `the ${l.type} layer "${l.id}"`; };
  return glFindings(seen, { nameOf, startOf: (id) => r2(Number(byId.get(id)?.start) || 0) });
}

/** The same find on many layers (forty caption lines) as a few lines and a count. */
function tidy(issues) {
  const out = [], count = {};
  for (const i of issues.sort((a, b) => (a.severity === b.severity ? a.t - b.t : a.severity === 'warn' ? -1 : 1))) {
    const key = `${i.kind}:${i.severity}`;
    count[key] = (count[key] || 0) + 1;
    if (i.kind === 'expect' || i.kind === 'look' || i.kind === 'font' || i.kind === 'webgl' || i.kind === 'cost' || count[key] <= 5) out.push(i);
  }
  for (const [key, n] of Object.entries(count)) if (!key.startsWith('expect') && !key.startsWith('look') && !key.startsWith('font') && !key.startsWith('webgl') && !key.startsWith('cost') && n > 5) { const last = out.filter((i) => `${i.kind}:${i.severity}` === key).pop(); last.message += ` (and ${n - 5} more like this)`; }
  return out;
}
