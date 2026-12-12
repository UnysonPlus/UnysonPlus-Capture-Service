// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Generated from the Studio's apps/studio/src/lib/lineChart.ts (esbuild): change it there, then regenerate this file.
// Agents reach it through the MCP tool scene_line_chart.
const CHART_DEFAULTS = { color: "#2AD38B", textColor: "#ffffff", at: 0, seconds: 0, x: 50, y: 55, w: 78, h: 0, window: 6, fromZero: false };
const r2 = (v) => Math.round(v * 100) / 100 + 0;
const fmt = (v) => {
  const abs = Math.abs(v);
  const digits = abs >= 100 || Number.isInteger(v) ? 0 : abs >= 10 ? 1 : 2;
  return v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });
};
function parseChartData(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(.*?)[\s,;:\t]+\(?(-?[$€£₱]?\s?-?[\d,]*\.?\d+)\s*([kKmM%]?)\)?\s*$/);
    if (!m) continue;
    const num = Number(m[2].replace(/[$€£₱,\s]/g, ""));
    if (!Number.isFinite(num)) continue;
    const mult = /k/i.test(m[3]) ? 1e3 : /m/i.test(m[3]) ? 1e6 : 1;
    out.push({ label: m[1].replace(/^["']|["']$/g, "").trim(), value: num * mult });
  }
  return out;
}
const autoSeconds = (n) => Math.round(Math.max(3, Math.min(30, (n - 1) * 0.55)) * 2) / 2;
const stageAspect = (scene) => {
  const a = scene.stage?.breakpoints?.[0]?.aspect;
  return a && a[0] > 0 && a[1] > 0 ? a[0] / a[1] : 16 / 9;
};
function buildLineChart(opts, aspect) {
  const o = { ...CHART_DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== void 0)) };
  const pts = (o.points || []).filter((p) => p && Number.isFinite(p.value));
  if (pts.length < 2) throw new Error("A line chart needs at least two numbers.");
  if (pts.length > 60) throw new Error("A line chart takes at most 60 points.");
  const id = o.id || "chart";
  const at = Math.max(0, o.at);
  const seconds = Math.max(0.5, Math.min(60, o.seconds || autoSeconds(pts.length)));
  const n = pts.length;
  const fit = !o.window || o.window >= n ? n : Math.max(2, Math.round(o.window));
  const follows = fit < n;
  const inset = Math.min(o.w * 0.12, 5);
  const left = o.x - o.w / 2 + inset;
  const gap = (o.w - inset * 2) / (fit - 1);
  const plotW = gap * (n - 1);
  const h = o.h > 0 ? o.h : aspect < 1 ? 34 : 60;
  const valueSize = Math.min(5, Math.max(3.6, gap * 0.28));
  const labelSize = Math.min(4, Math.max(3.4, gap * 0.22));
  const titleSize = Math.min(5.5, o.w * 0.06);
  const tall = (size) => size * aspect * 1.2;
  const chartTop = o.y - h / 2;
  const top = chartTop + (o.title ? tall(titleSize) * 1.3 : 0) + tall(valueSize * 1.25) * 1.15;
  const bottom = o.y + h / 2 - tall(labelSize) * 1.4;
  const values = pts.map((p) => p.value);
  let lo = Math.min(...values), hi = Math.max(...values);
  if (o.fromZero) lo = Math.min(0, lo);
  else lo -= (hi - lo) * 0.12;
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const span = hi - lo;
  const px = (i) => left + gap * i;
  const py = (v) => bottom - (v - lo) / span * (bottom - top);
  const boxW = plotW, boxH = bottom - top;
  const d = pts.map((p, i) => `${i ? "L" : "M"} ${r2((px(i) - left) / boxW * 100)} ${r2((py(p.value) - top) / boxH * 100)}`).join(" ");
  const yu = 1 / aspect;
  const seg = pts.slice(1).map((p, i) => Math.hypot(px(i + 1) - px(i), (py(p.value) - py(pts[i].value)) * yu));
  const total = seg.reduce((a, b) => a + b, 0) || 1;
  const times = [0];
  for (let i = 0, run = 0; i < seg.length; i++) {
    run += seg[i];
    times.push(r2(run / total * seconds));
  }
  let k = 0;
  const C = (preset, start, duration, params, ease) => ({ id: `${id}-c${k++}`, preset, start: r2(start), duration: r2(duration), ...params ? { params } : {}, ...ease ? { ease } : {} });
  const draw0 = 0.5;
  const lineColor = o.color;
  const soft = o.textColor;
  const unit = (v) => `${o.prefix ?? ""}${fmt(v)}${o.suffix ?? ""}`;
  const inner = [];
  const margin = gap * 0.5;
  inner.push({ id: `${id}-track`, type: "shape", shape: "rect", fill: "rgba(0,0,0,0)", box: { x: r2(left - margin + (plotW + margin * 2) / 2), y: r2(o.y), w: r2(plotW + margin * 2), h: r2(h) }, clips: [] });
  for (let g = 0; g < 3; g++) {
    const gy = top + (bottom - top) * g / 2;
    inner.push({ id: `${id}-grid${g}`, type: "shape", shape: "rect", fill: soft, opacity: 0.12, box: { x: r2(left + plotW / 2), y: r2(gy), w: r2(plotW), h: 0.25 }, clips: [C("wipe", draw0 - 0.4 + g * 0.06, 0.5, { from: "left" })] });
  }
  inner.push({ id: `${id}-line`, type: "path", d, stroke: lineColor, strokeWidth: 0.7, glow: 0.5, box: { x: r2(left + boxW / 2), y: r2(top + boxH / 2), w: r2(boxW), h: r2(boxH) }, clips: [C("draw", draw0, seconds, void 0, "none")] });
  pts.forEach((p, i) => {
    const t = draw0 + times[i];
    const last = i === n - 1;
    inner.push({ id: `${id}-pt${i}`, type: "shape", shape: "ellipse", fill: soft, box: { x: r2(px(i)), y: r2(py(p.value)), w: 1.3, ratio: 1 }, clips: [C("pop", t, 0.3, { from: 0 })] });
    inner.push({ id: `${id}-v${i}`, type: "text", text: unit(p.value), box: { x: r2(px(i)), y: r2(py(p.value) - 1.2 * aspect), anchor: "bottom" }, style: { fontSize: last ? valueSize * 1.25 : valueSize, fontWeight: 800, color: last ? lineColor : soft, fontFamily: "Montserrat" }, clips: [C("pop", t, 0.4, { from: 0.4 })] });
    inner.push({ id: `${id}-l${i}`, type: "text", text: p.label, box: { x: r2(px(i)), y: r2(bottom + tall(labelSize) * 0.85) }, style: { fontSize: labelSize, fontWeight: 600, color: soft, fontFamily: "Montserrat" }, opacity: 0.75, clips: [C("fade", t - 0.1, 0.4)] });
  });
  inner.push({ id: `${id}-tip`, type: "shape", shape: "ellipse", fill: lineColor, box: { x: r2(px(0)), y: r2(py(pts[0].value)), w: 2.2, ratio: 1 }, clips: [C("pop", draw0 - 0.3, 0.25, { from: 0 }), C("follow-path", draw0, seconds, { path: `${id}-line`, from: 0, to: 100 }, "none"), C("pulse", draw0 + seconds, 0.8, { scale: 1.35, times: 1 })] });
  const plotClips = [];
  if (follows) {
    const hold = left + (o.w - inset * 2) * 0.66;
    const maxShift = plotW - (o.w - inset * 2);
    const shiftAt = (x) => Math.max(0, Math.min(maxShift, x - hold));
    const tipX = (t) => {
      if (t <= 0) return px(0);
      if (t >= seconds) return px(n - 1);
      let i = 1;
      while (i < times.length - 1 && times[i] < t) i++;
      const a = times[i - 1], b = times[i];
      return px(i - 1) + (t - a) / Math.max(1e-6, b - a) * (px(i) - px(i - 1));
    };
    const keyTimes = /* @__PURE__ */ new Set([0, seconds, ...times]);
    const timeAtX = (x) => {
      for (let i = 1; i < n; i++) if (px(i) >= x) return times[i - 1] + (x - px(i - 1)) / (px(i) - px(i - 1)) * (times[i] - times[i - 1]);
      return seconds;
    };
    keyTimes.add(r2(timeAtX(hold)));
    keyTimes.add(r2(timeAtX(hold + maxShift)));
    const trackW = plotW + margin * 2;
    const frames = [...keyTimes].filter((t) => t >= 0 && t <= seconds).sort((a, b) => a - b).map((t) => ({ t: r2(t), x: r2(-shiftAt(tipX(t)) / trackW * 100) })).filter((f, i, all) => i === 0 || i === all.length - 1 || f.x !== all[i - 1].x || f.x !== all[i + 1].x);
    plotClips.push(C("keyframes", draw0, seconds, { frames }, "none"));
    const leaveAt = (i) => {
      for (let t = 0; t <= seconds; t += 0.02) if (px(i) - shiftAt(tipX(t)) < left - gap * 0.3) return t;
      return Infinity;
    };
    pts.forEach((_, i) => {
      const t = leaveAt(i);
      if (!Number.isFinite(t)) return;
      for (const lid of [`${id}-pt${i}`, `${id}-v${i}`, `${id}-l${i}`]) {
        const l = inner.find((x) => x.id === lid);
        l.clips.push(C("fade", Math.max(l.clips[0].start + l.clips[0].duration, draw0 + t - 0.3), 0.3, { direction: "out", x: 0, y: 0 }));
      }
    });
  }
  const plot = { id: `${id}-plot`, type: "group", name: "Chart", layers: inner, clips: plotClips };
  const outer = [plot];
  if (o.title) outer.unshift({ id: `${id}-title`, type: "text", text: o.title, box: { x: o.x, y: r2(chartTop + tall(titleSize) / 2) }, style: { fontSize: r2(titleSize), fontWeight: 700, color: soft, fontFamily: "Josefin Sans" }, clips: [C("text-rise", 0, 0.6)] });
  const end = r2(draw0 + seconds + 0.8);
  const layer = { id, type: "group", name: o.title ? `Line chart: ${o.title}` : "Line chart", start: at, layers: outer, clips: [] };
  return { layer, times: times.map((t) => r2(at + draw0 + t)), end: r2(at + end), follows };
}
function addLineChart(scene, opts) {
  const taken = /* @__PURE__ */ new Set();
  const walk = (list) => list.forEach((l) => {
    taken.add(l.id);
    if (l.type === "group") walk(l.layers);
  });
  walk(scene.layers);
  let id = opts.id || "chart";
  for (let i = 2; [...taken].some((t) => t === id || t.startsWith(`${id}-`)); i++) id = `${opts.id || "chart"}${i}`;
  const chart = buildLineChart({ ...opts, id }, stageAspect(scene));
  const duration = Math.max(scene.duration, Math.ceil(chart.end * 10) / 10);
  const fonts = [...scene.stage.fonts ?? []];
  const want = [["Montserrat", "family=Montserrat:wght@600;800"], ...opts.title ? [["Josefin Sans", "family=Josefin+Sans:wght@700"]] : []];
  for (const [family, q] of want) if (!fonts.some((f) => f.family === family)) fonts.push({ family, href: `https://fonts.googleapis.com/css2?${q}&display=swap` });
  return { scene: { ...scene, duration, stage: { ...scene.stage, fonts }, layers: [...scene.layers, chart.layer] }, chart };
}
export {
  CHART_DEFAULTS,
  addLineChart,
  autoSeconds,
  buildLineChart,
  parseChartData,
  stageAspect
};
