// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Logo animation: a logo file → a Kinetic Scenes project where the logo reveals itself (the player's Logo reveal
// clip: an SVG draws its outline and fills, or its letters rise; any logo wipes, opens from a circle or pops), plus
// the same reveal as a Lottie file for a website preloader. Agents reach it through the MCP tool logo_animation and
// `studio-cli logo`. The video is rendered only when the person asks (scene_render, transparent for see-through).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { playerBase as defaultPlayer } from './studio-tools.mjs';

export const LOGO_STYLES = ['draw', 'letters', 'wipe', 'circle', 'pop'];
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
