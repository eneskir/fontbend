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
import { DOTG, DOTP, DOTS, DOTZ } from "./axis";
import { ONE, STRAIGHT, fvarTags, grown, lsbOffset, sideSpan, withNewAxes, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple, pointCount, readSource } from "./transform";
import { deltasFor, readTuples, scalar, type Tuple } from "./variation";


/** The gap kept, as a share of the gap at the default. */
const KEEP = 0.5;
/** The most points of the design space checked for one glyph. */
const MOST = 200_000;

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

/** Points of the design space to check: on every axis some tuple uses, its ends, the default and its tuples' region edges. */
function places(tuples: readonly Tuple[], axes: number): number[][] {
  const values = Array.from({ length: axes }, () => new Set<number>());
  for (const t of tuples) t.peak.forEach((p, k) => {
    if (p === 0) return;
    for (const v of [-ONE, 0, ONE, p, t.start?.[k], t.end?.[k]]) if (v !== undefined) values[k]!.add(v);
  });
  const lists = values.map((s) => (s.size ? [...s] : [0]));
  if (lists.reduce((n, l) => n * l.length, 1) > MOST) for (let k = 0; k < axes; k++) if (lists[k]!.length > 3) lists[k] = [-ONE, 0, ONE];
  return lists.reduce<number[][]>((acc, l) => acc.flatMap((c) => l.map((v) => [...c, v])), [[]]);
}

/**
 * The lift for one glyph: how much each tuple's deltas grow on the dot's points along y, or null
 * when the dot keeps clear everywhere. Throws nothing: a dot it cannot keep clear is left as drawn.
 */
function lifts(glyph: Glyph, tuples: readonly Tuple[], axes: number): number[] | null {
  const parts = dotOf(glyph);
  if (!parts) return null;
  const want = KEEP * gap(glyph, parts);
  const dy = tuples.map((t) => deltasFor(t, glyph)[1]);
  const low = parts.dot.reduce((a, b) => (glyph.points[b]!.y < glyph.points[a]!.y ? b : a));
  const xs = parts.dot.map((i) => glyph.points[i]!.x);
  const under = parts.body.filter((i) => glyph.points[i]!.x >= Math.min(...xs) && glyph.points[i]!.x <= Math.max(...xs));
  const top = under.reduce((a, b) => (glyph.points[b]!.y > glyph.points[a]!.y ? b : a));
  // What each tuple takes from the gap at its peak; only the narrowing ones are given back.
  const taken = dy.map((d) => Math.max(0, d[top]! - d[low]!));
  if (taken.every((t) => t === 0)) return null;
  // Only the tuples that move the dot or what lies under it count, and only their axes are walked.
  const watched = [...parts.dot, ...under];
  const moving = tuples.flatMap((_, k) => (watched.some((i) => dy[k]![i] !== 0) ? [k] : []));
  const y = (i: number, s: readonly number[]) => moving.reduce((n, k, m) => n + s[m]! * dy[k]![i]!, glyph.points[i]!.y);
  let f = 0;
  for (const at of places(moving.map((k) => tuples[k]!), axes)) {
    const s = moving.map((k) => scalar(tuples[k]!, at));
    const back = moving.reduce((n, k, m) => n + s[m]! * taken[k]!, 0);
    const short = want - (Math.min(...parts.dot.map((i) => y(i, s))) - Math.max(...under.map((i) => y(i, s))));
    if (short > 0 && back > 0) f = Math.max(f, short / back);
  }
  return f > 0 ? taken.map((t) => Math.ceil(f * t)) : null;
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

/** Whether DOTP lifts any dot of the font letterDots made: some dot would come near its letter. */
export function dotsLift(font: Uint8Array): boolean {
  const tables = readTables(font);
  const fvar = tables.get("fvar"), gvar = tables.get("gvar");
  if (!fvar || !gvar) return false;
  const k = fvarTags(fvar).indexOf(DOTP.tag);
  if (k < 0) return false;
  return dottedGlyphs(tables).some((g) => {
    const source = readSource(glyphData(tables, g));
    return source.kind === "simple" && readTuples(gvar, g, pointCount(source) + 4).some((t) => t.peak[k] !== 0);
  });
}

/** How far from the middle of an edge, as a share of the box, a control point goes to the corner for DOTS. */
const CORNER = 0.2;

/** The font with the DOTP, DOTG, DOTZ and DOTS axes, or null when it has no i or j whose dot is a contour of its own. */
export function letterDots(font: Uint8Array): Uint8Array | null {
  const tables = readTables(font);
  const fvar = tables.get("fvar"), gvar = tables.get("gvar"), cmap = tables.get("cmap"), maxp = tables.get("maxp"), head = tables.get("head");
  if (!fvar || !gvar || !cmap || !maxp || !head) return null;
  const axes = view(fvar).getUint16(8), total = axes + 4;
  const em = view(head).getUint16(18);
  const added = new Map<number, Written[]>();
  const [lo, pk, hi] = sideSpan(-1);
  const at = (axis: number, x: number) => grown(new Array<number>(axes).fill(0), total, axis, x);
  const flattened = new Map<number, { data: Uint8Array; lsb: number }>(), replaced = new Map<number, Written[]>();
  const hhea = tables.get("hhea"), hmtx = tables.get("hmtx");
  for (const g of dottedGlyphs(tables)) {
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
    if (flat) {
      // The origin stays where it was, so the side bearing follows the new bounds.
      const origin = view(data!).getInt16(2) - view(hmtx!).getInt16(lsbOffset(hhea!, g));
      const encoded = encodeSimple(glyph, true);
      flattened.set(g, { data: encoded, lsb: view(encoded).getInt16(2) - origin });
      replaced.set(g, tuples.map((t) => ({ peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total), points: t.points, dx: t.dx, dy: t.dy })));
    }
    const dot = parts.dot, points = dot.map((i) => glyph.points[i]!);
    const zeros = dot.map(() => 0);
    // DOTG at each end: the dot moves by the end's value; DOTZ: its points move away from the middle of its bottom.
    const lift = (value: number) => dot.map(() => Math.round((value / 1000) * em));
    const cx = (Math.min(...points.map((p) => p.x)) + Math.max(...points.map((p) => p.x))) / 2, bottom = Math.min(...points.map((p) => p.y));
    const grow = (share: number) => [points.map((p) => Math.round((p.x - cx) * share)), points.map((p) => Math.round((p.y - bottom) * share))] as const;
    const [gx, gy] = grow(DOTZ.max / DOTZ.default - 1), [sx, sy] = grow(DOTZ.min / DOTZ.default - 1);
    const cy = (bottom + Math.max(...points.map((p) => p.y))) / 2;
    const hw = Math.max(...points.map((p) => p.x)) - cx, hh = Math.max(...points.map((p) => p.y)) - cy;
    // A point on the curve goes out to the box's edge; a control point off the curve, away from the
    // middle of an edge, goes to the box's corner, so the corner comes out sharp.
    const out = points.map((p) => {
      const u = hw > 0 ? (p.x - cx) / hw : 0, v = hh > 0 ? (p.y - cy) / hh : 0, k = Math.max(Math.abs(u), Math.abs(v));
      if (k === 0) return { x: 0, y: 0 };
      const [tu, tv] = !p.on && Math.min(Math.abs(u), Math.abs(v)) > CORNER * k ? [Math.sign(u), Math.sign(v)] : [u / k, v / k];
      return { x: Math.round(cx + tu * hw - p.x), y: Math.round(cy + tv * hh - p.y) };
    });
    const moves: Written[] = [
      { peak: at(axes + 1, ONE), start: null, end: null, points: dot, dx: zeros, dy: lift(DOTG.max) },
      { peak: at(axes + 1, -ONE), start: null, end: null, points: dot, dx: zeros, dy: lift(-DOTG.min).map((v) => -v) },
      { peak: at(axes + 2, ONE), start: null, end: null, points: dot, dx: gx, dy: gy },
      { peak: at(axes + 2, -ONE), start: null, end: null, points: dot, dx: sx, dy: sy },
      { peak: at(axes + 3, ONE), start: null, end: null, points: dot, dx: out.map((d) => d.x), dy: out.map((d) => d.y) },
      // A bigger or smaller dot made square: the square's own deltas grow with the dot, where the two
      // tuples above would only add up (a big round dot plus a small square's corners).
      ...([[ONE, DOTZ.max / DOTZ.default - 1], [-ONE, DOTZ.min / DOTZ.default - 1]] as const).map(([side, share]): Written => {
        const peak = at(axes + 3, ONE);
        peak[axes + 2] = side;
        return { peak, start: null, end: null, points: dot, dx: out.map((d) => Math.round(d.x * share)), dy: out.map((d) => Math.round(d.y * share)) };
      }),
    ];
    const lift0 = lifts(glyph, tuples, axes);
    if (!lift0) { added.set(g, moves); continue; }
    // Each narrowing tuple's region lifts the dot (DOTP at 1, its default); a companion on DOTP's
    // other end takes the lift off again. Only the dot's points are listed, so the rest stays.
    added.set(g, [...moves, ...tuples.flatMap((t, k): Written[] => {
      if (!lift0[k]) return [];
      const span = (s: number[] | null, d: number) => s ?? t.peak.map((p) => (d < 0 ? Math.min(p, 0) : Math.max(p, 0)));
      const up = dot.map(() => lift0[k]!);
      return [
        { peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total), points: dot, dx: zeros, dy: up },
        { peak: grown(t.peak, total, axes, pk), start: grown(span(t.start, -1), total, axes, lo), end: grown(span(t.end, 1), total, axes, hi), points: dot, dx: zeros, dy: up.map((u) => -u) },
      ];
    })]);
  }
  if (!added.size) return null;

  const out = withNewAxes(tables, [DOTP, DOTG, DOTZ, DOTS], [STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT]);
  out.set("gvar", widenGvar(gvar, 4, added, replaced));
  if (flattened.size) writeGlyphs(tables, out, flattened);
  const gdef = tables.get("GDEF");
  if (gdef) out.set("GDEF", widenGdef(gdef, 4));
  return writeFont(font, out);
}
