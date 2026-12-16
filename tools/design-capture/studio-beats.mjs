// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// GENERATED from apps/studio/src/lib/outline.ts (Kinetic Scenes) by its scripts/build-skill.mjs. Change it there.
// The outline ("beats"): a video described in a few lines, built into a full Kinetic Scenes scene in the brand's look.
// It is what a chat AI (ChatGPT, Gemini, any of them) writes most reliably, so the Studio opens it like a scene file.
//
//   { "title": "Spring menu", "format": "9x16",
//     "brand": { "bg": "#121212", "fg": "#F4EFE8", "accent": "#B08968", "font": "Jost", "transition": "wipe" },
//     "beats": [
//       { "kind": "headline", "text": "Fresh every *morning*", "sub": "Your neighbourhood café" },
//       { "kind": "photo", "image": "https://…/coffee.jpg", "text": "Coffee", "sub": "Roasted down the road" },
//       { "kind": "split", "images": ["a.jpg", "b.jpg"], "text": "Pastry & food" },
//       { "kind": "list", "text": "On the menu", "items": ["Coffee", "Pastry", "Lunch"] },
//       { "kind": "proof", "text": "★ 4.8", "sub": "300+ reviews" },
//       { "kind": "close", "text": "Your Café", "lines": ["12 Main St", "@yourcafe"] } ] }
//
// Each kind is a complete, designed beat (layout, type, entrances, a held frame that stays alive), and every beat after
// the first arrives through the brand's transition. Words are sized to fit their space and coloured to read on what is
// behind them. The close beat carries the credit at its foot, on the same frame as the person's own details. With a
// reference rhythm (the AI Dev Kit's studio-reference.mjs) beat lengths snap to the reference's moments. The result is
// an ordinary scene: every layer can be edited in the Studio.
//
// THE SOURCE is apps/studio/src/lib/outline.ts in the Kinetic Scenes repository. The AI Dev Kit's studio-beats.mjs is
// generated from it (scripts/build-skill.mjs): no imports, and nothing only a browser or only Node has.
const r2 = (x) => Math.round(x * 100) / 100;
const FORMATS = { '9x16': [9, 16], '1x1': [1, 1], '4x5': [4, 5], '16x9': [16, 9] };
export const KINDS = ['headline', 'photo', 'split', 'list', 'proof', 'logo', 'close'];
const LENGTH = { headline: 2.6, photo: 3.2, split: 3.6, list: 3.8, proof: 2.8, logo: 2.6, close: 4.5 };
const CREDIT = ['Made with', 'kinetic-scenes.unysonplus.com'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && !!v.trim();
/** True for a document written as an outline (it has beats, and no layers of its own). */
export const isOutline = (doc) => isObj(doc) && Array.isArray(doc.beats) && !Array.isArray(doc.layers);
/** Checks an outline; returns problems in plain words, each saying how to fix it (empty when it can be built). */
export function checkBeats(doc) {
    const problems = [];
    if (!isObj(doc) || !Array.isArray(doc.beats) || !doc.beats.length)
        return ['Give at least one beat in "beats".'];
    if (doc.beats.length > 120)
        return ['Use at most 120 beats.'];
    if (doc.format !== undefined && !FORMATS[doc.format])
        problems.push(`"format" is "${doc.format}" (use ${Object.keys(FORMATS).join(', ')}).`);
    doc.beats.forEach((b, i) => {
        const at = `Beat ${i + 1}`;
        if (!isObj(b)) {
            problems.push(`${at}: must be an object such as { "kind": "headline", "text": "…" }.`);
            return;
        }
        if (!KINDS.includes(b.kind))
            problems.push(`${at}: unknown kind "${b.kind}" (use ${KINDS.join(', ')}).`);
        for (const k of ['text', 'sub', 'image', 'bg', 'color'])
            if (b[k] !== undefined && b[k] !== null && typeof b[k] !== 'string')
                problems.push(`${at}: "${k}" must be text in quotes.`);
        for (const k of ['images', 'items', 'lines'])
            if (b[k] !== undefined && (!Array.isArray(b[k]) || b[k].some((x) => typeof x !== 'string')))
                problems.push(`${at}: "${k}" must be a list of texts, such as ["one", "two"].`);
        if (b.seconds !== undefined && !(Number(b.seconds) > 0 && Number(b.seconds) <= 120))
            problems.push(`${at}: "seconds" must be between 0 and 120.`);
        if (b.kind === 'photo' && !b.image)
            problems.push(`${at}: a photo beat needs "image" (without a picture, use a headline beat).`);
        if (b.kind === 'split' && (!Array.isArray(b.images) || b.images.length < 2))
            problems.push(`${at}: a split beat needs two "images".`);
        if (b.kind === 'list' && (!Array.isArray(b.items) || !b.items.length))
            problems.push(`${at}: a list beat needs "items".`);
        if (['headline', 'proof'].includes(b.kind) && !b.text)
            problems.push(`${at}: a ${b.kind} beat needs "text".`);
    });
    const kinds = doc.beats.map((b) => b?.kind);
    if (kinds.filter((k) => k === 'close').length > 1)
        problems.push('Only one close beat: the video ends on it.');
    else if (kinds.includes('close') && kinds[kinds.length - 1] !== 'close')
        problems.push('The close beat must be the last one (it carries the credit).');
    return problems;
}
/** Beat lengths: each beat's own (or its kind's default), scaled to `duration`, then snapped to the rhythm's moments. */
/** Seconds it takes to read a beat once it has arrived. */
const reading = (b) => {
    const words = [b.text, b.sub, ...(b.kind === 'list' ? b.items ?? [] : []), ...(b.kind === 'close' ? b.lines ?? [] : [])].filter(isText).join(' ').split(/\s+/).filter(Boolean).length;
    return 1.1 + words * 0.27;
};
export function beatTimes(beats, { duration, rhythm } = {}) {
    // A beat is never shorter than it takes to read, whatever was asked for (unless the whole length is fixed).
    let lens = beats.map((b) => Math.max(Number(b.seconds) || LENGTH[b.kind] || 3, duration || rhythm ? 0 : reading(b)));
    const total = lens.reduce((a, b) => a + b, 0);
    const target = Number(duration) || (rhythm ? rhythm.duration : total);
    lens = lens.map((l) => (l * target) / total);
    const starts = [];
    let at = 0;
    for (const l of lens) {
        starts.push(at);
        at += l;
    }
    if (rhythm && rhythm.moments?.length) {
        const k = target / rhythm.duration;
        const moments = rhythm.moments.map((m) => m.t * k);
        for (let i = 1; i < starts.length; i++) {
            const near = moments.filter((t) => Math.abs(t - starts[i]) <= 0.6 && t > starts[i - 1] + 1 && t < target - 1.2).sort((a, b) => Math.abs(a - starts[i]) - Math.abs(b - starts[i]))[0];
            if (near !== undefined)
                starts[i] = near;
        }
    }
    return starts.map((s, i) => ({ start: r2(s), end: r2(i + 1 < starts.length ? starts[i + 1] : target) }));
}
// ---- colour ----
const rgb = (c) => {
    const h = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c)?.[1];
    if (!h)
        return null;
    const f = h.length === 3 ? [...h].map((x) => x + x).join('') : h;
    return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const lum = (c) => c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
/** WCAG contrast of two hex colours; 21 (nothing to say) when either is not hex. */
const contrast = (a, b) => {
    const x = rgb(a), y = rgb(b);
    if (!x || !y)
        return 21;
    const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
    return (hi + 0.05) / (lo + 0.05);
};
/** The first of the colours that reads on `bg` (4.5:1), else whichever of them, near-black or white reads best. */
const readable = (bg, ...tries) => tries.find((c) => contrast(c, bg) >= 4.5)
    ?? [...tries, '#111111', '#ffffff'].sort((a, b) => contrast(b, bg) - contrast(a, bg))[0];
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return x && y ? hex(x.map((v, i) => v + (y[i] - v) * t)) : a; };
const fade = (c, a) => { const x = rgb(c); return x ? `rgba(${x.join(',')},${a})` : a ? c : 'transparent'; };
/** A colour or gradient as given, or the fallback: nothing that could load a file or carry other CSS. */
const colour = (v, fallback) => (typeof v === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+|(rgba?|hsla?|oklch|linear-gradient|radial-gradient)\([^;{}]*\))$/i.test(v.trim()) && !/url\(/i.test(v) ? v.trim() : fallback);
// ---- fitting words to their space ----
const plain = (s) => s.replace(/\*/g, '');
/** How wide a font's bold letters run against the average sans. Anything else counts as 1: a little roomy, so words never wrap more than planned. */
const WIDE_FONTS = [[/^(montserrat|unbounded|syne|archivo black|krona)/i, 1.1], [/^(poppins|raleway|sora|lexend|outfit)/i, 1.04], [/^(oswald|bebas|anton|barlow condensed|league gothic|teko)/i, 0.72], [/^(jost|josefin|dm sans|nunito|lato)/i, 0.95]];
/** Lays words out in lines of our own choosing, so the space they take is known before anything is drawn. */
const setter = (font) => {
    const k = WIDE_FONTS.find(([re]) => re.test(font))?.[1] ?? 1;
    const widthOf = (s, upper, spacing) => [...plain(s)].reduce((n, ch) => n + k * (/[ilj.,'!|:]/.test(ch) ? 0.34 : /[mwMW@%★]/.test(ch) ? 0.97 : upper || ch !== ch.toLowerCase() ? 0.74 : 0.63) + spacing, 0);
    const breakAt = (words, widths, room) => {
        const lines = [[]];
        let w = 0;
        words.forEach((word, i) => {
            if (w && w + 0.28 + widths[i] > room) {
                lines.push([]);
                w = 0;
            }
            w += (w ? 0.28 : 0) + widths[i];
            lines[lines.length - 1].push(word);
        });
        return lines;
    };
    /** At `size` in `room` (the same units): as few lines as possible, then evened out so no word is left alone. */
    const lay = (text, size, room, upper, spacing) => {
        let fits = true;
        const out = [];
        for (const part of text.split('\n')) {
            const words = part.trim().split(/\s+/), widths = words.map((w) => widthOf(w, upper, spacing));
            const full = room / size, longest = Math.max(...widths);
            if (longest > full)
                fits = false;
            let lines = breakAt(words, widths, full);
            for (let r = full * 0.97; r >= longest && lines.length > 1; r *= 0.97) {
                const t = breakAt(words, widths, r);
                if (t.length > lines.length)
                    break;
                lines = t;
            }
            out.push(...lines.map((l) => l.join(' ')));
        }
        // Words in *asterisks* that fall on two lines keep their asterisks on both.
        let open = false;
        const marked = out.map((l) => { const lead = open ? '*' : ''; if ((l.match(/\*/g)?.length ?? 0) % 2)
            open = !open; return lead + l + (open ? '*' : ''); });
        return { text: marked.join('\n'), lines: out.length, fits };
    };
    /** The largest size up to `max` at which the words keep to `maxLines` and no word is wider than the room. */
    return (text, max, room, maxLines, { upper = false, spacing = 0, min = 3 } = {}) => {
        let size = max, r = lay(text, size, room, upper, spacing);
        while (size > min && !(r.fits && r.lines <= maxLines)) {
            size -= 0.25;
            r = lay(text, size, room, upper, spacing);
        }
        return { size, lines: r.lines, text: r.text };
    };
};
/** Builds the scene. Throws, with the problems in plain words, when the outline cannot be built. */
export function beatsScene(doc, { duration, rhythm, title, music, picture = (s) => s } = {}) {
    const problems = checkBeats(doc);
    if (problems.length)
        throw new Error(problems.join(' '));
    const format = doc.format && FORMATS[doc.format] ? doc.format : '9x16';
    const [aw, ah] = FORMATS[format];
    const tall = ah > aw;
    const given = isObj(doc.brand) ? doc.brand : {};
    const bg = colour(given.bg, '#0d0d0f');
    const b = {
        bg, accent: colour(given.accent, '#00B295'), fg: readable(bg, colour(given.fg, '#ffffff')),
        muted: isText(given.muted) ? colour(given.muted, '') : '',
        font: isText(given.font) ? given.font.split(',')[0].replace(/["']/g, '').trim() : 'Inter',
        logo: isText(given.logo) ? given.logo : '', transition: given.transition ?? 'slash',
    };
    /** A quieter version of a text colour for second lines, still easy to read. */
    const quiet = (ink, on) => { const m = mix(ink, on, 0.25); return contrast(m, on) >= 4.5 ? m : ink; };
    const times = beatTimes(doc.beats, { duration: duration || doc.duration, rhythm });
    const layers = [];
    const W = tall ? 1 : aw / ah; // text sizes are in stage-width units, so wide formats need smaller numbers
    const H = tall ? aw / ah : 1; // how much of the stage's height one size unit takes
    const size = (n) => r2(n / W);
    const fit = setter(b.font);
    const D = (tall ? 1 : W > 1 ? 0.9 : 0.72) / W; // the size of the shapes round the edges
    let uid = 0;
    const id = (p) => `${p}-${++uid}`;
    const clip = (preset, start, length, params, ease) => ({ id: id('c'), preset, start: r2(start), duration: r2(length), ...(ease ? { ease } : {}), ...(params ? { params } : {}) });
    // On vertical video the apps cover the top ~10%, the bottom ~22% and a strip ~15% wide on the right (their buttons),
    // so words sit between 12% and 75% down, centred a little left of the middle and no wider than 74%.
    const MID = tall ? 46 : 50, WORDS = tall ? 74 : 80;
    const text = (name, value, box, style, start, end, clips, extra = {}) => layers.push({ id: id('t'), name, type: 'text', text: value, box, style: { fontFamily: b.font, color: b.fg, align: 'center', ...style }, start: r2(start), end: r2(end), clips, ...extra });
    const shape = (name, fill, box, start, end, clips, extra = {}) => layers.push({ id: id('s'), name, type: 'shape', shape: 'rect', fill, box, start: r2(start), end: r2(end), clips, ...extra });
    const image = (name, src, box, start, end, clips, extra = {}) => layers.push({ id: id('i'), name, type: 'image', src: picture(src), fit: 'cover', box, start: r2(start), end: r2(end), clips, ...extra });
    /** Blocks of words stacked round a height: the middle (in % of the stage) of each, from how tall each one is. */
    const stack = (centre, blocks) => {
        const h = blocks.map((k) => k.size * k.lines * k.lh * H);
        const total = h.reduce((s, v, i) => s + v + (i ? blocks[i].gap ?? 3 : 0), 0);
        let y = tall ? Math.max(13, Math.min(74 - total, centre - total / 2)) : centre - total / 2;
        return h.map((v, i) => { if (i)
            y += blocks[i].gap ?? 3; const mid = y + v / 2; y += v; return r2(mid); });
    };
    /** The arrival of a beat: the base layer comes in through the brand's transition. */
    const arrive = (i, s) => {
        if (i === 0)
            return [clip('fade', s, 0.5)];
        if (b.transition === 'wipe')
            return [clip('wipe', s, 0.6, { direction: 'in', from: i % 2 ? 'left' : 'right' })];
        if (b.transition === 'fade')
            return [clip('soft-wipe', s, 0.7, { direction: 'in', from: 'left', feather: 30 })];
        return [clip('tr-slash', s, 0.6, { direction: 'in', angle: 25, color: b.accent, glow: false })];
    };
    const full = { x: 50, y: 50, w: 100, h: 100 };
    /**
     * What moves behind the words of a beat with no picture, a different one each time, so a video made only of words
     * does not sit on one flat wall. It keeps to the edges, where no words are.
     */
    let scenery = 0;
    const backdrop = (s, e, on, last = false) => {
        const ink = contrast(b.accent, on) >= 1.6 ? b.accent : readable(on, b.fg, b.bg);
        const len = e - s, go = s + 0.25;
        const move = (x, y, rotate = 0) => clip('drift', s, len, { x, y, scale: 1.18, rotate }, 'none');
        const round = { shape: 'ellipse' };
        const ring = (name, x, y, w, delay, opacity) => shape(name, 'transparent', { x, y, w, ratio: 1 }, s, e, [clip('pop', go + delay, 0.9), move(-4, -4)], { ...round, stroke: ink, strokeWidth: r2(0.5 * D), opacity });
        const glow = (x, y, dx, dy) => shape('Glow', `radial-gradient(circle, ${fade(ink, 0.32)} 0%, ${fade(ink, 0)} 68%)`, { x, y, w: r2(130 * D), ratio: 1 }, s, e, [clip('fade', go, 0.8), move(dx, dy)], round);
        const k = last ? 3 : scenery++ % 4;
        if (k === 0) {
            glow(88, 10, -16, 10);
            shape('Circle', ink, { x: 8, y: 100, w: r2(46 * D), ratio: 1 }, s, e, [clip('pop', go + 0.1, 0.8), move(8, -8)], round);
        }
        else if (k === 1) {
            [0, 1, 2].forEach((n) => ring(`Ring ${n + 1}`, 100, tall ? 97 : 100, r2((30 + n * 18) * D), n * 0.14, r2(0.9 - n * 0.28)));
        }
        else if (k === 2) {
            [0, 1, 2].forEach((n) => {
                shape(`Bar ${n + 1}`, ink, { x: 0, y: (tall ? 84 : 88) + n * 3.4, w: 62 - n * 18, h: 1.1, anchor: 'left' }, s, e, [clip('grow', go + n * 0.12, 0.7, { direction: 'in', axis: 'x', origin: 'start' }), move(6, 0)], { opacity: r2(1 - n * 0.28) });
            });
            shape('Corner', ink, { x: 100, y: 0, w: r2(26 * D), ratio: 1, rotate: 45 }, s, e, [clip('pop', go + 0.2, 0.8), move(-6, 6, 12)]);
        }
        else {
            glow(6, 90, 16, -10);
            ring('Ring', 94, 3, r2(34 * D), 0.1, 0.9);
            if (!last)
                shape('Dot', ink, { x: 84, y: tall ? 91 : 92, w: r2(8 * D), ratio: 1 }, s, e, [clip('pop', go + 0.35, 0.6), move(-40, -30)], round);
        }
    };
    doc.beats.forEach((beat, i) => {
        const { start: s, end: e } = times[i];
        const len = e - s;
        const enter = s + (i ? 0.5 : 0.15);
        const hold = () => clip('drift', s, len, { x: 0, y: -2, scale: 1.05, rotate: 0 }, 'none');
        // In a long beat the second line waits a little, so something new happens after the first words have landed.
        const later = enter + Math.max(0.4, Math.min(1.8, (len - reading(beat)) * 0.6));
        const wide = WORDS * W;
        /** The beat's flat background, every second one a shade towards the accent. */
        const wall = beat.bg ? colour(beat.bg, b.bg) : beat.kind === 'proof' || beat.kind === 'close' ? b.accent : i % 2 ? mix(b.bg, b.accent, 0.12) : b.bg;
        const ink = beat.color ? readable(wall, colour(beat.color, b.fg)) : readable(wall, b.fg, b.bg);
        /** Words in *asterisks* take the accent colour where it reads, and never show the asterisks. */
        const accent = { accent: contrast(b.accent, wall) >= 3 ? b.accent : ink };
        switch (beat.kind) {
            case 'headline': {
                shape('Background', wall, full, s, e, arrive(i, s));
                backdrop(s, e, wall);
                const h = fit(beat.text, 13, wide, tall ? 4 : 3, { spacing: -0.02 });
                const u = beat.sub ? fit(beat.sub, 5, wide, tall ? 3 : 2) : null;
                const [y, ys] = stack(tall ? 44 : 49, [{ ...h, lh: 1.05 }, ...(u ? [{ ...u, lh: 1.3, gap: 3.4 }] : [])]);
                text('Headline', h.text, { x: MID, y, w: WORDS }, { fontSize: size(h.size), fontWeight: 800, lineHeight: 1.05, letterSpacing: -0.02, color: ink, ...accent }, s, e, [clip('text-rise', enter, 0.8, { direction: 'in', by: 'words', stagger: 0.08 }), hold()]);
                if (u)
                    text('Line', u.text, { x: MID, y: ys, w: WORDS }, { fontSize: size(u.size), fontWeight: 500, lineHeight: 1.3, color: b.muted || quiet(ink, wall), ...accent }, s, e, [clip('fade', later, 0.5)]);
                break;
            }
            case 'photo': {
                image('Photo', beat.image, full, s, e, [...arrive(i, s), hold()], { alt: beat.alt || plain(beat.text || '') });
                if (beat.text || beat.sub)
                    shape('Shade', 'linear-gradient(180deg, rgba(0,0,0,0) 35%, rgba(0,0,0,.78) 100%)', full, s, e, [clip('fade', s + 0.2, 0.5)]);
                const h = beat.text ? fit(beat.text, 9, wide, 3, { upper: true, spacing: 0.04 }) : null;
                const u = beat.sub ? fit(beat.sub, 4.6, wide, 2) : null;
                const ys = stack(tall ? 66 : 78, [...(h ? [{ ...h, lh: 1.1 }] : []), ...(u ? [{ ...u, lh: 1.3, gap: 2 }] : [])]);
                const white = { color: '#ffffff', accent: '#ffffff' };
                if (h)
                    text('Caption', h.text, { x: MID, y: ys[0], w: WORDS }, { fontSize: size(h.size), fontWeight: 800, lineHeight: 1.1, uppercase: true, letterSpacing: 0.04, ...white }, s, e, [clip('text-rise', enter, 0.7, { direction: 'in', by: 'chars', stagger: 0.025 })]);
                if (u)
                    text('Line', u.text, { x: MID, y: ys[h ? 1 : 0], w: WORDS }, { fontSize: size(u.size), fontWeight: 500, lineHeight: 1.3, ...white }, s, e, [clip('fade', enter + 0.4, 0.5)]);
                break;
            }
            case 'split': {
                shape('Background', b.bg, full, s, e, arrive(i, s));
                const [a, c] = beat.images;
                const half = tall ? [{ x: 50, y: 25, w: 100, h: 50 }, { x: 50, y: 75, w: 100, h: 50 }] : [{ x: 25, y: 50, w: 50, h: 100 }, { x: 75, y: 50, w: 50, h: 100 }];
                image('Photo 1', a, half[0], s, e, [clip('wipe', s + 0.15, 0.7, { direction: 'in', from: tall ? 'left' : 'top' }), hold()]);
                image('Photo 2', c, half[1], s, e, [clip('wipe', s + 0.45, 0.7, { direction: 'in', from: tall ? 'right' : 'bottom' }), hold()]);
                shape('Divider', b.accent, tall ? { x: 50, y: 50, w: 100, h: 0.6 } : { x: 50, y: 50, w: 0.4, h: 100 }, s, e, [clip('wipe', s + 0.8, 0.5, { direction: 'in', from: 'left' })]);
                if (beat.text) {
                    const h = fit(beat.text, 7, wide * 0.9, 2, { upper: true, spacing: 0.06 });
                    text('Label', h.text, { x: MID, y: 50 }, { fontSize: size(h.size), fontWeight: 800, uppercase: true, letterSpacing: 0.06, accent: b.fg }, s, e, [clip('text-slam', s + 1, 0.6)], { pill: { fill: b.bg, padX: 0.6, padY: 0.3, radius: 0.2 } });
                }
                break;
            }
            case 'list': {
                shape('Background', wall, full, s, e, arrive(i, s));
                backdrop(s, e, wall);
                const items = beat.items.slice(0, 6);
                const listW = tall ? 66 : 62, left = tall ? 15 : 21;
                // One size for every item, the one at which the longest fits, so the list reads as a list.
                // Kept to a line each when that costs little size; otherwise two.
                const most = tall ? 6 : 5.6, one = Math.min(most, ...items.map((t) => fit(t, most, listW * W, 1).size));
                const n = one >= 5 ? one : Math.min(most, ...items.map((t) => fit(t, most, listW * W, 2).size));
                const rows = items.map((t) => ({ ...fit(t, n, listW * W, 2, { min: n }), lh: 1.2, gap: tall ? 3.4 : items.length > 4 ? 2.6 : 4.2 }));
                const h = beat.text ? fit(beat.text, 8.5, wide, tall ? 3 : 2, { spacing: -0.01 }) : null;
                const ys = stack(tall ? 44 : 50, [...(h ? [{ ...h, lh: 1.08 }] : []), ...rows.map((r, k) => (k || !h ? r : { ...r, gap: 6 }))]);
                if (h)
                    text('Title', h.text, { x: MID, y: ys[0], w: WORDS }, { fontSize: size(h.size), fontWeight: 800, lineHeight: 1.08, letterSpacing: -0.01, color: ink, ...accent }, s, e, [clip('text-rise', enter, 0.7, { direction: 'in', by: 'words', stagger: 0.06 }), hold()]);
                // Items are spread over a long beat, one at a time, instead of all arriving at once and then nothing.
                const step = Math.max(0.2, Math.min(1.4, (len - 2.6) / (items.length + 0.5)));
                rows.forEach((row, k) => {
                    const y = ys[k + (h ? 1 : 0)], t = enter + 0.5 + k * step;
                    shape(`Mark ${k + 1}`, contrast(b.accent, wall) >= 1.6 ? b.accent : ink, { x: left - (tall ? 5 : 3), y, w: r2(2.2 / W), ratio: 1 }, s, e, [clip('pop', t, 0.4)], { shape: 'ellipse' });
                    text(`Item ${k + 1}`, row.text, { x: left, y, w: listW, anchor: 'left' }, { fontSize: size(n), fontWeight: 600, lineHeight: 1.2, align: 'left', color: ink, ...accent }, s, e, [clip(k % 2 ? 'stack-in' : 'slide', t + (k % 3) * 0.04, 0.5, k % 2 ? { direction: 'in' } : { direction: 'in', from: 'left', distance: 30 })]);
                });
                break;
            }
            case 'proof': {
                shape('Background', wall, full, s, e, arrive(i, s));
                backdrop(s, e, wall);
                const h = fit(beat.text, tall ? 24 : 22, wide, tall ? 4 : 2, { spacing: -0.03 });
                const u = beat.sub ? fit(beat.sub, 5, wide, tall ? 3 : 2, { spacing: 0.02 }) : null;
                const [y, ys] = stack(tall ? 44 : 49, [{ ...h, lh: 1.05 }, ...(u ? [{ ...u, lh: 1.3, gap: 4.4 }] : [])]);
                text('Proof', h.text, { x: MID, y, w: WORDS }, { fontSize: size(h.size), fontWeight: 800, lineHeight: 1.05, letterSpacing: -0.03, color: ink, ...accent }, s, e, [clip('text-slam', enter, 0.7), hold()]);
                if (u)
                    text('Line', u.text, { x: MID, y: ys, w: WORDS }, { fontSize: size(u.size), fontWeight: 600, lineHeight: 1.3, color: ink, ...accent }, s, e, [clip('text-tracking', later, 0.9)]);
                break;
            }
            case 'logo': {
                shape('Background', wall, full, s, e, arrive(i, s));
                backdrop(s, e, wall);
                const logo = beat.image || b.logo;
                const h = beat.text ? fit(beat.text, logo ? 7 : 12, wide, 3, { upper: true, spacing: 0.08 }) : null;
                if (logo)
                    image('Logo', logo, { x: MID, y: 38, w: tall ? 34 : 18, ratio: beat.ratio || 1 }, s, e, [clip('pop', enter, 0.6), hold()], { fit: 'contain', alt: 'Logo' });
                if (h)
                    text('Name', h.text, { x: MID, y: logo ? (tall ? 56 : 66) : 46, w: WORDS }, { fontSize: size(h.size), fontWeight: 800, lineHeight: 1.1, letterSpacing: 0.08, uppercase: true, color: ink, ...accent }, s, e, [clip('text-tracking', enter + 0.3, 1)]);
                break;
            }
            case 'close': {
                shape('Background', wall, full, s, e, arrive(i, s));
                backdrop(s, e, wall, true);
                const logo = beat.image || b.logo;
                const lines = (beat.lines || []).slice(0, 4);
                const h = beat.text ? fit(beat.text, 11, wide, 2, { upper: true, spacing: 0.04 }) : null;
                const n = Math.min(4.6, ...lines.map((l) => fit(l, 4.6, wide, 2).size));
                const rows = lines.map((l) => fit(l, n, wide, 2, { min: n }));
                const ys = stack(tall ? (logo ? 48 : 40) : logo ? 54 : 44, [...(h ? [{ ...h, lh: 1.1 }] : []), ...rows.map((r, k) => ({ ...r, lh: 1.25, gap: k || !h ? 1.6 : 4 }))]);
                if (logo)
                    image('Logo', logo, { x: MID, y: tall ? 20 : 19, w: tall ? 20 : 10, ratio: beat.ratio || 1 }, s, e, [clip('pop', enter, 0.6)], { fit: 'contain', alt: 'Logo' });
                if (h)
                    text('Name', h.text, { x: MID, y: ys[0], w: WORDS }, { fontSize: size(h.size), fontWeight: 800, lineHeight: 1.1, letterSpacing: 0.04, uppercase: true, color: ink, ...accent }, s, e, [clip('text-rise', enter + 0.2, 0.7, { direction: 'in', by: 'chars', stagger: 0.03 }), hold()]);
                rows.forEach((row, k) => {
                    text(`Detail ${k + 1}`, row.text, { x: MID, y: ys[k + (h ? 1 : 0)], w: WORDS }, { fontSize: size(n), fontWeight: 500, lineHeight: 1.25, color: ink, ...accent }, s, e, [clip('fade', enter + 0.7 + k * 0.25, 0.5)]);
                });
                // The credit, on the person's own closing frame (never a separate end card).
                text('Credit', CREDIT.join('\n'), { x: MID, y: tall ? 72 : 81, w: WORDS }, { fontSize: size(3.6), fontWeight: 500, lineHeight: 1.35, color: ink }, s, e, [clip('fade', enter + 1.1, 0.6)]);
                break;
            }
        }
    });
    const total = times[times.length - 1].end;
    return {
        format: 'unysonplus-scene', version: 1, title: title || doc.title || 'Beats', duration: r2(total), mode: 'video',
        video: { formats: [format], fps: 30, platform: format === '16x9' ? 'youtube' : format === '9x16' ? 'shorts' : 'none' },
        stage: { breakpoints: [{ id: format, label: format.replace('x', ':'), minWidth: 0, aspect: [aw, ah] }], heightMode: 'fill', background: b.bg, safeArea: 0.06,
            fonts: b.font && !/^(Arial|Helvetica|system-ui|sans-serif|serif)$/i.test(b.font) ? [{ family: b.font, href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(b.font)}:wght@300;400;500;600;700;800&display=swap` }] : [] },
        playback: { trigger: 'load', loop: false, posterTime: r2(Math.min(2.2, times[0].end * 0.8)) },
        layers,
        markers: doc.beats.map((beat, i) => ({ id: `b${i + 1}`, t: times[i].start, label: `${i + 1} ${beat.kind}` })),
        audio: music ? [{ id: 'music', name: 'Music', role: 'music', src: music, start: 0, volume: 0.5 }] : [],
    };
}
