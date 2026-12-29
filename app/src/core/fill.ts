/**
 * Letters and signs a font lacks, built from the parts it has: ğ from its g and a breve, ş from its s and a cedilla,
 * the curly quote from its comma, the long dash from its hyphen. An accent the font lacks too is made from one it
 * has (a caron is a circumflex upside down), taken off a letter that wears it, or drawn to the font's stroke
 * (core/kit). A built letter is a composite of its letter, so it follows every slider, and it takes the letter's
 * pair spacing. A letter with a drawing of its own, such as ß or æ, is not guessed: it stays missing.
 */
import { TICKED } from "./kern";
import { accentOf } from "./accents";
import { withAlike } from "./alike";
import { GROUPS } from "./charcheck";
import { glyphMap } from "./cmap";
import { writeCmap } from "./draw";
import { flatten } from "./flatten";
import { glyphData, outline, rings, segments, type Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { KIT, KIT_RANGE, kitDrawings, kitMark, type Kit, type KitPart } from "./kit";
import { moreGlyphs } from "./moreGlyphs";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { stemAt } from "./stem";
import { readOutline } from "./svg";
import { encodeComposite, encodeSimple, plainOffset, readSource, type Matrix, type Part } from "./transform";
import type { Tuple } from "./variation";

/** The letters a font should have to write Europe's Latin languages. */
export const LETTERS: readonly string[] = [...new Set([...GROUPS.flatMap((g) => g.letters),
  ..."ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİıĴĵĶķĹĺĻļĽľŁłŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžȘșȚț"])];
/** The signs programs type by themselves or a text needs often; the space that keeps two words together and the hyphen a line may break at among them. */
export const SIGNS: readonly string[] = [..."\u00a0\u00ad\u2019\u2018\u201c\u201d\u201a\u201e\u2026\u2013\u2014\u2010\u2011\u00b7\u2022¡¿‹›«»€£₺×÷°"];

const GRAVE = 0x300, ACUTE = 0x301, CIRCUMFLEX = 0x302, TILDE = 0x303, MACRON = 0x304, BREVE = 0x306, DOT = 0x307, DIAERESIS = 0x308, RING = 0x30a, DOUBLE_ACUTE = 0x30b, CARON = 0x30c, COMMA = 0x326, CEDILLA = 0x327, OGONEK = 0x328;
/** Each accent standing by itself, as a font has it for typing it alone. */
const ALONE: Readonly<Record<number, readonly number[]>> = { [GRAVE]: [0x60], [ACUTE]: [0xb4], [CIRCUMFLEX]: [0x2c6], [TILDE]: [0x2dc], [MACRON]: [0xaf, 0x2c9], [BREVE]: [0x2d8], [DOT]: [0x2d9], [DIAERESIS]: [0xa8], [RING]: [0x2da], [DOUBLE_ACUTE]: [0x2dd], [CARON]: [0x2c7], [CEDILLA]: [0xb8], [OGONEK]: [0x2db] };
/** A letter each accent is drawn for in the slider alphabet, and letters of a font that wear it. */
const WORN: Readonly<Record<number, string>> = { [GRAVE]: "èàòùì", [ACUTE]: "éáóúí", [CIRCUMFLEX]: "êâôûî", [TILDE]: "ñãõ", [MACRON]: "ēāōū", [BREVE]: "ğăŭ", [DOT]: "żėċ", [DIAERESIS]: "öüäë", [RING]: "åů", [DOUBLE_ACUTE]: "őű", [CARON]: "čšžěřň", [COMMA]: "șț", [CEDILLA]: "çş", [OGONEK]: "ęą" };
const BELOW = new Set([COMMA, CEDILLA, OGONEK]);
/** Letters that wear a comma where Unicode says cedilla, and those whose caron is a tick beside them. */
const WITH_COMMA = "ĢĶķĻļŅņŖŗ";

const XY_VALUES = 2, ROUND_XY = 4, UNSCALED_OFFSET = 0x1000, PLACED = XY_VALUES | ROUND_XY | UNSCALED_OFFSET;
const SAME: Matrix = [1, 0, 0, 1], TURNED: Matrix = [-1, 0, 0, -1], FLIPPED: Matrix = [1, 0, 0, -1], MIRRORED: Matrix = [-1, 0, 0, 1];

type Box = { readonly l: number; readonly b: number; readonly r: number; readonly t: number };
/** A part of a built glyph: a glyph of the font, or one built here. `rides`: it moves with the letter under it across the axes. */
type Piece = { readonly of: number | Built; readonly m: Matrix; readonly dx: number; readonly dy: number; readonly rides?: boolean };
/** A glyph to add. `of`: the letter whose advance and variations it has. */
type Built = { readonly name: string; readonly pieces?: readonly Piece[]; readonly glyph?: Glyph; readonly tuples?: readonly Tuple[]; readonly advance: number; readonly of?: number };

const boxOf = (points: readonly { x: number; y: number }[]): Box => {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { l: Math.min(...xs), b: Math.min(...ys), r: Math.max(...xs), t: Math.max(...ys) };
};

/** What `font` lacks of LETTERS and SIGNS: what can be built from it, and what can't. */
export type Lacks = { readonly letters: readonly string[]; readonly signs: readonly string[]; readonly never: readonly string[] };

function builder(font: Uint8Array) {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), em = view(tables.get("head")!).getUint16(18);
  const gvar = tables.get("gvar"), hhea = tables.get("hhea")!, hmtx = tables.get("hmtx")!, post = tables.get("post");
  const fixed = !!post && view(post).getUint32(12) !== 0, lean = post ? -Math.tan((view(post).getInt32(4) / 65536 / 180) * Math.PI) : 0;
  const u = (n: number) => Math.round((n * em) / 1000);

  const gid = (c: string | number) => map.get(typeof c === "number" ? c : c.codePointAt(0)!);
  const drawn = new Map<number, Glyph | null>();
  const shape = (g: number): Glyph | null => {
    if (!drawn.has(g)) { const o = outline(tables, g); drawn.set(g, o?.points.length ? o : null); }
    return drawn.get(g)!;
  };
  /** The glyph of `c` with its ink; null when the font has none or it is empty. */
  const inked = (c: string | number): { g: number; box: Box; glyph: Glyph } | null => {
    const g = gid(c), glyph = g === undefined ? null : shape(g);
    return glyph ? { g: g!, glyph, box: boxOf(glyph.points) } : null;
  };
  const advanceOf = (g: number) => view(hmtx).getUint16(advanceOffset(hhea, g));

  const xTop = inked("x")?.box.t ?? inked("a")?.box.t ?? em / 2, capTop = inked("H")?.box.t ?? inked("A")?.box.t ?? em * 0.7;
  const stem = (() => { const l = inked("l") ?? inked("I"); return (l && stemAt(l.glyph, xTop / 2)) || em * 0.09; })();
  /** The slider alphabet set to the font's strokes, width and corners, for what no part of the font can make. */
  const kit = ((): Kit => {
    const clamp = (p: KitPart, n: number) => Math.round(Math.min(KIT_RANGE[p].max, Math.max(KIT_RANGE[p].min, n))), of = (n: number) => (n * 1000) / em;
    const hyphen = inked("-"), o = inked("o") ?? inked("O"), zero = inked("0") ?? inked("O");
    const lengths = o ? segments(o.glyph).flat().map((s) => ({ straight: s.cx === null, long: Math.hypot(s.x1 - s.x0, s.y1 - s.y0) })) : [], all = lengths.reduce((a, s) => a + s.long, 0);
    const straight = all ? lengths.reduce((a, s) => a + (s.straight ? s.long : 0), 0) / all : 0;
    const plain: Kit = { ...KIT, stem: clamp("stem", of(stem)), bar: clamp("bar", hyphen ? of(hyphen.box.t - hyphen.box.b) : of(stem) * 0.8), small: clamp("small", of(xTop)), round: clamp("round", (1 - straight) * 115) };
    const drawnZero = readOutline(kitDrawings(plain, {}, "0")["0"]!.d, 1000)!, box = boxOf(drawnZero.points);
    return { ...plain, width: clamp("width", zero ? (100 * of(zero.box.r - zero.box.l) * (700 / of(capTop))) / (box.r - box.l) : 100) };
  })();

  /** Contours of a letter above its body: the dot of i, the accent of é. */
  const topped = (glyph: Glyph, from: number) => rings(glyph).filter((ring) => Math.min(...ring.map((i) => glyph.points[i]!.y)) >= from);
  const only = (glyph: Glyph, keep: readonly (readonly number[])[]): Glyph => {
    const points = keep.flatMap((r) => r.map((i) => glyph.points[i]!)), ends: number[] = [];
    for (const r of keep) ends.push((ends.at(-1) ?? -1) + r.length);
    return { points, ends };
  };
  /** The dot of i: its contour, or null in a font whose i has none apart from it. */
  const dot = (() => { const i = inked("i"); if (!i) return null; const above = topped(i.glyph, xTop * 0.92); return above.length ? only(i.glyph, above) : null; })();

  /** Room between a letter and its accent, measured on the ones the font has. */
  const roomAbove = (pairs: string, over: number) => {
    const rooms = [...pairs].flatMap((c) => {
      const a = accentOf(c), whole = inked(c), base = a && inked(a.base);
      if (!whole || !base) return [];
      const above = topped(whole.glyph, base.box.t - em * 0.01);
      return above.length ? [boxOf(only(whole.glyph, above).points).b - base.box.t] : [];
    }).sort((a, b) => a - b);
    return rooms.length ? rooms[Math.floor((rooms.length - 1) / 2)]! : over;
  };
  const roomSmall = roomAbove("éáóúöüèàòù", dot ? (boxOf(dot.points).b - xTop) * 0.92 : em * 0.12), roomCapital = roomAbove("ÉÁÓÚÖÜÈÀÒÙ", roomSmall * 0.72);

  /** Where the ink of a letter lies near its top or its foot, left to right. */
  const reach = (glyph: Glyph, box: Box, end: "top" | "foot"): [number, number] => {
    const foot = Math.max(box.b, 0), deep = (box.t - foot) * 0.2, xs: number[] = [];
    for (const s of segments(glyph).flat()) for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const [x, y] = s.cx === null ? [s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t] : [(1 - t) ** 2 * s.x0 + 2 * t * (1 - t) * s.cx + t * t * s.x1, (1 - t) ** 2 * s.y0 + 2 * t * (1 - t) * s.cy! + t * t * s.y1];
      if (end === "top" ? y >= box.t - deep : y <= foot + deep && y >= foot - em * 0.03) xs.push(x);
    }
    return xs.length ? [Math.min(...xs), Math.max(...xs)] : [box.l, box.r];
  };

  // Accents: one glyph each, found or made once.
  const marks = new Map<number, { of: number | Built; m: Matrix; box: Box; native: boolean } | null>();
  type Mark = NonNullable<ReturnType<typeof marks.get>>;
  const through = (box: Box, m: Matrix): Box => boxOf([[box.l, box.b], [box.r, box.b], [box.l, box.t], [box.r, box.t]].map(([x, y]) => ({ x: m[0] * x! + m[2] * y!, y: m[1] * x! + m[3] * y! })));
  const markName = (code: number) => `uni${code.toString(16).toUpperCase().padStart(4, "0")}`;
  const built = (code: number, b: Omit<Built, "name" | "advance">, box: Box): Mark => ({ of: { name: markName(code), advance: 0, ...b }, m: SAME, box, native: false });
  const own = (code: number): Mark | null => {
    for (const c of [code, ...(ALONE[code] ?? [])]) {
      const found = inked(c);
      if (found) return { of: found.g, m: SAME, box: found.box, native: true };
    }
    // The accent a letter wears, where the letter is built from the two.
    for (const c of WORN[code]!) {
      const g = gid(c), a = accentOf(c), base = a && gid(a.base), source = g === undefined ? null : readSource(glyphData(tables, g));
      if (source?.kind !== "composite" || base === undefined || base === null) continue;
      const part = source.parts.find((p) => p.gid !== base && p.m.every((n, i) => n === SAME[i]) && shape(p.gid)), under = source.parts.some((p) => p.gid === base);
      if (part && under) return { of: part.gid, m: SAME, box: boxOf(shape(part.gid)!.points), native: true };
    }
    // Or cut off a letter drawn whole.
    if (!BELOW.has(code)) for (const c of WORN[code]!) {
      const whole = inked(c), base = whole && inked(accentOf(c)!.base), above = base ? topped(whole.glyph, base.box.t - em * 0.01) : [];
      if (whole && above.length) { const glyph = only(whole.glyph, above); return built(code, { glyph }, boxOf(glyph.points)); }
    }
    return null;
  };
  const markOf = (code: number): Mark | null => {
    if (!marks.has(code)) marks.set(code, own(code) ?? made(code) ?? drawnMark(code));
    return marks.get(code)!;
  };
  const like = (from: number, m: Matrix): Mark | null => { const o = own(from); return o && { ...o, m, box: through(o.box, m), native: false }; };
  /** Two of `one` side by side, as one accent. */
  const twice = (code: number, one: { of: number | Built; box: Box }, gap: number): Mark => {
    const w = one.box.r - one.box.l, off = Math.round(w + gap);
    return built(code, { pieces: [{ of: one.of, m: SAME, dx: 0, dy: 0 }, { of: one.of, m: SAME, dx: off, dy: 0 }] }, { ...one.box, r: one.box.r + off });
  };
  const oneDot = (): { of: number | Built; box: Box } | null => { const m = markOf(DOT); return m && { of: m.of, box: m.box }; };
  const made = (code: number): Mark | null => {
    if (code === GRAVE) return like(ACUTE, MIRRORED);
    if (code === ACUTE) return like(GRAVE, MIRRORED);
    if (code === CIRCUMFLEX) return like(CARON, FLIPPED);
    if (code === CARON) return like(CIRCUMFLEX, FLIPPED);
    if (code === DOT) {
      if (dot) return built(code, { glyph: dot }, boxOf(dot.points));
      const period = inked(".");
      return period && { of: period.g, m: SAME, box: period.box, native: false };
    }
    if (code === DIAERESIS) { const one = oneDot(); return one && twice(code, one, (one.box.r - one.box.l) * 0.55); }
    if (code === DOUBLE_ACUTE) { const one = markOf(ACUTE); return one && one.m === SAME ? twice(code, one, -(one.box.r - one.box.l) * 0.18) : null; }
    if (code === COMMA) { const c = inked(","), s = 0.86; return c && { of: c.g, m: [s, 0, 0, s], box: through(c.box, [s, 0, 0, s]), native: false }; }
    return null;
  };
  /** An accent the font has nothing for, drawn to its stroke. */
  const drawnMark = (code: number): Mark | null => {
    const o = kitMark(kit, WORN[code]![0]!, ((inked("o")?.box.r ?? em * 0.5) - (inked("o")?.box.l ?? 0)) * (1000 / em)), glyph = o && readOutline(o.d, em);
    if (!glyph) return null;
    const mid = glyph.points.reduce((a, p) => a + p.y, 0) / glyph.points.length, points = glyph.points.map((p) => ({ ...p, x: Math.round(p.x + lean * (p.y - mid)) }));
    return built(code, { glyph: { points, ends: glyph.ends } }, boxOf(points));
  };

  /** i and j without their dot, where the font has no ı and ȷ. */
  const dotless = (c: "i" | "j"): number | Built | null => {
    const there = inked(c === "i" ? "ı" : "ȷ");
    if (there) return there.g;
    const i = inked(c);
    if (!i) return null;
    const source = readSource(glyphData(tables, i.g));
    if (source.kind === "composite") {
      const body = source.parts.filter((p) => { const s = shape(p.gid), y = p.flags & XY_VALUES ? plainOffset(p, p.dx, p.dy)[1] : 0; return s?.points.some((q) => p.m[1] * q.x + p.m[3] * q.y + y < xTop * 0.5); });
      return body.length === 1 && body[0]!.dx === 0 && body[0]!.dy === 0 && body[0]!.m.every((n, k) => n === SAME[k]) ? body[0]!.gid : null;
    }
    const whole = gvar ? flatten(tables, gvar, i.g) : { glyph: i.glyph, tuples: [] };
    if (!whole) return null;
    const above = new Set(topped(whole.glyph, xTop * 0.92).flat()), n = whole.glyph.points.length;
    if (!above.size) return i.g;
    const keep = rings(whole.glyph).filter((r) => !above.has(r[0]!)), at = [...keep.flat(), n, n + 1, n + 2, n + 3];
    return { name: c === "i" ? "dotlessi" : "uni0237", glyph: only(whole.glyph, keep), advance: advanceOf(i.g), tuples: whole.tuples.map((t) => ({ ...t, dx: at.map((k) => t.dx[k]!), dy: at.map((k) => t.dy[k]!) })) };
  };

  const nameOf = (c: string) => markName(c.codePointAt(0)!);
  /** `under` with an accent, as `c`. */
  const withMark = (c: string, base: string, code: number): Built | null => {
    const small = (base === "i" || base === "j") && !BELOW.has(code), body = small ? dotless(base as "i" | "j") : gid(base), mark = markOf(code);
    if (body === null || body === undefined || !mark) return null;
    const glyph = typeof body === "number" ? shape(body) : body.glyph!;
    if (!glyph) return null;
    const box = boxOf(glyph.points), capital = base === base.toUpperCase(), [l, r] = reach(glyph, box, BELOW.has(code) ? "foot" : "top"), w = mark.box.r - mark.box.l;
    let mid = (l + r) / 2, dy = 0;
    if (code === OGONEK) mid = "eE".includes(base) ? l + (r - l) * 0.68 : "iI".includes(base) ? (l + r) / 2 + w * 0.2 : r - w * 0.42;
    else if (code === COMMA) dy = -u(64) - mark.box.t;
    else if (code === CEDILLA) dy = mark.native ? 0 : -mark.box.t + u(12);
    else {
      const flat = Math.abs(box.t - xTop) < em * 0.04;
      dy = mark.native && !capital && flat && mark.box.b > xTop * 0.96 ? 0 : box.t + (capital || !flat ? roomCapital : roomSmall) - mark.box.b;
      // The dot of j stands over its stem, not over the hook.
      if (base === "j") { const j = inked("j"), over = j ? topped(j.glyph, xTop * 0.92) : []; if (over.length) { const b = boxOf(only(j!.glyph, over).points); mid = (b.l + b.r) / 2; } }
      else mid += lean * ((mark.box.b + mark.box.t) / 2 + dy - box.t * 0.9);
    }
    if (code === OGONEK && !mark.native) dy = -mark.box.t + u(10);
    const of = typeof body === "number" ? body : undefined;
    return { name: nameOf(c), advance: typeof body === "number" ? advanceOf(body) : body.advance, ...(of !== undefined && { of }),
      pieces: [{ of: body, m: SAME, dx: 0, dy: 0 }, { of: mark.of, m: mark.m, dx: Math.round(mid - (mark.box.l + mark.box.r) / 2), dy: Math.round(dy), rides: true }] };
  };

  /** Pieces of one glyph moved, side by side, as a sign. */
  const sign = (c: string, pieces: readonly Piece[], advance: number): Built => ({ name: nameOf(c), pieces, advance: Math.round(advance) });
  const piece = (of: number | Built, m: Matrix, box: Box, l: number, b: number): Piece => {
    const s = through(box, m), dx = Math.round(l - s.l), dy = Math.round(b - s.b);
    if (m.every((n) => Math.abs(n) < 1.99)) return { of, m, dx, dy };
    // A composite can't hold a part more than twice as large, so it is drawn out.
    const { points, ends } = typeof of === "number" ? shape(of)! : of.glyph!;
    return { of: { name: `part${++parts}`, advance: 0, glyph: { points: points.map((p) => ({ x: Math.round(m[0] * p.x + m[2] * p.y), y: Math.round(m[1] * p.x + m[3] * p.y), on: p.on })), ends } }, m: SAME, dx, dy };
  };
  let parts = 0;
  /** The hyphen as a line from `l` to `r` standing on `b`. A level one is laid end over end, so its ends keep their shape; any other is stretched. */
  const line = (l: number, r: number, b: number, thin = 1): Piece[] => {
    const { g, box, glyph } = inked("-")!, long = box.r - box.l, want = r - l, middle = (side: 1 | -1) => { const ys = glyph.points.filter((p) => side * (p.x - (box.l + box.r) / 2) > long * 0.3).map((p) => p.y); return (Math.min(...ys) + Math.max(...ys)) / 2; };
    if (want <= long || Math.abs(middle(1) - middle(-1)) > em * 0.008) return [piece(g, [want / long, 0, 0, thin], box, l, b)];
    const n = Math.ceil((want - long) / (long * 0.6));
    return Array.from({ length: n + 1 }, (_, k) => piece(g, [1, 0, 0, thin], box, l + ((want - long) * k) / n, b));
  };

  /** A letter with a stroke through it, the stroke the font's hyphen. */
  const crossed = (c: string): Built | null => {
    const base = ({ đ: "d", Đ: "D", Ð: "D", ł: "l", Ł: "L", ø: "o", Ø: "O", ħ: "h", Ħ: "H", ŧ: "t", Ŧ: "T" } as Record<string, string>)[c]!;
    const letter = inked(base), bar = inked("-");
    if (!letter || !bar) return null;
    const { box, glyph } = letter, thick = bar.box.t - bar.box.b, tall = Math.max(box.t, xTop);
    /** The ink a level line at `y` meets: its first and last stroke. */
    const at = (y: number, side: "first" | "last"): [number, number] => {
      const xs = crossings(glyph, y);
      return xs.length < 2 ? [box.l, box.r] : side === "first" ? [xs[0]!, xs[1]!] : [xs.at(-2)!, xs.at(-1)!];
    };
    const level = (l: number, r: number, y: number, thin = 1) => line(l, r, y - (thick * thin) / 2, thin);
    const across = (l: number, b: number, r: number, t: number, thin: number): Piece[] => {
      const a = Math.atan2(t - b, r - l), k = Math.hypot(r - l, t - b) / (bar.box.r - bar.box.l), m: Matrix = [k * Math.cos(a), k * Math.sin(a), -Math.sin(a) * thin, Math.cos(a) * thin], s = through(bar.box, m);
      return [piece(bar.g, m, bar.box, (l + r - s.r + s.l) / 2, (b + t - s.t + s.b) / 2)];
    };
    const out = Math.min(u(92), Math.max(box.l, 0) * 0.9 + u(26));
    const extra = ((): Piece[] => {
      if (c === "đ") { const y = xTop + (tall - xTop) * 0.56, [l, r] = at(y, "last"); return level(l - u(150), r + u(56), y, 0.86); }
      if (c === "ħ") { const y = xTop + (tall - xTop) * 0.56, [l, r] = at(y, "first"); return level(l - u(56), r + u(170), y, 0.86); }
      if (c === "Đ" || c === "Ð") { const y = capTop * 0.51, [l, r] = at(y, "first"); return level(l - u(64), r + u(150), y); }
      if (c === "Ħ") { const y = capTop * 0.76; return level(box.l - u(48), box.r + u(48), y, 0.86); }
      if (c === "ŧ" || c === "Ŧ") { const y = (c === "ŧ" ? xTop : capTop) * 0.45, [l, r] = at(y, "first"); return level(l - u(90), r + u(90), y, 0.86); }
      if (c === "ł" || c === "Ł") { const y = c === "ł" ? tall * 0.5 : capTop * 0.44, [l, r] = at(y, "first"), rise = out * 0.72; return across(l - out, y - rise, r + out, y + rise, 0.9); }
      const w = box.r - box.l, h = box.t - box.b;
      return across(box.l + w * 0.13, box.b - h * 0.055, box.r - w * 0.13, box.t + h * 0.055, 0.72);
    })();
    return { name: nameOf(c), advance: advanceOf(letter.g), of: letter.g, pieces: [{ of: letter.g, m: SAME, dx: 0, dy: 0 }, ...extra.map((p) => ({ ...p, rides: true }))] };
  };

  /** ď, ľ, Ľ and ť: the letter with a small comma up beside it. */
  const ticked = (c: string): Built | null => {
    const base = c.normalize("NFD")[0]!, letter = inked(base), comma = inked(",");
    if (!letter || !comma) return null;
    const { box, glyph } = letter, top = Math.max(box.t, c === "ť" ? inked("l")?.box.t ?? box.t : box.t), tall = comma.box.t - comma.box.b;
    // The tick of a t stands clear of its bar.
    const k = c === "ť" ? Math.min(0.9, Math.max(0.55, (top - xTop - u(26)) / tall)) : 0.9, m: Matrix = [Math.max(0.7, k * 0.95), 0, 0, k], s = through(comma.box, m);
    const xs = crossings(glyph, top - (s.t - s.b) / 2), edge = c === "ť" ? crossings(glyph, Math.min(box.t - em * 0.01, xTop * 1.12)).at(-1) ?? box.r : xs.at(-1) ?? box.r;
    const l = edge + u(c === "Ľ" ? 90 : 42), over = c === "Ľ" ? 0 : Math.max(0, l + (s.r - s.l) + u(20) - advanceOf(letter.g));
    return { name: nameOf(c), advance: fixed ? advanceOf(letter.g) : Math.round(advanceOf(letter.g) + over), of: letter.g, pieces: [{ of: letter.g, m: SAME, dx: 0, dy: 0 }, { ...piece(comma.g, m, comma.box, l, top - (s.t - s.b)), rides: true }] };
  };

  /** A letter of LETTERS from the font's parts; null when it can't be built. */
  const letter = (c: string): Built | number | null => {
    if (c === "ı" || c === "ȷ") return dotless(c === "ı" ? "i" : "j");
    if ("đĐÐłŁøØħĦŧŦ".includes(c)) return crossed(c);
    if (TICKED.includes(c)) return ticked(c);
    const parts = [...c.normalize("NFD")];
    if (parts.length !== 2) return null;
    const base = parts[0]!, code = parts[1]!.codePointAt(0)!;
    if (c === "ģ") {
      const mark = markOf(COMMA), g = inked("g");
      if (!mark || !g) return null;
      const m: Matrix = [-mark.m[0], 0, 0, -mark.m[3]], s = through(mark.box, [-1, 0, 0, -1]), [l, r] = reach(g.glyph, g.box, "top");
      return { name: nameOf(c), advance: advanceOf(g.g), of: g.g, pieces: [{ of: g.g, m: SAME, dx: 0, dy: 0 }, { of: mark.of, m, dx: Math.round((l + r) / 2 - (s.l + s.r) / 2), dy: Math.round(g.box.t + roomSmall * 0.7 - s.b), rides: true }] };
    }
    return withMark(c, base, code === CEDILLA && WITH_COMMA.includes(c) ? COMMA : code);
  };

  /** A sign of SIGNS from the font's parts, or drawn to its stroke; null when it can't be built. */
  const signOf = (c: string): Built | number | null => {
    const comma = inked(","), hyphen = inked("-"), period = inked(".");
    const same = (of: string) => gid(of) ?? null;
    if (c === "\u00a0") return same(" ");
    if (c === "\u00ad" || c === "\u2010" || c === "\u2011") return same("-");
    if (c === "\u201a") return same(",");
    if ("\u2019\u2018\u201c\u201d\u201e".includes(c)) {
      if (!comma) return null;
      const m = c === "\u2018" || c === "\u201c" ? TURNED : SAME, two = c >= "\u201c", w = comma.box.r - comma.box.l, h = comma.box.t - comma.box.b, a = advanceOf(comma.g);
      const b = c === "\u201e" ? comma.box.b : Math.max(capTop, inked("'")?.box.t ?? 0) - h, off = Math.round(w + Math.max(u(28), w * 0.36));
      const l = fixed && two ? (a - off - w) / 2 : comma.box.l;
      return sign(c, [piece(comma.g, m, comma.box, l, b), ...(two ? [piece(comma.g, m, comma.box, l + off, b)] : [])], fixed || !two ? a : a + off);
    }
    if (c === "\u2026") {
      if (!period) return null;
      const a = advanceOf(period.g), w = period.box.r - period.box.l, step = fixed ? Math.max(w * 1.1, a * 0.34) : a;
      return sign(c, [0, 1, 2].map((k) => piece(period.g, SAME, period.box, fixed ? (a - w) / 2 + (k - 1) * step : period.box.l + k * step, period.box.b)), fixed ? a : a * 3);
    }
    if (c === "\u2013" || c === "\u2014") {
      if (!hyphen) return null;
      const a = advanceOf(hyphen.g), full = c === "\u2014", want = Math.max(hyphen.box.r - hyphen.box.l, fixed ? a * (full ? 1 : 0.86) : u(full ? 880 : 440)), side = fixed ? (a - want) / 2 : u(full ? 60 : 40);
      return sign(c, line(side, side + want, hyphen.box.b), fixed ? a : want + side * 2);
    }
    if (c === "\u00b7" || c === "\u2022") {
      if (!period) return null;
      const w = period.box.r - period.box.l, h = period.box.t - period.box.b, k = c === "\u2022" ? Math.max(1, u(270) / w) : 1, a = advanceOf(period.g), y = (c === "\u2022" ? capTop : xTop) / 2, side = c === "\u2022" && !fixed ? u(70) : (a - w * k) / 2;
      return sign(c, [piece(period.g, [k, 0, 0, k], period.box, side, y - (h * k) / 2)], fixed || k === 1 ? a : w * k + side * 2);
    }
    if (c === "¡" || c === "¿") {
      const up = inked(c === "¡" ? "!" : "?");
      if (!up) return null;
      const a = advanceOf(up.g), h = up.box.t - up.box.b;
      return sign(c, [piece(up.g, TURNED, up.box, a - up.box.r, xTop - h)], a);
    }
    // The rest has no part to come from.
    if (!inked("o") && !inked("O")) return null;
    const o = kitDrawings(kit, {}, c)[c], glyph = o && readOutline(o.d, em), scale = capTop / u(700);
    if (!o || !glyph) return null;
    const points = glyph.points.map((p) => ({ x: Math.round(p.x * scale + lean * (p.y * scale - capTop / 2)), y: Math.round(p.y * scale), on: p.on })), wide = u(o.advance) * scale, zero = gid("0"), advance = fixed && zero !== undefined ? advanceOf(zero) : wide;
    const box = boxOf(points), k = fixed ? Math.min(1, (advance * 0.92) / (box.r - box.l)) : 1, dx = fixed ? (advance - (box.r - box.l) * k) / 2 - box.l * k : 0;
    return { name: nameOf(c), glyph: { points: points.map((p) => ({ ...p, x: Math.round(p.x * k + dx) })), ends: glyph.ends }, advance: Math.round(advance) };
  };

  const lacking = (list: readonly string[]) => list.filter((c) => !map.has(c.codePointAt(0)!));
  return { tables, map, em, gvar, letter, signOf, lacking, advanceOf };
}

/** Where a level line at `y` crosses the outline, left to right. */
function crossings(glyph: Glyph, y: number): number[] {
  const xs: number[] = [];
  for (const s of segments(glyph).flat()) {
    const steps = s.cx === null ? 1 : 8, at = (k: number): [number, number] => {
      const t = k / steps, a = (1 - t) ** 2, b = 2 * t * (1 - t), c = t * t;
      return s.cx === null ? (k ? [s.x1, s.y1] : [s.x0, s.y0]) : [a * s.x0 + b * s.cx + c * s.x1, a * s.y0 + b * s.cy! + c * s.y1];
    };
    for (let k = 1; k <= steps; k++) {
      const [px, py] = at(k - 1), [x, z] = at(k);
      if (py <= y !== z <= y) xs.push(px + ((y - py) / (z - py)) * (x - px));
    }
  }
  return xs.sort((a, b) => a - b);
}

/** A letter counts as wanted only in a font that has its plain form, so a font of capitals or symbols isn't said to lack ğ. */
const wanted = (map: ReadonlyMap<number, number>, c: string): boolean => {
  const plain = ({ ı: "i", đ: "d", Đ: "D", Ð: "D", ł: "l", Ł: "L", ø: "o", Ø: "O", ħ: "h", Ħ: "H", ŧ: "t", Ŧ: "T", æ: "a", Æ: "A", œ: "o", Œ: "O", ß: "s", ẞ: "S", ð: "d", þ: "p", Þ: "P" } as Record<string, string>)[c] ?? c.normalize("NFD")[0]!;
  return map.has(plain.codePointAt(0)!);
};

export function lacks(font: Uint8Array): Lacks {
  const b = builder(font), missing = b.lacking(LETTERS).filter((c) => wanted(b.map, c)), signs = b.lacking(SIGNS);
  const can = new Set([...missing.filter((c) => b.letter(c) !== null), ...signs.filter((c) => b.signOf(c) !== null)]);
  return { letters: missing.filter((c) => can.has(c)), signs: signs.filter((c) => can.has(c)), never: [...missing, ...signs].filter((c) => !can.has(c)) };
}

/** `font` with every letter and sign `lacks` can build; the same bytes when it lacks none. */
export function fillFont(font: Uint8Array): Uint8Array {
  const b = builder(font), { tables, map, gvar } = b, count = view(tables.get("maxp")!).getUint16(4);
  const made = new Map<string, Built | number>();
  for (const c of b.lacking(LETTERS)) { const g = wanted(map, c) ? b.letter(c) : null; if (g !== null) made.set(c, g); }
  for (const c of b.lacking(SIGNS)) { const g = b.signOf(c); if (g !== null) made.set(c, g); }
  if (!made.size) return font;

  // Every glyph to add, the parts they are built from first.
  const list: Built[] = [], place = new Map<Built, number>();
  const add = (g: Built): number => {
    for (const p of g.pieces ?? []) if (typeof p.of !== "number") add(p.of);
    if (!place.has(g)) { place.set(g, count + list.length); list.push(g); }
    return place.get(g)!;
  };
  const cmap = new Map(map);
  for (const [c, g] of made) cmap.set(c.codePointAt(0)!, typeof g === "number" ? g : add(g));

  const { grown, out } = moreGlyphs(tables, list.map((g) => g.name)), replaced = new Map<number, { data: Uint8Array; lsb: number }>(), varied = new Map<number, readonly Written[]>();
  for (const g of list) {
    const at = place.get(g)!, data = g.glyph ? encodeSimple(g.glyph, false)
      : encodeComposite(g.pieces!.map((p): Part => ({ flags: PLACED, gid: typeof p.of === "number" ? p.of : place.get(p.of)!, dx: p.dx, dy: p.dy, m: p.m })));
    replaced.set(at, { data, lsb: 0 });
    varied.set(at, g.tuples?.map((t) => ({ peak: t.peak, start: t.start, end: t.end, points: null, dx: t.dx, dy: t.dy })) ?? riding(g, tables, gvar));
  }
  writeGlyphs(grown, out, replaced);
  // A composite's own box, which readers take the left side from.
  const glyf = new Map(out);
  glyf.set("maxp", out.get("maxp") ?? grown.get("maxp")!).set("head", out.get("head") ?? tables.get("head")!);
  for (const [g, r] of replaced) {
    const points = outline(glyf, g)?.points ?? [], box = points.length ? boxOf(points) : { l: 0, b: 0, r: 0, t: 0 };
    [box.l, box.b, box.r, box.t].forEach((n, i) => view(r.data).setInt16(2 + i * 2, Math.round(n)));
    r.lsb = Math.round(box.l);
  }
  writeGlyphs(grown, out, replaced);
  const wide = view(out.get("hmtx")!), top = view(out.get("hhea")!);
  for (const g of list) { wide.setUint16(advanceOffset(out.get("hhea")!, place.get(g)!), g.advance); top.setUint16(10, Math.max(top.getUint16(10), g.advance)); }
  if (gvar) out.set("gvar", widenGvar(gvar, 0, new Map(), varied, count + list.length));
  out.delete("HVAR");
  out.set("cmap", writeCmap(tables.get("cmap")!, cmap));
  // A built letter sits in a line as its letter does.
  const alike = new Map<number, number[]>(), gpos = tables.get("GPOS");
  for (const g of list) if (g.of !== undefined) alike.set(g.of, [...(alike.get(g.of) ?? []), place.get(g)!]);
  if (gpos && alike.size) out.set("GPOS", withAlike(gpos, alike));
  deeper(out, Math.max(...list.map((g) => g.pieces?.length ?? 0)));
  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 78) out.set("OS/2", covering(os2, cmap, [...replaced.values()].map((r) => ({ foot: view(r.data).getInt16(4), top: view(r.data).getInt16(8) }))));
  return writeFont(font, out);
}

/** A composite's variations: the letter's advance, and its accent carried along with the letter's middle and top. */
function riding(g: Built, tables: Map<string, Uint8Array>, gvar: Uint8Array | undefined): Written[] {
  const base = g.of === undefined || !gvar ? null : flatten(tables, gvar, g.of);
  if (!base) return [];
  const points = base.glyph.points, n = points.length, by = (better: (a: number, b: number) => boolean, of: (i: number) => number) => points.reduce((k, _, i) => (better(of(i), of(k)) ? i : k), 0);
  const left = by((a, b) => a < b, (i) => points[i]!.x), right = by((a, b) => a > b, (i) => points[i]!.x), top = by((a, b) => a > b, (i) => points[i]!.y);
  const above = g.pieces!.map((p) => !!p.rides && p.dy >= 0);
  return base.tuples.map((t) => {
    const mid = Math.round((t.dx[left]! + t.dx[right]!) / 2);
    return { peak: t.peak, start: t.start, end: t.end, points: null, dx: [...g.pieces!.map((p) => (p.rides ? mid : 0)), t.dx[n]!, t.dx[n + 1]!, 0, 0], dy: [...above.map((a) => (a ? t.dy[top]! : 0)), 0, 0, 0, 0] };
  });
}

/** maxp for composites of up to `parts` glyphs that may be composites themselves. */
function deeper(tables: Map<string, Uint8Array>, parts: number): void {
  const maxp = tables.get("maxp")!;
  if (maxp.length < 32) return;
  const o = maxp.slice(), v = view(o);
  v.setUint16(28, Math.max(parts, v.getUint16(28)));
  v.setUint16(30, Math.max(1, v.getUint16(30)) + 2);
  tables.set("maxp", o);
}

/** Code pages Windows programs look at before they offer a font for a language: Central European, Turkish and Baltic, by their bit. */
const PAGES: readonly (readonly [bit: number, letters: string])[] = [[1, "ĄąĆćČčĎďĐđĘęĚěŁłŃńŇňŐőŘřŚśŞşŠšŢţŤťŮůŰűŹźŻżŽž"], [4, "ĞğİıŞş"], [7, "ĀāĄąČčĒēĖėĘęĢģĪīĮįĶķĻļŁłŅņŌōŖŗŠšŪūŲųŽž"]];

/** OS/2 for the characters the font now has: its first and last, the code pages it covers, and room above and below, past which Windows cuts off ink. */
function covering(os2: Uint8Array, cmap: ReadonlyMap<number, number>, inks: readonly { foot: number; top: number }[]): Uint8Array {
  const o = os2.slice(), v = view(o), codes = [...cmap.keys()].filter((c) => c <= 0xffff);
  v.setUint16(64, codes.reduce((a, b) => Math.min(a, b))); v.setUint16(66, codes.reduce((a, b) => Math.max(a, b)));
  v.setUint16(74, Math.max(v.getUint16(74), ...inks.map((i) => i.top)));
  v.setUint16(76, Math.max(v.getUint16(76), ...inks.map((i) => -i.foot)));
  // Latin Extended-A, the block most of the added letters are in.
  v.setUint32(42, v.getUint32(42) | 4);
  if (v.getUint16(0) >= 1 && o.length >= 86) for (const [bit, letters] of PAGES) if ([...letters].every((c) => cmap.has(c.codePointAt(0)!))) v.setUint32(78, (v.getUint32(78) | (1 << bit)) >>> 0);
  return o;
}
