/**
 * Draws an alphabet a font lacks (core/scripts) from the letters of a donor font, fitted at every master of this one:
 * scaled to its x-height or capitals, at the weight, width and lean its own letters measure there, with as much room at
 * their sides. So an added letter follows every slider, also one the donor does not have.
 */
import { glyphMap } from "./cmap";
import { writeCmap } from "./draw";
import { accentKin, evenPairs } from "./evenPairs";
import { masters, type Dot, type Own, type V } from "./everywhere";
import { flatten } from "./flatten";
import { outline, type Glyph } from "./glyf";
import { readGsub, writeGsub } from "./gsub";
import { widenGvar, type Written } from "./gvar";
import { kernLetters, type Kerns } from "./kern";
import { lettersOf } from "./letters";
import { moreGlyphs } from "./moreGlyphs";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { charsOf, codeOf, SCRIPTS, type Script, type ScriptInfo } from "./scripts";
import { readTables, view, writeFont } from "./sfnt";
import { outlineOf } from "./shapes";
import { inkAt } from "./stem";
import { reweighed } from "./thicken";
import { encodeSimple } from "./transform";
import { axisRanges, deltasFor, normalizer, scalar, userValues } from "./variation";

const GPOS_EXTENSION = 9;
/** Marks next to a letter, whose room beside an added one is evened too. */
const BESIDE = [...".,:;!?-»«\"'()"];

export type Letter = { readonly xs: number[]; readonly ys: number[]; readonly on: readonly boolean[]; readonly ends: readonly number[]; readonly advance: number };
export type Look = (c: string) => Letter | null;
/** What letters of one size are like: how tall, how wide and how far apart they are, how thick a stem is, how thin a level stroke beside it, and how it leans. */
export type Measure = { readonly tall: number; readonly wide: number; readonly room: number; readonly stem: number; readonly level: number; readonly lean: number };

export const glyphOf = (l: Letter): Glyph => ({ points: l.xs.map((x, i) => ({ x, y: l.ys[i]!, on: l.on[i]! })), ends: [...l.ends] });
const mean = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;

/** The small letters of a font, or its capitals, at one place on its sliders; null where it lacks those looked at. */
export function measure(look: Look, small: boolean): Measure | null {
  const flat = look(small ? "x" : "H"), stem = look(small ? "l" : "H"), letters = [...(small ? "nou" : "HOE")].flatMap((c) => look(c) ?? []);
  if (!flat || !stem || !letters.length) return null;
  // The l is looked at where it is a stem in any design: over a tail at its foot, under a flag at its top. An H, beside its bar.
  const tall = Math.max(...flat.ys), glyph = glyphOf(stem), [from, to] = small ? [0.5, 0.95] : [0.2, 0.8], low = inkAt(glyph, tall * from)[0], high = inkAt(glyph, tall * to)[0], ink = letters.map((l) => Math.max(...l.xs) - Math.min(...l.xs));
  if (tall <= 0 || !low || !high) return null;
  const upright = Math.min(low[1] - low[0], high[1] - high[0]);
  // Down the middle of a round letter its strokes are level: read on its side, as the ink across a column.
  const levels = letters.flatMap((l) => inkAt(glyphOf({ ...l, xs: l.ys, ys: l.xs }), (Math.min(...l.xs) + Math.max(...l.xs)) / 2).map(([a, b]) => b - a));
  return { tall, wide: mean(ink), room: mean(letters.map((l, i) => l.advance - ink[i]!)), stem: upright, level: levels.length ? Math.min(1, Math.min(...levels) / upright) : 1, lean: (high[0] + high[1] - low[0] - low[1]) / 2 / (tall * (to - from)) };
}

/** A font's letters at any place on its own sliders. */
export function donorLetters(font: Uint8Array) {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), gvar = tables.get("gvar"), hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), kept = new Map<string, ReturnType<typeof taken>>();
  const taken = (c: string) => {
    const gid = map.get(codeOf(c)), plain = gid === undefined || gvar ? null : outline(tables, gid), f = gid === undefined ? null : gvar ? flatten(tables, gvar, gid) : plain && { glyph: plain, tuples: [] };
    if (!f?.glyph.points.length) return null;
    return { ...f, deltas: f.tuples.map((t) => deltasFor(t, f.glyph)), wide: hmtx.getUint16(advanceOffset(hhea, gid!)), on: f.glyph.points.map((p) => p.on) };
  };
  const at = (coords: readonly number[]): Look => (c) => {
    if (!kept.has(c)) kept.set(c, taken(c));
    const l = kept.get(c);
    if (!l) return null;
    const n = l.on.length, xs = l.glyph.points.map((p) => p.x), ys = l.glyph.points.map((p) => p.y);
    let left = 0, right = l.wide;
    l.tuples.forEach((t, k) => {
      const s = scalar(t, coords);
      if (!s) return;
      const [dx, dy] = l.deltas[k]!;
      for (let i = 0; i < n; i++) { xs[i]! += s * dx[i]!; ys[i]! += s * dy[i]!; }
      left += s * (t.dx[n] ?? 0); right += s * (t.dx[n + 1] ?? 0);
    });
    return { xs: xs.map((x) => x - left), ys, on: l.on, ends: l.glyph.ends, advance: right - left };
  };
  return { map, axes: axisRanges(tables), place: tables.has("fvar") ? normalizer(tables) : () => [], at };
}

/**
 * How a donor's letters are drawn at one place on this font's sliders: from where on the donor's, scaled, leaned, with
 * `room` more beside them. `by`: how far their edges move to a weight the donor does not reach.
 */
type Fit = { readonly look: Look; readonly sx: number; readonly sy: number; readonly shear: number; readonly room: number; readonly mid: number; readonly by: number; readonly made: Parameters<typeof reweighed>[1] };

/** The place between `lo` and `hi` where `at` gives `goal`, for a growing function; the nearer end where it gives none. */
function meets(at: (v: number) => number | null, lo: number, hi: number, goal: number): number | null {
  const low = at(lo), high = at(hi);
  if (low === null || high === null || high <= low) return null;
  if (goal <= low) return lo;
  if (goal >= high) return hi;
  for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2, v = at(mid); if (v === null) return null; if (v < goal) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** How far a donor's letters are stretched or squeezed at most once its own Width has done what it can. */
const STRETCH = { min: 0.72, max: 1.35 };

function fitted(goal: Measure, other: Measure | null, donor: ReturnType<typeof donorLetters>, values: Readonly<Record<string, number>>, small: boolean): Fit | null {
  const own: Record<string, number> = Object.fromEntries(donor.axes.map((a) => [a.tag, Math.min(a.max, Math.max(a.min, values[a.tag] ?? a.def))]));
  const seen = (more: Readonly<Record<string, number>> = {}) => measure(donor.at(donor.place({ ...own, ...more })), small), axis = (tag: string) => donor.axes.find((a) => a.tag === tag);
  let sx = 1, m = seen();
  if (!m) return null;
  // Weight and width change each other's measure, so each is set again after the other.
  for (let turn = 0; turn < 3; turn++) {
    const wdth = axis("wdth"), wght = axis("wght");
    if (wdth) own.wdth = meets((v) => { const s = seen({ wdth: v }); return s && (s.wide * goal.tall) / s.tall; }, wdth.min, wdth.max, goal.wide) ?? own.wdth!;
    m = seen()!;
    sx = Math.min(STRETCH.max, Math.max(STRETCH.min, (goal.wide * m.tall) / (m.wide * goal.tall)));
    if (wght) own.wght = meets((v) => { const s = seen({ wght: v }); return s && (s.stem * sx * goal.tall) / s.tall; }, wght.min, wght.max, goal.stem) ?? own.wght!;
    m = seen()!;
  }
  const sy = goal.tall / m.tall, lean = goal.lean - m.lean * sx, short = goal.stem - m.stem * sx * sy, heights = [goal.tall, other?.tall ?? goal.tall];
  return { look: donor.at(donor.place(own)), sx: sx * sy, sy, shear: Math.abs(lean) < 0.012 ? 0 : lean, room: goal.room - m.room * sx * sy, mid: goal.tall / 2,
    by: Math.abs(short) < goal.stem * OFF ? 0 : short / 2, made: { xHeight: Math.min(...heights), capital: Math.max(...heights), stem: goal.stem, level: m.level, fixed: false, lean: goal.lean } };
}

/** How far off a stem may be, of its thickness, before the letters' edges are moved. */
const OFF = 0.03;
/** The most of a cell a letter's ink takes in a font of one width. */
const CELL = 0.94;

/** A letter as `fit` draws it, `cell` wide where the font's letters all are. */
function placed(letter: Letter, { sx, sy, shear, room, mid, by, made }: Fit, cell: number | null): Letter {
  let ys = letter.ys.map((y) => y * sy);
  let xs = letter.xs.map((x, i) => x * sx + (ys[i]! - mid) * shear + room / 2), advance = letter.advance * sx + room;
  const moves = by ? reweighed(glyphOf({ ...letter, xs, ys }), made, by, { left: 0, right: advance }) : null;
  if (moves) { xs = xs.map((x, i) => x + moves.dx[i]!); ys = ys.map((y, i) => y + moves.dy[i]!); advance += moves.width; }
  if (cell !== null) {
    const l = Math.min(...xs), r = Math.max(...xs), squeeze = Math.min(1, (cell * CELL) / (r - l));
    xs = xs.map((x) => (x - (l + r) / 2) * squeeze + cell / 2);
    advance = cell;
  }
  return { ...letter, xs, ys, advance };
}

/**
 * The letters a font lacks of `script`: those it draws itself with a Latin one, and those to take from another font. A
 * few it has as signs, such as π and Σ for sums, are taken with the rest.
 */
function lacking(map: ReadonlyMap<number, number>, script: Script) {
  const { signs, latin } = SCRIPTS[script] as ScriptInfo, wanted = charsOf(script);
  const own = new Map(wanted.flatMap((c) => { if (map.has(c)) return []; const l = latin[String.fromCodePoint(c)], gid = l === undefined ? undefined : map.get(codeOf(l)); return gid === undefined ? [] : [[c, gid] as const]; }));
  return { own, taken: wanted.filter((c) => !own.has(c) && !(map.has(c) && (latin[String.fromCodePoint(c)] !== undefined || signs.includes(String.fromCodePoint(c))))) };
}

/** `font` with `script` added, its letters without a Latin twin fitted from `donor`. */
export function addScript(font: Uint8Array, script: Script, donor: Uint8Array): Uint8Array {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), { own, taken } = lacking(map, script), theirs = donorLetters(donor);
  const codes = taken.filter((c) => theirs.map.has(c));
  const gid = (c: string) => map.get(codeOf(c)), looked = [..."xliInouHOE"].flatMap((c) => gid(c) ?? []);
  const { read, written, places } = masters(tables, looked), known = new Map<string, Own | null>();
  const mine = (i: number): Look => (c) => {
    if (!known.has(c)) known.set(c, gid(c) === undefined ? null : read(gid(c)!));
    const l = known.get(c);
    if (!l?.drawn.length) return null;
    const dots = l.drawn.flat();
    let last = -1;
    return { xs: dots.map((p) => p.x[i]!), ys: dots.map((p) => p.y[i]!), on: dots.map((p) => p.on), ends: l.drawn.map((o) => (last += o.length)), advance: l.advance[i]! };
  };
  const values = userValues(tables), fits = places.map((place, i) => {
    const look = mine(i), at = values(place), small = measure(look, true), big = measure(look, false), wides = [..."inoHO"].flatMap((c) => look(c)?.advance ?? []);
    return { small: small && fitted(small, big, theirs, at, true), big: big && fitted(big, small, theirs, at, false), cell: wides.length > 3 && Math.max(...wides) - Math.min(...wides) < 1 ? wides[0]! : null };
  });

  const list: { readonly code: number; readonly own: Own }[] = [];
  for (const code of codes) {
    const c = String.fromCodePoint(code), small = c.toLowerCase() === c && c.toUpperCase() !== c;
    const everywhere = fits.map(({ small: s, big, cell }) => { const fit = (small ? s : big) ?? s ?? big, letter = fit?.look(c); return fit && letter ? placed(letter, fit, cell) : null; });
    if (everywhere.some((l) => !l)) continue;
    const drawn = everywhere as Letter[], v = (of: (l: Letter) => number): V => drawn.map(of), dots = drawn[0]!.on.map((on, i): Dot => ({ on, x: v((l) => l.xs[i]!), y: v((l) => l.ys[i]!) }));
    let first = 0;
    list.push({ code, own: { drawn: drawn[0]!.ends.map((last) => { const o = dots.slice(first, last + 1); first = last + 1; return o; }), advance: v((l) => l.advance) } });
  }
  if (!list.length && !own.size) return font;

  const count = view(tables.get("maxp")!).getUint16(4), gvar = tables.get("gvar"), { grown, out } = moreGlyphs(tables, list.map(({ code }) => `uni${code.toString(16).toUpperCase().padStart(4, "0")}`));
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), varied = new Map<number, readonly Written[]>(), wides = new Map<number, number>(), cmap = new Map([...map, ...own]);
  list.forEach(({ code, own: { drawn, advance } }, i) => {
    const w = written(drawn, advance);
    replaced.set(count + i, { data: encodeSimple(w.glyph, true), lsb: Math.min(...w.glyph.points.map((p) => p.x)) });
    varied.set(count + i, w.tuples); wides.set(count + i, w.advance); cmap.set(code, count + i);
  });
  writeGlyphs(grown, out, replaced);
  const hmtx = view(out.get("hmtx")!), hhea = view(out.get("hhea")!);
  for (const [g, wide] of wides) { hmtx.setUint16(advanceOffset(out.get("hhea")!, g), wide); hhea.setUint16(10, Math.max(hhea.getUint16(10), wide)); }
  if (gvar) out.set("gvar", widenGvar(gvar, 0, new Map(), varied, count + list.length));
  out.delete("HVAR");
  out.set("cmap", writeCmap(tables.get("cmap")!, cmap));
  const os2 = tables.get("OS/2")?.slice();
  if (os2) {
    const v = view(os2), { block, page } = SCRIPTS[script];
    v.setUint32(42, (v.getUint32(42) | (1 << block)) >>> 0);
    if (os2.length >= 86 && v.getUint16(0) >= 1) v.setUint32(78, (v.getUint32(78) | (1 << page)) >>> 0);
    v.setUint16(66, Math.max(v.getUint16(66), ...[...cmap.keys()].filter((c) => c <= 0xffff)));
    out.set("OS/2", os2);
  }
  for (const [tag, extension] of [["GSUB", undefined], ["GPOS", GPOS_EXTENSION]] as const) {
    const table = tables.get(tag);
    if (table) out.set(tag, listing(table, SCRIPTS[script].tag, extension));
  }
  const made = writeFont(font, out);
  return fits[0]!.cell !== null ? made : kernLetters(made, roomBeside(made, new Set(list.map((l) => String.fromCodePoint(l.code))), [...own.keys()].map((c) => String.fromCodePoint(c))));
}

/** A layout table that lists the script `tag` too, with what it does for Latin, unless it says what holds for any script. */
function listing(table: Uint8Array, tag: string, extension?: number): Uint8Array {
  const g = readGsub(table, extension), latin = g.scripts.find((s) => s.tag === "latn");
  if (!latin?.base || g.scripts.some((s) => s.tag === tag || s.tag === "DFLT")) return table;
  return writeGsub({ ...g, scripts: [...g.scripts, { tag, base: latin.base, langs: [] }].sort((a, b) => (a.tag < b.tag ? -1 : 1)) }, extension);
}

/** The room between each added letter and the letters and marks beside it, evened out from their shapes; the font's own pairs stay as they are. */
function roomBeside(font: Uint8Array, added: ReadonlySet<string>, twins: readonly string[]): Kerns {
  const look = lettersOf(font, false), chars = [...added, ...twins, ...BESIDE].filter((c) => /[\p{L}\p{P}]/u.test(c));
  const letters = Object.fromEntries(chars.flatMap((c) => { const l = look(c, {}); return l?.ink.length ? [[c, { d: outlineOf(l.ink), advance: Math.round(l.advance) }] as const] : []; }));
  return Object.fromEntries(Object.entries(evenPairs(letters, accentKin(chars))).filter(([pair]) => [...pair].some((c) => added.has(c))));
}
