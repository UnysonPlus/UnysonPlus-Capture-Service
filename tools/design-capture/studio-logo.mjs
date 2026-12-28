// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Logo animation: a logo file → a Kinetic Scenes project where the logo reveals itself (the player's Logo reveal
// clip: an SVG draws its outline and fills, or its letters rise; any logo wipes, opens from a circle or pops), plus
// the same reveal as a Lottie file for a website preloader. Agents reach it through the MCP tool logo_animation and
// `studio-cli logo`. The video is rendered only when the person asks (scene_render, transparent for see-through).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { playerBase as defaultPlayer } from './studio-tools.mjs';

export const LOGO_STYLES = ['draw', 'trace', 'letters', 'wipe', 'circle', 'pop'];
/** Stings: a logo reveal built as a whole composition (light, particles, camera, sound), like a motion-design ident. */
export const LOGO_STINGS = ['trace', '3d-turn', 'particles', 'shatter', 'glitch', 'ink'];
const FORMATS = { '16:9': ['16x9', [16, 9]], '1:1': ['1x1', [1, 1]], '9:16': ['9x16', [9, 16]], '4:5': ['4x5', [4, 5]] };
const fail = (m) => Object.assign(new Error(m), { code: 400 });
const r2 = (v) => Math.round(v * 100) / 100;

/** The logo's shape (width / height) from an SVG's viewBox or size; a bitmap is measured from its header. */
function logoAspect(file, text) {
  if (text) {
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
    if (vb && +vb[1] > 0 && +vb[2] > 0) return +vb[1] / +vb[2];
    const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(text), h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(text);
    if (w && h && +w[1] > 0 && +h[1] > 0) return +w[1] / +h[1];
    return 1;
  }
  const b = readFileSync(file);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16) / b.readUInt32BE(20) || 1;
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return b.readUInt16BE(i + 7) / b.readUInt16BE(i + 5) || 1;
      i += 2 + len;
    }
  }
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' && b.toString('ascii', 12, 16) === 'VP8X') return (b.readUIntLE(24, 3) + 1) / (b.readUIntLE(27, 3) + 1) || 1;
  return 1;
}

/** The reveal as a Lottie file, made by the player itself (the same code the Studio's Export › Logo animation runs). */
export async function logoLottieFile(svgText, options, outFile, player) {
  const { chromium } = await import('playwright-core');
  const base = await defaultPlayer(player);
  const browser = await chromium.launch({ channel: process.env.CAPTURE_CHANNEL || 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><meta charset="utf-8"><script src="${base}scene-player.js" data-auto-mount="false"></script>`, { waitUntil: 'load', timeout: 60000 });
    const has = await page.evaluate(() => !!(window.UnysonPlusScene && window.UnysonPlusScene.logoLottie));
    if (!has) throw fail(`The player at ${base} is older than Logo reveal; use a newer one (--player).`);
    const json = await page.evaluate(([s, o]) => window.UnysonPlusScene.logoLottie(s, o), [svgText, options]);
    const text = JSON.stringify(json);
    writeFileSync(outFile, text);
    return { file: outFile, kb: Math.max(1, Math.round(text.length / 1024)), width: json.w, height: json.h, frames: json.op, fps: json.fr };
  } finally {
    await browser.close();
  }
}

/**
 * Makes the logo animation. Returns the scene file (and the project when `project` is not false), the Lottie file
 * for an SVG, and notes.
 */
export async function logoAnimation(o = {}) {
  const logo = resolve(String(o.logo || ''));
  if (!o.logo || !existsSync(logo)) throw fail('Give the logo file (an SVG is best; a PNG, JPG or WebP works for Wipe, Circle and Pop).');
  const ext = extname(logo).toLowerCase();
  if (!['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'].includes(ext)) throw fail('The logo must be an SVG, PNG, JPG, WebP, GIF or AVIF file.');
  const isSvg = ext === '.svg';
  const svgText = isSvg ? readFileSync(logo, 'utf8') : '';
  if (isSvg && !/<svg[\s>]/i.test(svgText.slice(0, 4000))) throw fail(`${basename(logo)} is not an SVG file.`);
  const notes = [];
  let style = LOGO_STYLES.includes(o.style) ? o.style : isSvg ? 'draw' : 'wipe';
  if (!isSvg && (style === 'draw' || style === 'letters')) { notes.push(`${style === 'draw' ? 'Draw' : 'Letters'} needs an SVG; this bitmap logo ${style === 'draw' ? 'wipes' : 'pops'} in instead.`); style = style === 'draw' ? 'wipe' : 'pop'; }
  const seconds = r2(Math.max(0.4, Math.min(10, Number(o.seconds) || 2.2)));
  const hold = r2(Math.max(0, Math.min(10, o.hold === undefined ? 1.2 : Number(o.hold))));
  const [fmt, aspect] = FORMATS[o.aspect] || FORMATS['16:9'];
  const transparent = o.background === 'transparent' || o.background === 'none';
  const background = transparent ? 'transparent' : String(o.background || '#0d181a');
  const name = String(o.name || `${basename(logo, ext)} logo reveal`);
  const dir = resolve(o.out || join(dirname(logo), `${basename(logo, ext)}-logo-reveal`));
  mkdirSync(join(dir, 'media'), { recursive: true });
  const media = `media/logo${ext}`;
  copyFileSync(logo, join(dir, media));

  // The logo's box: as wide as `size` % of the stage (default 56 on a wide stage, 70 on a tall one), no taller than
  // 40 % of it, in the logo's own shape.
  const stageRatio = aspect[0] / aspect[1];
  const ratio = logoAspect(logo, svgText);
  let w = Math.max(10, Math.min(90, Number(o.size) || (stageRatio >= 1 ? 56 : 70)));
  let h = (w / ratio) * stageRatio;
  if (h > 40) { h = 40; w = (h * ratio) / stageRatio; }
  const params = { style, direction: o.direction === 'out' ? 'out' : 'in' };
  for (const k of ['draw', 'stagger', 'width', 'rise']) if (Number.isFinite(Number(o[k])) && o[k] !== undefined && o[k] !== null && o[k] !== '') params[k] = Number(o[k]);
  if (o.stroke) params.stroke = String(o.stroke);
  if (o.from) params.from = String(o.from);
  if (o.sting) {
    const sting = String(o.sting);
    if (!LOGO_STINGS.includes(sting)) throw fail(`The sting must be one of: ${LOGO_STINGS.join(', ')}.`);
    if (!isSvg) throw fail(`The "${sting}" sting needs the logo as an SVG (it traces or extrudes the logo's own shapes).`);
    const scene = stingScene(sting, { name, fmt, aspect, transparent, background, media, svgText, w, h, accent: o.accent, color: o.color, hold, alt: o.alt, sound: o.sound !== false });
    const sceneFile = join(dir, 'scene.json');
    writeFileSync(sceneFile, JSON.stringify(scene, null, 2));
    let lottie = null;
    if (o.lottie !== false) {
      const plain = { trace: 'trace', ink: 'wipe', glitch: 'letters' }[sting] || 'pop';
      try { lottie = await logoLottieFile(svgText, { style: plain, seconds: 2.4, hold: 0.6, size: Number(o.lottieSize) || 800, name }, join(dir, 'logo-reveal.json'), o.player); }
      catch (e) { notes.push(`No Lottie file: ${e.message}`); }
      if (lottie) notes.push(`The Lottie file is the plain ${plain} reveal: Lottie has no glow, particles or 3D, so the full sting is a video (render it see-through for a website).`);
    }
    let project = null;
    if (o.project !== false) {
      const { sceneIntoProject } = await import('./studio-workspace.mjs');
      project = sceneIntoProject(sceneFile, typeof o.project === 'string' ? o.project : name);
    }
    return { dir, sceneFile, style: `sting ${sting}`, seconds: r2(scene.duration - hold), hold, format: fmt, transparent, lottie, project, notes };
  }

  const start = 0.3, duration = r2(start + seconds + hold);
  const scene = {
    format: 'unysonplus-scene', version: 1, title: name, duration, mode: 'video',
    video: { formats: [fmt], fps: 30, platform: 'none', ...(transparent ? { transparent: true } : {}) },
    stage: { breakpoints: [{ id: fmt, label: fmt.replace('x', ':'), minWidth: 0, aspect }], background },
    playback: { trigger: 'load', loop: false, posterTime: r2(start + seconds + 0.1) },
    layers: [{
      id: 'logo', type: 'image', name: 'Logo', src: media, alt: o.alt ?? 'Logo', fit: 'contain',
      box: { x: 50, y: 50, w: r2(w), h: r2(h) }, start: 0,
      clips: [{ id: 'logo-reveal', preset: 'logo-reveal', start, duration: seconds, ...(o.ease ? { ease: String(o.ease) } : {}), params }],
    }],
  };
  const sceneFile = join(dir, 'scene.json');
  writeFileSync(sceneFile, JSON.stringify(scene, null, 2));

  let lottie = null;
  if (isSvg && o.lottie !== false) {
    try {
      lottie = await logoLottieFile(svgText, { ...params, seconds, hold, size: Number(o.lottieSize) || 800, name }, join(dir, 'logo-reveal.json'), o.player);
    } catch (e) { notes.push(`No Lottie file: ${e.message}`); }
  } else if (!isSvg) notes.push('No Lottie file: that needs the logo as an SVG. A transparent video works for any logo.');

  let project = null;
  if (o.project !== false) {
    const { sceneIntoProject } = await import('./studio-workspace.mjs');
    project = sceneIntoProject(sceneFile, typeof o.project === 'string' ? o.project : name);
  }
  return { dir, sceneFile, style, seconds, hold, format: fmt, transparent, lottie, project, notes };
}

/** A dark stage with a soft pool of light in the middle, the backdrop both stings share (skipped when see-through). */
function stingBackdrop(accent, transparent, background) {
  const layers = [];
  if (!transparent) layers.push({ id: 'bg', type: 'shape', name: 'Background', shape: 'rect', box: { x: 50, y: 50, w: 100, h: 100 }, start: 0,
    fill: `radial-gradient(ellipse 70% 60% at 50% 50%, ${mix(background, '#ffffff', 0.06)} 0%, ${background} 55%, ${mix(background, '#000000', 0.6)} 100%)`, clips: [] });
  return layers;
}

/** Mixes two #rrggbb colours (t = 0 is a, 1 is b). */
function mix(a, b, t) {
  const p = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c).trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [13, 24, 26]; };
  const A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const rgba = (hex, a) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); const v = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [255, 255, 255]; return `rgba(${v.join(',')},${a})`; };

/**
 * The scene of a sting. trace: light runs round every outline of the logo, a flare and sparks fire where the fill
 * lands, dust drifts in the light and a sheen crosses the finished logo, under a slow push-in. 3d-turn: the logo,
 * extruded in metal, swings in out of the dark as the camera moves in, lands with a low hit and settles into the
 * flat logo, which catches a glint.
 */
export function stingScene(sting, c) {
  const accent = /^#[0-9a-f]{6}$/i.test(String(c.accent || '')) ? c.accent : '#7fd8ff';
  const bg = c.transparent ? 'transparent' : c.background;
  const W = r2(c.w), H = r2(c.h);
  const sfx = (src, start, volume = 1) => ({ id: `sfx-${src.replace(/[^a-z]/g, '')}-${Math.round(start * 10)}`, src: `sfx:${src}`, start: r2(start), volume, role: 'sfx' });
  const layers = [...stingBackdrop(accent, c.transparent, c.background)];
  const audio = [];
  let end, poster;
  // A pool of the accent's light behind the logo, that blooms on the hit and stays lit.
  const haze = (peak, settle) => ({ id: 'haze', type: 'shape', name: 'Light pool', shape: 'ellipse', box: { x: 50, y: 50, w: r2(W * 1.7), h: r2(H * 3.2) }, start: 0,
    fill: `radial-gradient(closest-side, ${rgba(accent, 0.42)}, ${rgba(accent, 0.12)} 55%, transparent)`, clips: [
      { id: 'haze-k', preset: 'keyframes', start: 0, duration: r2(settle + 0.9), params: { frames: [{ t: 0, opacity: 0, scale: 0.7 }, { t: r2(peak), opacity: 1, scale: 1.08, ease: 'power2.in' }, { t: r2(settle + 0.9), opacity: 0.45, scale: 1, ease: 'power2.out' }] } }] });
  // A thin anamorphic flare through the middle on the hit.
  const flare = (at) => ({ id: 'flare', type: 'shape', name: 'Flare', shape: 'rect', box: { x: 50, y: 50, w: 110, h: 0.5 }, start: 0,
    fill: `linear-gradient(90deg, transparent, ${rgba(accent, 0.5)} 30%, #ffffff 50%, ${rgba(accent, 0.5)} 70%, transparent)`, clips: [
      { id: 'flare-k', preset: 'keyframes', start: r2(at - 0.12), duration: 1, params: { frames: [{ t: 0, opacity: 0, scale: 0.25 }, { t: 0.12, opacity: 1, scale: 1, ease: 'power3.out' }, { t: 1, opacity: 0, scale: 1.25, ease: 'power2.out' }] } }] });
  const dust = (from, len) => ({ id: 'dust', type: 'shape', name: 'Dust', shape: 'rect', box: { x: 50, y: 50, w: 100, h: 100 }, start: 0, fill: 'transparent', clips: [
    { id: 'dust-p', preset: 'particles', start: r2(from), duration: r2(len), params: { count: 46, size: 0.35, speed: 0.04, direction: 'drift', color: mix(accent, '#ffffff', 0.5), twinkle: true } },
    { id: 'dust-k', preset: 'keyframes', start: r2(from), duration: 1.2, params: { frames: [{ t: 0, opacity: 0 }, { t: 1.2, opacity: 0.7 }] } }] });

  if (sting === 'trace') {
    const t0 = 0.35, trace = 2.9, hit = r2(t0 + trace * 0.644);
    const sheenAt = r2(t0 + trace + 0.35);
    end = r2(sheenAt + 1 + c.hold);
    poster = r2(sheenAt + 1.05);
    layers.push(haze(hit, hit + 0.4), dust(hit - 0.2, end - hit + 0.2), flare(hit));
    layers.push({ id: 'logo', type: 'image', name: 'Logo', src: c.media, alt: c.alt ?? 'Logo', fit: 'contain', box: { x: 50, y: 50, w: W, h: H }, start: 0, clips: [
      { id: 'logo-trace', preset: 'logo-reveal', start: t0, duration: trace, ease: 'power2.inOut', params: { style: 'trace', draw: 0.7, stagger: 0.5, stroke: mix(accent, '#ffffff', 0.25), width: 0.32 } },
      { id: 'logo-sheen', preset: 'sheen', start: sheenAt, duration: 1, params: { angle: 115, width: 18, strength: 0.6, color: '#ffffff' } },
      { id: 'logo-glint', preset: 'glow', start: sheenAt, duration: 0.45, params: { direction: 'in', color: accent, size: 0.9, strength: 0.7 } },
      { id: 'logo-cool', preset: 'glow', start: r2(sheenAt + 0.45), duration: 0.9, params: { direction: 'out', color: accent, size: 0.9, strength: 0.7 } },
    ] });
    if (c.sound) audio.push(sfx('shimmer', t0, 0.55), sfx('riser', r2(hit - 1.55), 0.7), sfx('impact', r2(hit - 0.04), 0.9), sfx('sparkle', r2(sheenAt + 0.05), 0.5));
  } else if (sting !== '3d-turn') {
    // The four effect stings share their ending: the logo lands at `land` with a flare and a bloom of light, dust
    // drifts in, then a glint and a sheen cross it.
    const finish = (land, poolScale = 1) => {
      const sheenAt = r2(land + 0.75);
      end = r2(sheenAt + 1 + c.hold);
      poster = r2(sheenAt + 1.05);
      layers.push(haze(land, land + 0.4), dust(land - 0.1, end - land + 0.1), flare(land));
      if (poolScale !== 1) layers.find((l) => l.id === 'haze').box.w = r2(W * 1.7 * poolScale);
      return [
        { id: 'logo-glint', preset: 'glow', start: sheenAt, duration: 0.45, params: { direction: 'in', color: accent, size: 0.9, strength: 0.7 } },
        { id: 'logo-sheen', preset: 'sheen', start: sheenAt, duration: 1, params: { angle: 115, width: 18, strength: 0.6, color: '#ffffff' } },
        { id: 'logo-cool', preset: 'glow', start: r2(sheenAt + 0.45), duration: 0.9, params: { direction: 'out', color: accent, size: 0.9, strength: 0.7 } },
      ];
    };
    const logo = (clips) => ({ id: 'logo', type: 'image', name: 'Logo', src: c.media, alt: c.alt ?? 'Logo', fit: 'contain', box: { x: 50, y: 50, w: W, h: H }, start: 0, clips });
    if (sting === 'particles') {
      // A cloud of the accent's grains swirls in the dark, then the wind carries them together into the logo.
      const t0 = 0.3, build = 2.2, land = r2(t0 + 0.4 + build);
      const tail = finish(land);
      layers.splice(layers.length - 3, 0, { id: 'swarm', type: 'shape', name: 'Grains', shape: 'rect', box: { x: 50, y: 50, w: r2(W * 1.6), h: r2(H * 2.4) }, start: 0, fill: 'transparent', clips: [
        { id: 'swarm-p', preset: 'particles', start: 0, duration: r2(land + 0.3), params: { count: 90, size: 0.45, speed: 0.35, direction: 'drift', color: mix(accent, '#ffffff', 0.35), twinkle: true } },
        { id: 'swarm-k', preset: 'keyframes', start: 0, duration: r2(land + 0.3), params: { frames: [{ t: 0, opacity: 0, scale: 1.3 }, { t: 0.6, opacity: 0.9, scale: 1.2 }, { t: r2(land - 0.2), opacity: 0.8, scale: 0.85, ease: 'power2.in' }, { t: r2(land + 0.3), opacity: 0, scale: 0.7 }] } }] });
      layers.push(logo([{ id: 'logo-gather', preset: 'blow-away', start: r2(t0 + 0.4), duration: build, ease: 'power2.out', params: { direction: 'in', wind: 'left', grain: 0.45 } }, ...tail]));
      if (c.sound) audio.push(sfx('swell', t0, 0.5), sfx('shimmer', r2(t0 + 0.5), 0.6), sfx('riser', r2(land - 1.5), 0.6), sfx('impact', r2(land - 0.04), 0.85), sfx('sparkle', r2(land + 0.8), 0.5));
    } else if (sting === 'shatter') {
      // Shards fly in out of the dark and slam together into the logo; a ring of light goes out from the impact.
      const t0 = 0.45, fly = 1.25, land = r2(t0 + fly);
      const tail = finish(land);
      layers.push({ id: 'ring', type: 'shape', name: 'Shockwave', shape: 'ellipse', box: { x: 50, y: 50, w: r2(W * 0.9), ratio: 1 }, start: 0, fill: 'transparent', stroke: mix(accent, '#ffffff', 0.4), strokeWidth: 0.35, clips: [
        { id: 'ring-k', preset: 'keyframes', start: r2(land - 0.02), duration: 0.9, params: { frames: [{ t: 0, opacity: 0, scale: 0.2 }, { t: 0.06, opacity: 0.9, scale: 0.35 }, { t: 0.9, opacity: 0, scale: 1.6, ease: 'power2.out' }] } }] });
      layers.push(logo([
        { id: 'logo-shards', preset: 'shatter', start: t0, duration: fly, ease: 'power3.in', params: { direction: 'in', x: 50, y: 50 } },
        { id: 'logo-hit', preset: 'shake', start: land, duration: 0.3, params: { strength: 5 } }, ...tail]));
      if (c.sound) audio.push(sfx('riser', r2(t0 - 0.1), 0.55), sfx('whoosh', r2(land - 0.45), 0.7), sfx('impact', r2(land - 0.03), 1), sfx('sub-hit', r2(land - 0.02), 0.8), sfx('sparkle', r2(land + 0.8), 0.5));
    } else if (sting === 'glitch') {
      // The logo cuts in on a broken signal: slices jump, colours split, scanlines roll; one more hiccup, then it
      // locks and the signal clears.
      const t0 = 0.4, lock = r2(t0 + 1.5);
      const tail = finish(lock);
      layers.push(logo([
        { id: 'logo-glitch', preset: 'tr-glitch', start: t0, duration: 0.55, params: { direction: 'in', intensity: 90 } },
        { id: 'logo-vhs', preset: 'scanlines', start: t0, duration: r2(lock - t0 + 0.15), params: { bleed: 1.1, jitter: 0.8, tracking: true } },
        { id: 'logo-hiccup', preset: 'shake', start: r2(t0 + 0.95), duration: 0.22, params: { strength: 4 } },
        { id: 'logo-hiccup2', preset: 'pixelate', start: r2(t0 + 0.95), duration: 0.3, ease: 'steps(4)', params: { direction: 'in', size: 18 } }, ...tail]));
      if (c.sound) audio.push(sfx('glitch', r2(t0 - 0.02), 0.8), sfx('beep', r2(t0 + 0.5), 0.25), sfx('glitch', r2(t0 + 0.93), 0.6), sfx('impact', r2(lock - 0.03), 0.7), sfx('sparkle', r2(lock + 0.8), 0.5));
    } else {
      // Ink: a drop lands and spreads into a slowly moving pool of the accent colour, and the logo is brushed on
      // over it in a few strokes.
      const t0 = 0.3, spread = 1, paint = 1.5, land = r2(t0 + spread + paint - 0.3);
      const tail = finish(land);
      const pool = (id, k, size, col, alpha, delay) => ({ id, type: 'shape', name: 'Ink', shape: 'ellipse', box: { x: 50 + k, y: 50 - k / 2, w: r2(W * size), ratio: 1.6 }, start: r2(t0 + delay),
        fill: `radial-gradient(closest-side, ${rgba(col, alpha)}, ${rgba(col, alpha * 0.85)} 70%, ${rgba(col, 0)})`, clips: [
          { id: `${id}-flow`, preset: 'liquid', start: r2(t0 + delay), duration: r2(end - t0 - delay), params: { speed: 1.3 } },
          { id: `${id}-k`, preset: 'keyframes', start: r2(t0 + delay), duration: r2(spread + 0.6), params: { frames: [{ t: 0, opacity: 0, scale: 0.05 }, { t: 0.25, opacity: 1, scale: 0.4, ease: 'power3.out' }, { t: r2(spread + 0.6), opacity: 0.55, scale: 1, ease: 'power2.out' }] } }] });
      // Splatter: drops thrown out by the landing, each with its own size and distance.
      const drops = [[-0.62, -0.5, 0.07], [0.7, -0.38, 0.05], [0.55, 0.62, 0.08], [-0.75, 0.42, 0.045], [0.08, -0.82, 0.04], [-0.2, 0.86, 0.06], [0.95, 0.1, 0.035]].map(([dx, dy, sz], i) => ({
        id: `drop-${i + 1}`, type: 'shape', name: 'Ink drop', shape: 'ellipse', box: { x: r2(50 + dx * W * 0.62), y: r2(50 + dy * H * 1.25), w: r2(W * sz), ratio: 1 }, start: r2(t0 + 0.08 + i * 0.03),
        fill: rgba(i % 2 ? accent : mix(accent, '#ffffff', 0.2), 0.9), clips: [
          { id: `drop-${i + 1}-in`, preset: 'pop', start: r2(t0 + 0.08 + i * 0.03), duration: 0.35, ease: 'back.out(2)', params: { direction: 'in', from: 0 } },
          { id: `drop-${i + 1}-k`, preset: 'keyframes', start: r2(t0 + 0.6), duration: 1.6, params: { frames: [{ t: 0, opacity: 1 }, { t: 1.6, opacity: 0.35, ease: 'power1.out' }] } }] }));
      layers.splice(layers.length - 3, 0, pool('ink-a', 0, 1.25, mix(accent, c.background || '#0d181a', 0.45), 0.9, 0), pool('ink-b', 4, 0.8, accent, 0.55, 0.15), ...drops);
      layers.push(logo([{ id: 'logo-brush', preset: 'brush', start: r2(t0 + spread - 0.3), duration: paint, ease: 'power1.inOut', params: { direction: 'in', strokes: 3, from: 'left' } }, ...tail]));
      if (c.sound) audio.push(sfx('drop', t0, 0.7), sfx('swish', r2(t0 + spread - 0.25), 0.55), sfx('swish', r2(t0 + spread + 0.25), 0.45), sfx('swish', r2(t0 + spread + 0.75), 0.4), sfx('reveal', r2(land - 0.05), 0.6), sfx('sparkle', r2(land + 0.8), 0.5));
    }
  } else {
    const t0 = 0.2, land = 1.85, flat = r2(land + 0.55), sheenAt = r2(flat + 0.55);
    end = r2(sheenAt + 1 + c.hold);
    poster = r2(sheenAt + 1.05);
    const model = { kind: 'svg', src: c.media, depth: 0.22, bevel: 0.5 };
    layers.push(haze(land, land + 0.3), dust(land - 0.3, end - land + 0.3), flare(land));
    layers.push({ id: 'shadow', type: 'shape', name: 'Shadow', shape: 'ellipse', box: { x: 50, y: r2(50 + H * 0.62), w: r2(W * 0.9), h: r2(H * 0.22) }, start: 0,
      fill: 'radial-gradient(closest-side, rgba(0,0,0,0.55), transparent)', clips: [
        { id: 'shadow-k', preset: 'keyframes', start: t0, duration: r2(land - t0), params: { frames: [{ t: 0, opacity: 0, scale: 0.4 }, { t: r2(land - t0), opacity: 1, scale: 1, ease: 'power3.out' }] } }] });
    layers.push({ id: 'logo-3d', type: 'model', name: 'Logo in 3D', model, material: { color: c.color || '#eef6f3', finish: 'metal' }, light: 1.25, box: { x: 50, y: 50, w: r2(W * 1.25), h: r2(H * 1.6) }, start: 0, end: r2(flat + 0.5), alt: '', clips: [
      { id: 'turn-in', preset: 'tumble-in', start: t0, duration: r2(land - t0), ease: 'power2.out', params: { direction: 'in', turn: -160, tilt: 35, scale: 0.5 } },
      { id: 'turn-push', preset: 'camera-push', start: t0, duration: r2(land - t0 + 0.4), ease: 'power2.out', params: { direction: 'in', distance: 2 } },
      { id: 'turn-fadein', preset: 'fade', start: t0, duration: 0.6, params: { direction: 'in', y: 0 } },
      { id: 'turn-fadeout', preset: 'fade', start: flat, duration: 0.45, params: { direction: 'out', y: 0 } },
    ] });
    layers.push({ id: 'logo', type: 'image', name: 'Logo', src: c.media, alt: c.alt ?? 'Logo', fit: 'contain', box: { x: 50, y: 50, w: W, h: H }, start: r2(flat - 0.05), clips: [
      { id: 'logo-in', preset: 'fade', start: r2(flat - 0.05), duration: 0.45, params: { direction: 'in', y: 0 } },
      { id: 'logo-sheen', preset: 'sheen', start: sheenAt, duration: 1, params: { angle: 115, width: 18, strength: 0.6, color: '#ffffff' } },
      { id: 'logo-glint', preset: 'glow', start: sheenAt, duration: 0.45, params: { direction: 'in', color: accent, size: 0.9, strength: 0.7 } },
      { id: 'logo-cool', preset: 'glow', start: r2(sheenAt + 0.45), duration: 0.9, params: { direction: 'out', color: accent, size: 0.9, strength: 0.7 } },
    ] });
    if (c.sound) audio.push(sfx('whoosh', t0, 0.8), sfx('swell', t0, 0.45), sfx('sub-hit', r2(land - 0.05), 0.9), sfx('sparkle', r2(sheenAt + 0.05), 0.5));
  }
  // A slow push-in on everything but the backdrop: the camera drifting closer the whole time.
  const back = layers.filter((l) => l.id === 'bg');
  const camera = { id: 'camera', type: 'group', name: 'Camera', start: 0, layers: layers.filter((l) => l.id !== 'bg'), clips: [
    { id: 'camera-push', preset: 'keyframes', start: 0, duration: end, ease: 'none', params: { frames: [{ t: 0, scale: sting === '3d-turn' ? 0.97 : 0.9 }, { t: end, scale: 1.03, ease: 'power1.out' }] } }] };
  layers.length = 0; layers.push(...back, camera);
  return {
    format: 'unysonplus-scene', version: 1, title: c.name, duration: end, mode: 'video',
    video: { formats: [c.fmt], fps: 30, platform: 'none', ...(c.transparent ? { transparent: true } : {}) },
    stage: { breakpoints: [{ id: c.fmt, label: c.fmt.replace('x', ':'), minWidth: 0, aspect: c.aspect }], background: bg },
    playback: { trigger: 'load', loop: false, posterTime: poster },
    layers, ...(audio.length ? { audio } : {}),
  };
}

export function logoText(r) {
  const NL = String.fromCharCode(10);
  return [
    `Logo reveal "${r.style}", ${r.seconds} s, then the finished logo for ${r.hold} s (${r.format}${r.transparent ? ', see-through' : ''}).`,
    `Scene: ${r.sceneFile}`,
    r.project ? `Project "${r.project.id}": ${r.project.link}` : '',
    r.lottie ? `Lottie: ${r.lottie.file} (${r.lottie.kb} KB, ${r.lottie.width} x ${r.lottie.height}, ${r.lottie.frames} frames at ${r.lottie.fps} fps), for a website preloader or any Lottie player.` : '',
    'Video: render it only when asked (scene_render / studio-cli render; --transparent --format webm for a see-through one, or an MP4 on the background).',
    ...r.notes.map((n) => `Note: ${n}`),
  ].filter(Boolean).join(NL);
}
