/**
 * Letter dots kept clear of their letter: the DOTP axis (1, the default, keeps them clear; 0 is the
 * font as drawn). Past its own masters a font mixes its axes, and the dot of an i or j that clears
 * the stem at every master may sink into it where two axes meet (Roboto Flex: weight and lowercase
 * height). A gvar outline is its default plus each tuple's deltas times the tuple's scalar, so the
 * gap between the dot's lowest point and the stem's top is linear in those scalars too. Each tuple
 * that narrows the gap lifts the dot back by a share `f` of what it took; `f`, one per glyph, is
 * the least that keeps the gap at half of the default's at every corner of the font's range, and
 * at the region edges of the tuples that move it. At the default every scalar is 0, so the
 * default outline stays as drawn.
 *
 * Run on the font the page draws with, after its axes are stretched, so the corners checked are
 * the ones the sliders reach. Only glyphs whose dot is a contour of its own: i, j and the copies of
 * them Fontbend draws for Turkish (core/turkish). An i built of a dotless i and a dot accent is
 * flattened into one outline first (core/flatten), its variations kept, so its dot moves alone.
 * The marks above the Turkish letters and their capitals (MARKED) are kept clear the same way:
 * such a letter is flattened only where its mark needs lifting, so the rest stay composites.
 *
 * The same font carries DOTG and DOTZ, which move only those dots: a tuple at each end of each axis,
 * DOTG lifting the dot's points by the same amount, DOTZ scaling them from the middle of the dot's
 * bottom, so a bigger dot grows away from the letter. DOTS pushes each point out along the line
 * from the dot's middle to the edge of its box, so a round dot turns square (a square one stays).
 * All are linear in the axis value, as a tuple from the default to an end is.
 */
import { glyphMap } from "./cmap";
import { glyphData, type Glyph } from "./glyf";
import { flatten } from "./flatten";
import { widenGvar, type Written } from "./gvar";
import { widenGdef } from "./layout";
import { DOTG, DOTP, DOTS, DOTZ, HEIGHT_AXES } from "./axis";
import { ONE, STRAIGHT, fvarTags, grown, lsbOffset, sideSpan, withNewAxes, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple, pointCount, readSource } from "./transform";
import { deltasFor, normalizer, readTuples, scalar, type Tuple } from "./variation";

/** Each axis's min, default and max, in the font's order. */
function axisEnds(fvar: Uint8Array): [number, number, number][] {
  const v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  return Array.from({ length: v.getUint16(8) }, (_, k) => [v.getInt32(at + k * size + 4) / 65536, v.getInt32(at + k * size + 8) / 65536, v.getInt32(at + k * size + 12) / 65536]);
}


/** The gap kept, as a share of the gap at the default. */
const KEEP = 0.5;
/** The most a mark above a Turkish letter is lifted by one tuple, as a share of the em. */
const MOST_LIFT = 0.25;
/** The most points of the design space checked for one glyph. */
const MOST = 200_000;
/** The most points of the design space checked for one mark: past it the mark is left as drawn. */
const MOST_MARK = 1_500;
/** The most sums one mark's check may take (places × tuples × points): past it the mark is left as drawn. */
const MARK_WORK = 10_000_000;

type Parts = { readonly dot: readonly number[]; readonly body: readonly number[] };

/** The dot and the rest: the contour that starts highest, if it starts above every point of the rest under it. */
function dotOf(glyph: Glyph): Parts | null {
  if (glyph.ends.length < 2) return null;
  const contours = glyph.ends.map((end, k) => {
    const start = k ? glyph.ends[k - 1]! + 1 : 0;
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  });
  const low = (c: readonly number[]) => Math.min(...c.map((i) => glyph.points[i]!.y));
  const top = contours.reduce((a, b) => (low(b) > low(a) ? b : a));
  const body = contours.filter((c) => c !== top).flat();
  const g = gap(glyph, { dot: top, body });
  return g > 0 && g < Infinity ? { dot: top, body } : null;
}

/** The dot's lowest point above the highest point of the rest within the dot's width; Infinity when nothing lies under it. */
function gap(glyph: Glyph, parts: Parts): number {
  const xs = parts.dot.map((i) => glyph.points[i]!.x);
  const left = Math.min(...xs), right = Math.max(...xs);
  const under = parts.body.filter((i) => glyph.points[i]!.x >= left && glyph.points[i]!.x <= right);
  if (!under.length) return Infinity;
  return Math.min(...parts.dot.map((i) => glyph.points[i]!.y)) - Math.max(...under.map((i) => glyph.points[i]!.y));
}

/**
 * Points of the design space to check: on every axis some tuple uses, its ends, the default and its
 * tuples' region edges, and with `halves` (each axis's values halfway along its slider, normalized)
 * the points between, where a mark wider than a stem can meet another part of its letter.
 */
function places(tuples: readonly Tuple[], axes: number, halves: readonly (readonly number[])[] | null = null): number[][] {
  const values = Array.from({ length: axes }, () => new Set<number>());
  for (const t of tuples) t.peak.forEach((p, k) => {
    if (p === 0) return;
    for (const v of [-ONE, 0, ONE, p, t.start?.[k], t.end?.[k], ...(halves?.[k] ?? [])]) if (v !== undefined) values[k]!.add(v);
  });
  const lists = values.map((s) => (s.size ? [...s] : [0]));
  if (halves) {
    if (lists.reduce((n, l) => n * l.length, 1) > MOST_MARK) return [];
    return lists.reduce<number[][]>((acc, l) => acc.flatMap((c) => l.map((v) => [...c, v])), [[]]);
  }
  if (lists.reduce((n, l) => n * l.length, 1) > MOST) for (let k = 0; k < axes; k++) if (lists[k]!.length > 3) lists[k] = [-ONE, 0, ONE];
  return lists.reduce<number[][]>((acc, l) => acc.flatMap((c) => l.map((v) => [...c, v])), [[]]);
}

/**
 * The lift for one glyph: how much each tuple's deltas grow on the dot's points along y, or null
 * when the dot keeps clear everywhere. Throws nothing: a dot it cannot keep clear is left as drawn.
 * `ridden`: the axes on which the dot moves with its letter, so its gap stays.
 */
function lifts(glyph: Glyph, tuples: readonly Tuple[], axes: number, parts: Parts, ridden: readonly number[], halves: readonly (readonly number[])[] | null = null): number[] | null {
  const want = KEEP * gap(glyph, parts);
  const none = glyph.points.map(() => 0);
  const deltas = tuples.map((t) => (ridden.some((k) => t.peak[k] !== 0) ? [none, none] as const : deltasFor(t, glyph))), dy = deltas.map((d) => d[1]);
  const low = parts.dot.reduce((a, b) => (glyph.points[b]!.y < glyph.points[a]!.y ? b : a));
  const xs = parts.dot.map((i) => glyph.points[i]!.x);
  const under = parts.body.filter((i) => glyph.points[i]!.x >= Math.min(...xs) && glyph.points[i]!.x <= Math.max(...xs));
  const top = under.reduce((a, b) => (glyph.points[b]!.y > glyph.points[a]!.y ? b : a));
  // What each tuple takes from the gap at its peak; only the narrowing ones are given back.
  const taken = dy.map((d) => Math.max(0, d[top]! - d[low]!));
  if (taken.every((t) => t === 0)) return null;
  // Only the tuples that move the dot or what lies under it count, and only their axes are walked.
  // With `halves` (a mark) what lies under it is found again at each place, as the mark and its
  // letter slide past each other; a dot over a stem keeps the stem's top.
  const upper = halves ? parts.body : under;
  const watched = [...parts.dot, ...upper];
  const dx = halves ? deltas.map((d) => d[0]) : [];
  const moving = tuples.flatMap((_, k) => (watched.some((i) => dy[k]![i] !== 0 || (halves && dx[k]![i] !== 0)) ? [k] : []));
  const y = (i: number, s: readonly number[]) => moving.reduce((n, k, m) => n + s[m]! * dy[k]![i]!, glyph.points[i]!.y);
  const x = (i: number, s: readonly number[]) => moving.reduce((n, k, m) => n + s[m]! * dx[k]![i]!, glyph.points[i]!.x);
  const below = (s: readonly number[]) => {
    if (!halves) return under;
    const xs = parts.dot.map((i) => x(i, s)), left = Math.min(...xs), right = Math.max(...xs);
    return upper.filter((i) => { const v = x(i, s); return v >= left && v <= right; });
  };
  let f = 0;
  const where = places(moving.map((k) => tuples[k]!), axes, halves);
  if (!where.length || (halves && where.length * moving.length * watched.length > MARK_WORK)) return null;
  for (const at of where) {
    const s = moving.map((k) => scalar(tuples[k]!, at));
    const back = moving.reduce((n, k, m) => n + s[m]! * taken[k]!, 0);
    const there = below(s);
    if (!there.length) continue;
    const short = want - (Math.min(...parts.dot.map((i) => y(i, s))) - Math.max(...there.map((i) => y(i, s))));
    if (short > 0 && back > 0) f = Math.max(f, short / back);
    else if (short > 0 && halves) return null; // a mark no tuple narrowed at its default: no share of the lifts keeps it clear
  }
  return f > 0 ? taken.map((t) => Math.ceil(f * t)) : null;
}

/** Letters whose mark above is kept clear with the dots of i and j: the Turkish ones and their capitals. */
const MARKED = "öüğİÖÜĞâîûÂÎÛ";

/** The glyphs of MARKED's letters that `font` draws, by character. */
function markedGlyphs(tables: Map<string, Uint8Array>): number[] {
  const cmap = tables.get("cmap");
  if (!cmap) return [];
  const map = glyphMap(cmap);
  return [...new Set([...MARKED].flatMap((c) => map.get(c.codePointAt(0)!) ?? []))];
}

/** How many contours a glyph draws, its parts' included; null when it can't be read. */
function contourCount(tables: Map<string, Uint8Array>, gvar: Uint8Array, gid: number): number | null {
  const source = readSource(glyphData(tables, gid));
  if (source.kind === "empty") return 0;
  if (source.kind === "simple") return source.glyph.ends.length;
  return flatten(tables, gvar, gid)?.glyph.ends.length ?? null;
}

/**
 * The DOTP tuples that keep a mark clear: each narrowing tuple's region lifts the mark (DOTP at 1,
 * its default); a companion on DOTP's other end takes the lift off again. Only the mark's points
 * are listed, so the rest stays.
 */
function keepClear(tuples: readonly Tuple[], lift: readonly number[], mark: readonly number[], axes: number, total: number): Written[] {
  const [lo, pk, hi] = sideSpan(-1);
  const zeros = mark.map(() => 0);
  return tuples.flatMap((t, k): Written[] => {
    if (!lift[k]) return [];
    const span = (s: number[] | null, d: number) => s ?? t.peak.map((p) => (d < 0 ? Math.min(p, 0) : Math.max(p, 0)));
    const up = mark.map(() => lift[k]!);
    return [
      { peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total), points: mark, dx: zeros, dy: up },
      { peak: grown(t.peak, total, axes, pk), start: grown(span(t.start, -1), total, axes, lo), end: grown(span(t.end, 1), total, axes, hi), points: mark, dx: zeros, dy: up.map((u) => -u) },
    ];
  });
}

/** The glyphs of i and j, and the copies with the same outline, that `font` draws. */
function dottedGlyphs(tables: Map<string, Uint8Array>): number[] {
  const cmap = tables.get("cmap"), maxp = tables.get("maxp");
  if (!cmap || !maxp) return [];
  const map = glyphMap(cmap);
  const dotted = ["i", "j"].flatMap((c) => map.get(c.charCodeAt(0)) ?? []).map((g) => glyphData(tables, g)).filter((d): d is Uint8Array => d !== null);
  const isDotted = (d: Uint8Array | null) => d !== null && dotted.some((x) => x.length === d.length && x.every((b, i) => b === d[i]));
  return Array.from({ length: view(maxp).getUint16(4) }, (_, g) => g).filter((g) => isDotted(glyphData(tables, g)));
}

/** Whether DOTP lifts any dot or mark of the font letterDots made: some would come near its letter. */
export function dotsLift(font: Uint8Array): boolean {
  const tables = readTables(font);
  const fvar = tables.get("fvar"), gvar = tables.get("gvar");
  if (!fvar || !gvar) return false;
  const k = fvarTags(fvar).indexOf(DOTP.tag);
  if (k < 0) return false;
  return [...dottedGlyphs(tables), ...markedGlyphs(tables)].some((g) => {
    const source = readSource(glyphData(tables, g));
    return source.kind === "simple" && readTuples(gvar, g, pointCount(source) + 4).some((t) => t.peak[k] !== 0);
  });
}

/** How far from the middle of an edge, as a share of the box, a control point goes to the corner for DOTS. */
const CORNER = 0.2;

/**
 * The DOTG, DOTZ and DOTS tuples for the given dots of `glyph`, each a list of point indexes: every dot
 * moves about its own middle and bottom, so the two dots of an ö grow and turn square apart.
 */
function movesAt(glyph: Glyph, dots: readonly (readonly number[])[], em: number, at: (axis: number, x: number) => number[], axes: number): Written[] {
  const all = dots.flat();
  const zeros = all.map(() => 0);
  const raise = (value: number) => all.map(() => Math.round((value / 1000) * em));
  // Dots side by side (the two of an ö) grow away from each other, so the gap between them holds.
  const middles = dots.map((dot) => { const xs = dot.map((i) => glyph.points[i]!.x); return (Math.min(...xs) + Math.max(...xs)) / 2; });
  const pairMiddle = (Math.min(...middles) + Math.max(...middles)) / 2;
  const each = dots.map((dot) => {
    const points = dot.map((i) => glyph.points[i]!);
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, bottom = Math.min(...ys), cy = (bottom + Math.max(...ys)) / 2;
    const hw = Math.max(...xs) - cx, hh = Math.max(...ys) - cy;
    // DOTZ: points move away from the middle of the dot's bottom; a dot beside another moves out by its own growth.
    const side = dots.length > 1 ? Math.sign(cx - pairMiddle) : 0;
    const grow = (share: number) => points.map((p) => ({ x: Math.round((p.x - cx) * share + side * hw * share), y: Math.round((p.y - bottom) * share) }));
    // DOTS: a point on the curve goes out to the box's edge; a control point off the curve, away from the
    // middle of an edge, goes to the box's corner, so the corner comes out sharp.
    const out = points.map((p) => {
      const u = hw > 0 ? (p.x - cx) / hw : 0, v = hh > 0 ? (p.y - cy) / hh : 0, k = Math.max(Math.abs(u), Math.abs(v));
      if (k === 0) return { x: 0, y: 0 };
      const [tu, tv] = !p.on && Math.min(Math.abs(u), Math.abs(v)) > CORNER * k ? [Math.sign(u), Math.sign(v)] : [u / k, v / k];
      return { x: Math.round(cx + tu * hw - p.x), y: Math.round(cy + tv * hh - p.y) };
    });
    return { big: grow(DOTZ.max / DOTZ.default - 1), small: grow(DOTZ.min / DOTZ.default - 1), out };
  });
  const xs = (pick: (e: (typeof each)[number]) => readonly { x: number; y: number }[], f = 1) => each.flatMap((e) => pick(e).map((d) => Math.round(d.x * f)));
  const ys = (pick: (e: (typeof each)[number]) => readonly { x: number; y: number }[], f = 1) => each.flatMap((e) => pick(e).map((d) => Math.round(d.y * f)));
  return [
    { peak: at(axes + 1, ONE), start: null, end: null, points: all, dx: zeros, dy: raise(DOTG.max) },
    { peak: at(axes + 1, -ONE), start: null, end: null, points: all, dx: zeros, dy: raise(-DOTG.min).map((v) => -v) },
    { peak: at(axes + 2, ONE), start: null, end: null, points: all, dx: xs((e) => e.big), dy: ys((e) => e.big) },
    { peak: at(axes + 2, -ONE), start: null, end: null, points: all, dx: xs((e) => e.small), dy: ys((e) => e.small) },
    { peak: at(axes + 3, ONE), start: null, end: null, points: all, dx: xs((e) => e.out), dy: ys((e) => e.out) },
    // A bigger or smaller dot made square: the square's own deltas grow with the dot, where the two
    // tuples above would only add up (a big round dot plus a small square's corners).
    ...([[ONE, DOTZ.max / DOTZ.default - 1], [-ONE, DOTZ.min / DOTZ.default - 1]] as const).map(([side, share]): Written => {
      const peak = at(axes + 3, ONE);
      peak[axes + 2] = side;
      return { peak, start: null, end: null, points: all, dx: xs((e) => e.out, share), dy: ys((e) => e.out, share) };
    }),
  ];
}

/**
 * The same moves for every setting of the font's own axes: these change the dot, and with it the way to its square. Its
 * size changes by as much at each of them.
 */
function dotMoves(glyph: Glyph, dots: readonly (readonly number[])[], em: number, at: (axis: number, x: number) => number[], axes: number, tuples: readonly Tuple[]): Written[] {
  const moves = movesAt(glyph, dots, em, at, axes);
  return [...moves, ...tuples.flatMap((t) => {
    const [dx, dy] = deltasFor(t, glyph), there = movesAt({ ...glyph, points: glyph.points.map((p, i) => ({ ...p, x: p.x + dx[i]!, y: p.y + dy[i]! })) }, dots, em, at, axes);
    return there.flatMap((m, k): Written[] => {
      if (m.peak[axes + 3] !== ONE || m.peak[axes + 2]) return [];
      const more = { dx: m.dx.map((d, i) => d - moves[k]!.dx[i]!), dy: m.dy.map((d, i) => d - moves[k]!.dy[i]!) };
      if (![...more.dx, ...more.dy].some(Boolean)) return [];
      // Within the tuple's own region, and along the dots' axes from their defaults.
      const join = (of: readonly number[], side: (d: number) => number) => m.peak.map((d, a) => (a < axes ? of[a]! : side(d)));
      return [{ peak: join(t.peak, (d) => d), start: join(t.start ?? t.peak.map((p) => Math.min(p, 0)), (d) => Math.min(d, 0)), end: join(t.end ?? t.peak.map((p) => Math.max(p, 0)), (d) => Math.max(d, 0)), points: m.points, ...more }];
    });
  })];
}

/** The contours of `glyph` from contour `first` on, each as its point indexes. */
function contoursFrom(glyph: Glyph, first: number): number[][] {
  return glyph.ends.slice(first).map((end, k) => {
    const start = first + k ? glyph.ends[first + k - 1]! + 1 : 0;
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  });
}

/** Whether every contour is small enough to be a dot: under a quarter of the em each way. */
function allDots(glyph: Glyph, contours: readonly (readonly number[])[], em: number): boolean {
  return contours.length > 0 && contours.every((c) => {
    const xs = c.map((i) => glyph.points[i]!.x), ys = c.map((i) => glyph.points[i]!.y);
    return c.length >= 3 && Math.max(...xs) - Math.min(...xs) < em / 4 && Math.max(...ys) - Math.min(...ys) < em / 4;
  });
}

/**
 * The mark glyphs the letters with dots above are built of: ä, ö, ü, ė and the like, each a composite
 * of its base and one mark whose character decomposes to the base and U+0308 or U+0307.
 */
function dotMarkGlyphs(tables: Map<string, Uint8Array>): number[] {
  const cmap = tables.get("cmap");
  if (!cmap) return [];
  const marks = new Set<number>();
  for (const [code, g] of glyphMap(cmap)) {
    const nfd = String.fromCodePoint(code).normalize("NFD");
    if ([...nfd].length !== 2 || !/[\u0307\u0308]$/.test(nfd)) continue;
    const source = readSource(glyphData(tables, g));
    if (source.kind === "composite" && source.parts.length === 2) marks.add(source.parts[1]!.gid);
  }
  return [...marks];
}

/** The font with the DOTP, DOTG, DOTZ and DOTS axes, or null when it has no i or j whose dot is a contour of its own. `drawn`: the axes Fontbend drew on it. */
export function letterDots(font: Uint8Array, drawn: readonly string[] = []): Uint8Array | null {
  const tables = readTables(font);
  const fvar = tables.get("fvar"), gvar = tables.get("gvar"), cmap = tables.get("cmap"), maxp = tables.get("maxp"), head = tables.get("head");
  if (!fvar || !gvar || !cmap || !maxp || !head) return null;
  const axes = view(fvar).getUint16(8), total = axes + 4;
  const em = view(head).getUint16(18);
  const added = new Map<number, Written[]>();
  const at = (axis: number, x: number) => grown(new Array<number>(axes).fill(0), total, axis, x);
  const flattened = new Map<number, { data: Uint8Array; lsb: number }>(), replaced = new Map<number, Written[]>();
  const hhea = tables.get("hhea"), hmtx = tables.get("hmtx");
  // The origin stays where it was, so the side bearing follows the new bounds.
  const writeFlat = (g: number, data: Uint8Array, glyph: Glyph, tuples: readonly Tuple[]) => {
    const origin = view(data).getInt16(2) - view(hmtx!).getInt16(lsbOffset(hhea!, g));
    const encoded = encodeSimple(glyph, true);
    flattened.set(g, { data: encoded, lsb: view(encoded).getInt16(2) - origin });
    replaced.set(g, tuples.map((t) => ({ peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total), points: t.points, dx: t.dx, dy: t.dy })));
  };
  const dotted = dottedGlyphs(tables);
  // Each axis's slider halfway to either end, normalized as the font maps it: where a mark is checked between the corners.
  const norm = normalizer(tables), tags = fvarTags(fvar), ends = axisEnds(fvar);
  const ridden = HEIGHT_AXES.flatMap((a) => (drawn.includes(a.tag) ? [tags.indexOf(a.tag)] : []));
  const halfway = tags.map((tag, k) => [ends[k]![0], ends[k]![2]].map((end) => norm({ [tag]: (end + ends[k]![1]) / 2 })[k]!));
  for (const g of dotted) {
    const data = glyphData(tables, g);
    let source = readSource(data);
    let tuples = source.kind === "simple" ? readTuples(gvar, g, pointCount(source) + 4) : [];
    let flat = false;
    if (source.kind === "composite" && hhea && hmtx && data) {
      const f = flatten(tables, gvar, g);
      if (!f) continue;
      source = { kind: "simple", glyph: f.glyph, overlap: true };
      tuples = f.tuples;
      flat = true;
    }
    if (source.kind !== "simple") continue;
    const glyph = source.glyph;
    const parts = dotOf(glyph);
    if (!parts) continue;
    if (flat) writeFlat(g, data!, glyph, tuples);
    const dot = parts.dot;
    const moves = dotMoves(glyph, [dot], em, at, axes, tuples);
    const lift = lifts(glyph, tuples, axes, parts, ridden);
    added.set(g, lift ? [...moves, ...keepClear(tuples, lift, dot, axes, total)] : moves);
  }
  // The dots of ä, ö, ü, ė and their capitals: the mark glyphs they are drawn of move, so every letter built of them follows.
  const dotMarks = new Set<number>();
  for (const g of dotMarkGlyphs(tables)) {
    if (dotted.includes(g)) continue;
    const source = readSource(glyphData(tables, g));
    if (source.kind !== "simple") continue;
    const contours = contoursFrom(source.glyph, 0);
    if (!allDots(source.glyph, contours, em)) continue;
    dotMarks.add(g);
    added.set(g, dotMoves(source.glyph, contours, em, at, axes, readTuples(gvar, g, pointCount(source) + 4)));
  }
  if (!added.size) return null;
  // A letter with a mark above, drawn of a base and the mark: the mark is every contour after the base's.
  for (const g of markedGlyphs(tables)) {
    const data = glyphData(tables, g), source = readSource(data);
    if (source.kind !== "composite" || source.parts.length < 2 || dotted.includes(g) || !hhea || !hmtx || !data) continue;
    const base = contourCount(tables, gvar, source.parts[0]!.gid), f = flatten(tables, gvar, g);
    if (!f || !base || base >= f.glyph.ends.length) continue;
    const ends = f.glyph.ends, from = ends[base - 1]! + 1;
    const parts = { dot: Array.from({ length: ends.at(-1)! + 1 - from }, (_, i) => from + i), body: Array.from({ length: from }, (_, i) => i) };
    const g0 = gap(f.glyph, parts);
    if (!(g0 > 0 && g0 < Infinity)) continue;
    // A mark that would have to fly off its letter to stay clear somewhere is left as drawn.
    const lift = lifts(f.glyph, f.tuples, axes, parts, ridden, halfway);
    if (!lift || Math.max(...lift) > MOST_LIFT * em) continue;
    writeFlat(g, data, f.glyph, f.tuples);
    // Flattened, the letter no longer follows its mark glyph: a dotted mark's moves come along.
    const own = dotMarks.has(source.parts[1]!.gid) ? dotMoves(f.glyph, contoursFrom(f.glyph, base), em, at, axes, f.tuples) : [];
    added.set(g, [...keepClear(f.tuples, lift, parts.dot, axes, total), ...own]);
  }

  const out = withNewAxes(tables, [DOTP, DOTG, DOTZ, DOTS], [STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT]);
  out.set("gvar", widenGvar(gvar, 4, added, replaced));
  if (flattened.size) writeGlyphs(tables, out, flattened);
  const gdef = tables.get("GDEF");
  if (gdef) out.set("GDEF", widenGdef(gdef, 4));
  return writeFont(font, out);
}
