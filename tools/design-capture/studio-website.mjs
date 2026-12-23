// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
/**
 * A video from a website, for AI agents (the same step as the Studio's "A website" start, which runs only from its
 * own AI assist).
 *
 *   readWebsite(url, outDir)        Opens the site in the kit's browser and saves what a scene needs: its real words
 *                                   (title, headline, subheads, paragraphs, button labels), colours, fonts and logo
 *                                   address in site.json, and its pictures: the whole page (page.jpg, 1440 wide), the
 *                                   first two screens (top.jpg, next.jpg) and the whole page on a phone (phone.jpg).
 *   websiteScene(site, { format })  A starter scene from those: the real page in a browser window, scrolling from its
 *                                   header, then the headline, the site's own section names, and its call to action.
 *
 * No AI is needed: the agent that calls it writes the rest. Nothing is invented: every word in the starter comes
 * from the page.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { beatsScene, checkBeats } from './studio-beats.mjs';

const err = (msg, code = 400) => Object.assign(new Error(msg), { code });
const r2 = (n) => Math.round(n * 100) / 100;
/** The longest full-page picture kept, in page pixels (a longer page is cut there; the scroll shows its top part). */
const MOST_DESKTOP = 7200, MOST_PHONE = 6400;

/** The facts read from a page (runs in the page). Shared with the Studio's quick scene (studio-director.mjs). */
export function pageFactsScript() {
  const text = (el) => (el ? (el.innerText || el.textContent).replace(/\s+/g, ' ').replace(/\*([^*]+)\*/g, '$1').trim() : '');
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && cs(el).visibility !== 'hidden'; };
  const h1 = document.querySelector('h1');
  const btnSel = 'a[class*="btn"], a[class*="button"], button, .wp-block-button a';
  const btns = [...document.querySelectorAll(btnSel)].filter(visible).map(text).filter((t) => t && t.length < 40).slice(0, 6);
  const firstBtn = [...document.querySelectorAll(btnSel)].find((b) => visible(b) && text(b));
  const header = document.querySelector('header, [role="banner"], .site-header, #masthead');
  const logoImg = header && [...header.querySelectorAll('img')].find(visible);
  // The page's own colour: the body's, or the first painted one going in (many sites paint a wrapper, not the body).
  const painted = (el) => { for (let n = el; n; n = n.firstElementChild) { const c = cs(n).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return ''; };
  const clear = (c) => !c || /rgba\(0, 0, 0, 0\)|transparent/.test(c);
  const inChrome = (el) => !!el.closest('header, nav, footer, [role="banner"], [role="navigation"]');
  // The call to action: the first button near the headline (in the part of the page that holds it), not the menu's.
  // A link drawn as a button (padding, and a fill or an outline) counts, whatever its class.
  const looksLikeButton = (a) => { const st = cs(a); return parseFloat(st.paddingTop) + parseFloat(st.paddingLeft) >= 14 && (!clear(st.backgroundColor) || parseFloat(st.borderTopWidth) > 0); };
  // A link that goes somewhere comes first; a plain <button> near a headline is often a video's sound or a slider.
  let cta = null, near = null;
  for (let n = h1?.parentElement; n && n !== document.body && !cta; n = n.parentElement) {
    // Those after the headline first: a banner above the hero is not its call to action.
    const after = (b) => !!(h1.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const found = [...n.querySelectorAll(btnSel + ', a')].filter((b) => b.matches(btnSel) || looksLikeButton(b)).filter((b) => visible(b) && !inChrome(b) && text(b) && text(b).length < 40).sort((x, y) => after(y) - after(x));
    near = near || found[0] || null;
    cta = found.find((b) => b.tagName === 'A' && b.getAttribute('href') && !/^#|^javascript:/i.test(b.getAttribute('href'))) || null;
  }
  cta = cta || near;
  // The colour behind the headline (the hero's), and a brand colour from the buttons that are painted.
  let heroBg = '';
  for (let n = h1; n && !heroBg; n = n.parentElement) { const c = cs(n).backgroundColor; if (!clear(c)) heroBg = c; else if (cs(n).backgroundImage !== 'none') heroBg = 'image'; }
  const paintedBtn = [cta, ...document.querySelectorAll(btnSel)].filter((b) => b && visible(b)).map((b) => cs(b).backgroundColor).find((c) => !clear(c) && !/rgb\((255, 255, 255|0, 0, 0)\)/.test(c));
  const meta = (k) => document.querySelector(`meta[property="${k}"], meta[name="${k}"]`)?.content || '';
  return {
    title: document.title, description: meta('description') || meta('og:description'),
    siteName: meta('og:site_name'),
    headline: text(h1), subheads: [...document.querySelectorAll('h2, h3')].filter(visible).map(text).filter(Boolean).slice(0, 8),
    paragraphs: [...document.querySelectorAll('p')].filter(visible).map(text).filter((t) => t.length > 40 && t.length < 280).slice(0, 5),
    buttons: [...new Set(btns)],
    colors: { background: painted(document.body) || 'rgb(255, 255, 255)', text: cs(document.body)?.color, headline: cs(h1)?.color, button: cs(firstBtn)?.backgroundColor, buttonText: cs(firstBtn)?.color },
    fonts: { headline: cs(h1)?.fontFamily, body: cs(document.body)?.fontFamily },
    logo: logoImg ? logoImg.currentSrc || logoImg.src : '',
    cta: cta ? text(cta) : '', heroBackground: heroBg, accent: paintedBtn || '',
  };
}

/** A screenshot that tries again when the page keeps it waiting (a web font that never finishes loading, a slow server). */
async function snap(page, opts) {
  for (let k = 0; ; k++) {
    try { return await page.screenshot({ timeout: 20000, ...opts }); }
    catch (e) { if (k >= 2 || !/Timeout/i.test(e.message)) throw e; await page.waitForTimeout(1500); }
  }
}

/** Scrolls down the page and back so pictures that load late, and parts that appear on scroll, are there. */
async function wakePage(page) {
  await page.evaluate(async () => {
    const step = Math.max(400, innerHeight * 0.8);
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 14000); y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 140)); }
    scrollTo(0, 0);
  });
  await page.waitForTimeout(700);
}

/**
 * The whole page as one picture, taken one screen at a time and joined (a single full-page shot makes the window as
 * tall as the page, which stretches every section sized to the screen and breaks scroll animations). Fixed and
 * sticky parts (the header, a chat button) are kept on the first screen only.
 */
async function fullShot(page, file, most) {
  const { width: w, height: vh } = page.viewportSize();
  const total = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), most);
  // Fresh, so a scroll-driven hero shows its first state rather than where the earlier scroll left it.
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const parts = [];
  for (let y = 0; y < total; y += vh) {
    const at = await page.evaluate((v) => { scrollTo(0, v); return scrollY; }, y);
    // Let what this screen starts loading arrive (pictures, an embedded video's first frame), up to 2.5 s.
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
    await page.evaluate(() => Promise.race([Promise.all([...document.images].filter((i) => !i.complete).map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 1500))]));
    await page.waitForTimeout(450);
    parts.push({ at, data: (await snap(page, { type: 'jpeg', quality: 88 })).toString('base64') });
    if (!y) await page.evaluate(() => { for (const el of document.querySelectorAll('body *')) { const p = getComputedStyle(el).position; if (p === 'fixed' || p === 'sticky') el.style.setProperty('visibility', 'hidden', 'important'); } });
    if (at + vh >= total) break;
  }
  const scale = await page.evaluate(() => devicePixelRatio);
  // Joined in a blank page's canvas, so no image library is needed.
  const joined = await page.context().newPage();
  const jpeg = await joined.evaluate(async ({ parts, w, total, scale }) => {
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(total * scale);
    const g = c.getContext('2d');
    for (const p of parts) {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${p.data}`;
      await img.decode();
      g.drawImage(img, 0, Math.round(p.at * scale));
    }
    return c.toDataURL('image/jpeg', 0.82).split(',')[1];
  }, { parts, w, total, scale });
  await joined.close();
  writeFileSync(file, Buffer.from(jpeg, 'base64'));
  const real = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.evaluate(() => { for (const el of document.querySelectorAll('body *')) el.style.removeProperty('visibility'); scrollTo(0, 0); });
  return { height: total, cut: real > most };
}

/**
 * Reads a website into a folder: site.json (facts) and its pictures. Returns { dir, facts, files }, where files
 * maps page/top/next/phone to absolute paths and sizes.
 */
export async function readWebsite(url, outDir, { phone = true } = {}) {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) throw err('Give the website address, starting with http:// or https://.');
  const host = new URL(url).hostname.replace(/^www\./, '');
  const dir = resolve(outDir || `website-${host}`);
  mkdirSync(dir, { recursive: true });
  const files = {};
  const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL || 'chrome', headless: true });
  let facts;
  try {
    const open = async (opts) => {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => page.goto(url, { waitUntil: 'load', timeout: 45000 }));
      await page.waitForTimeout(1200);
      await wakePage(page);
      return { ctx, page };
    };
    const { ctx, page } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    facts = await page.evaluate(pageFactsScript);
    facts.url = page.url();
    facts.host = host;
    for (const [name, y] of [['top', 0], ['next', 900]]) {
      await page.evaluate((v) => scrollTo(0, v), y);
      await page.waitForTimeout(500);
      const f = join(dir, `${name}.jpg`);
      await snap(page, { path: f, type: 'jpeg', quality: 80 });
      files[name] = { path: f, width: 1440, height: 900 };
    }
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(400);
    const p = join(dir, 'page.jpg');
    const full = await fullShot(page, p, MOST_DESKTOP);
    files.page = { path: p, width: 1440, height: full.height, cut: full.cut };
    await ctx.close();
    if (phone) {
      const m = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      const f = join(dir, 'phone.jpg');
      const ph = await fullShot(m.page, f, MOST_PHONE);
      files.phone = { path: f, width: 780, height: ph.height * 2, cut: ph.cut };
      await m.ctx.close();
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(dir, 'site.json'), JSON.stringify({ facts, files }, null, 2));
  return { dir, facts, files };
}

/* ------------------------------------------------------------------ the starter scene */

const FORMATS = { '16x9': [1920, 1080], '1x1': [1080, 1080], '4x5': [1080, 1350], '9x16': [1080, 1920] };
const hex = (c, fallback) => {
  const m = String(c || '').match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/);
  if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return /^#[0-9a-f]{6}$/i.test(String(c)) ? c : fallback;
  return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
};
const firstFont = (f) => String(f || '').split(',')[0].replace(/["']/g, '').trim();
/** Shortens to whole words. */
const words = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const cut = s.slice(0, n); return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:–—-]+$/, '') + '…'; };
/** The site's name: og:site_name, else the part of the title before a separator, else the address. */
export function siteName(f) {
  if (f.siteName) return f.siteName.trim();
  const parts = String(f.title || '').split(/\s[|–—-]\s|\s·\s/).map((t) => t.trim()).filter(Boolean);
  // "Home - Brand" and "Brand | Tagline" both happen: the shorter part is usually the name.
  const pick = parts.sort((x, y) => x.length - y.length).find((t) => t.length > 2 && !/^home$/i.test(t));
  return pick || f.host;
}

/**
 * A starter scene from what readWebsite saved: the real page in a browser window, opening on its header and
 * scrolling at a natural speed, then the headline, the site's own section names and its call to action, in its own
 * colours and font. Every word is the site's. Returns the scene and an outline of what is in it.
 */
export function websiteScene(site, { format = '16x9' } = {}) {
  const { facts: f, files } = site;
  if (!FORMATS[format]) throw err(`Use one of the formats ${Object.keys(FORMATS).join(', ')}.`);
  const [aw, ah] = FORMATS[format];
  const tall = ah > aw;
  const mobile = (format === '9x16' || format === '4x5') && files.phone;
  const shot = mobile ? files.phone : files.page;
  const name = siteName(f);
  // The headline's own colours: the hero's colour (a dark one when the hero is a photo with light words on it).
  const ink = hex(f.colors?.headline || f.colors?.text, '#111111');
  const light = (h) => { const v = parseInt(h.slice(1), 16); return ((v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000 > 150; };
  const bg = f.heroBackground && f.heroBackground !== 'image' ? hex(f.heroBackground, '#ffffff') : light(ink) ? '#111418' : hex(f.colors?.background, '#ffffff');
  const fg = ink;
  const accent = hex(f.accent, hex(f.colors?.button, light(bg) ? '#111418' : '#ffffff'));
  const font = firstFont(f.fonts?.headline) || 'Inter';
  const cta = f.cta && f.cta.length < 32 ? f.cta : '';
  // Section names worth a line: a few words each, not a stray arrow or a half-question.
  const subs = (f.subheads || []).map((s) => words(s, 46)).filter((s, i, a) => s.split(' ').length >= 3 && !/…$|\.\.\.$/.test(s) && a.indexOf(s) === i).slice(0, 4);

  // The rest is an ordinary outline, so it is laid out and checked like every other.
  const beats = [];
  if (f.headline) beats.push({ kind: 'headline', text: words(f.headline, 70), sub: words(f.description || f.paragraphs?.[0] || '', 110) || undefined });
  if (subs.length >= 3) beats.push({ kind: 'list', text: name, items: subs });
  beats.push({ kind: 'close', text: name, lines: [cta, f.host].filter(Boolean) });
  const doc = { format, title: `${name} – video`, brand: { bg, fg, accent, font, transition: 'wipe' }, beats };
  const problems = checkBeats(doc);
  if (problems.length) throw err(problems.join(' '));
  const scene = beatsScene(doc, {});

  // The page in a browser window: our own bar (a plain one, no browser's brand) so the address is big enough to read
  // on a phone, with the real page under it, scrolling at a natural speed.
  const win = tall ? { x: 46, y: 45, w: 80 } : format === '1x1' ? { x: 50, y: 50, w: 86 } : { x: 50, y: 50, w: 82 };
  const winPx = (win.w / 100) * aw;
  // The address is the bar's measure: at least 2.1 % of the stage's width on 16:9 and 3.3 % elsewhere (vertical and
  // square video is watched on a phone, narrower), which Check scene reads as big enough; the bar is 2.4 times that.
  const addressSize = Math.max(format === '16x9' ? 2.1 : 3.3, (0.06 * winPx * 0.42 / aw) * 100);
  const barPx = (addressSize / 100) * aw / 0.42;
  const viewPx = tall ? Math.min(0.56 * ah, winPx * 1.45) : format === '1x1' ? 0.66 * ah : 0.72 * ah;
  const top = ((ah - (barPx + viewPx)) / 2 / ah) * 100 + (tall ? -2 : 0);
  const scale = winPx / (mobile ? 390 : 1440);                      // stage pixels per page pixel
  const pageH = (shot.height / (mobile ? 2 : 1)) * scale;           // the whole page, in stage pixels
  const travel = Math.max(0, pageH - viewPx);
  const speed = 620 * (aw / 1920);                                  // about 620 px a second on a 1920 px wide page
  const pctFor = (sec) => (travel > 0 ? Math.min(100, ((sec * speed) / travel) * 100) : 0);
  const pw = (px) => r2((px / aw) * 100), ph = (px) => r2((px / ah) * 100);
  let uid = 0;
  /** One browser window from `start` to `end`, scrolling from `from`% to `to`% over [s0, s0 + len]. */
  const browser = (start, end, from, to, s0, len) => {
    const id = (p) => `web-${p}-${++uid}`;
    const span = { start: r2(start), end: r2(end) };
    const L = win.x - win.w / 2;
    const barY = top + ph(barPx) / 2;
    const out = [
      { id: id('bg'), name: 'Page background', type: 'shape', shape: 'rect', fill: bg, box: { x: 50, y: 50, w: 100, h: 100 }, ...span, clips: [] },
      {
        id: id('page'), name: `${f.host} in a browser`, type: 'image', src: shot.path, alt: `The ${name} website`, fit: 'cover', frame: 'card', radius: 0.8,
        box: { x: win.x, y: r2(top + ph(barPx) + ph(viewPx) / 2 - 0.15), w: win.w, h: r2(ph(viewPx) + 0.3) }, ...span,
        clips: to > from ? [{ id: id('scroll'), preset: 'scroll', start: r2(s0), duration: r2(len), ease: 'power1.inOut', params: { from: Math.round(from), to: Math.round(to), axis: 'y', repeat: false } }] : [],
      },
      { id: id('bar'), name: 'Browser bar', type: 'shape', shape: 'rect', fill: '#e8eaed', radius: 0.8, box: { x: win.x, y: r2(barY), w: win.w, h: ph(barPx) }, ...span, clips: [] },
      ...['#ff5f57', '#febc2e', '#28c840'].map((c, k) => ({ id: id('dot'), name: 'Window button', type: 'shape', shape: 'ellipse', fill: c, box: { x: r2(L + pw(barPx * (0.42 + k * 0.32))), y: r2(barY), w: pw(barPx * 0.2), ratio: 1 }, ...span, clips: [] })),
      { id: id('field'), name: 'Address field', type: 'shape', shape: 'rect', fill: '#ffffff', radius: r2(pw(barPx * 0.3)), box: { x: r2(L + pw(barPx * 1.45)), y: r2(barY), w: r2(win.w * 0.58), h: ph(barPx * 0.6), anchor: 'left' }, ...span, clips: [] },
      {
        id: id('address'), name: 'Address', type: 'text', text: f.host,
        box: { x: r2(L + pw(barPx * 1.75)), y: r2(barY), anchor: 'left' },
        style: { fontFamily: font, fontSize: r2(addressSize), color: '#3c4043', align: 'left', fontWeight: 500, lineHeight: 1 }, ...span, clips: [],
      },
    ];
    return out;
  };

  // The opener: header first. It holds half a second, then the scroll eases in, so the header stays readable for
  // about a second and a half.
  // A page too short to scroll is shown still for a moment (the agent can add a move or a cursor).
  const first = travel > 0 ? Math.min(6.5, Math.max(2.5, travel / speed * 0.6)) : 2.6;
  const firstTo = pctFor(first);
  const OPEN = r2(0.5 + first + 0.5);
  const shiftFrom = (o, at, by) => {
    for (const l of o.layers) {
      if (typeof l.start === 'number' && l.start >= at - 0.01) {
        l.start = r2(l.start + by);
        if (typeof l.end === 'number') l.end = r2(l.end + by);
        for (const c of l.clips || []) c.start = r2(c.start + by);
      }
    }
    for (const a of o.audio || []) if (typeof a.start === 'number' && a.start >= at - 0.01) a.start = r2(a.start + by);
    for (const m of o.markers || []) if (m.t >= at - 0.01) m.t = r2(m.t + by);
    o.duration = r2(o.duration + by);
  };
  shiftFrom(scene, 0, OPEN);
  // It fades out as the headline arrives (together, so the window's layers stay one picture).
  const opener = browser(0, OPEN + 0.05, 0, firstTo, 0.5, first);
  for (const l of opener) l.clips.push({ id: `${l.id}-out`, preset: 'fade', start: r2(OPEN - 0.4), duration: 0.45, params: { direction: 'out' } });
  // Halfway: the same page again, further down, so the picture changes between the words.
  let middle = [];
  const midAt = scene.markers?.[1]?.t;
  if (travel > 0 && firstTo < 95 && midAt) {
    const MID = 3.4;
    shiftFrom(scene, midAt, MID);
    middle = browser(midAt, midAt + MID, firstTo, Math.min(100, firstTo + pctFor(MID - 0.6)), midAt + 0.3, MID - 0.6);
    scene.markers.push({ id: 'web2', t: r2(midAt), label: 'website, further down' });
    scene.markers.sort((x, y) => x.t - y.t);
  }
  const to = firstTo;
  // The middle window sits above the headline's layers and below the next beat's, which arrives over it.
  const next = middle.length ? scene.layers.findIndex((l) => typeof l.start === 'number' && l.start >= middle[0].end - 0.05) : -1;
  if (next >= 0) scene.layers.splice(next, 0, ...middle); else scene.layers.push(...middle);
  scene.layers = [...opener, ...scene.layers];
  scene.markers = [{ id: 'web', t: 0, label: '0 website' }, ...(scene.markers || [])];
  scene.title = doc.title;
  if (scene.playback) scene.playback.posterTime = r2(Math.min(OPEN + 1.2, scene.duration - 0.5));
  return {
    scene,
    outline: doc,
    opener: { seconds: OPEN, picture: mobile ? 'phone' : 'page', scrollPercent: Math.round(to), middle: middle.length > 0, cut: !!shot.cut },
  };
}
