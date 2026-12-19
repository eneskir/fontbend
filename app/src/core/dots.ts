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
 * the ones the sliders reach. Only simple glyphs whose dot is a contour of its own: i, j and the
 * copies of them Fontbend draws for Turkish (core/turkish).
 */
import { glyphMap } from "./cmap";
import { glyphData, type Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { widenGdef } from "./layout";
import { DOTP } from "./axis";
import { ONE, STRAIGHT, grown, sideSpan, withNewAxes } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { pointCount, readSource } from "./transform";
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

/** The font with the DOTP axis, or null when no dot of it ever comes near its letter. */
export function protectDots(font: Uint8Array): Uint8Array | null {
  const tables = readTables(font);
  const fvar = tables.get("fvar"), gvar = tables.get("gvar"), cmap = tables.get("cmap"), maxp = tables.get("maxp");
  if (!fvar || !gvar || !cmap || !maxp) return null;
  const axes = view(fvar).getUint16(8), total = axes + 1;
  const map = glyphMap(cmap);
  const dotted = ["i", "j"].flatMap((c) => map.get(c.charCodeAt(0)) ?? []).map((g) => glyphData(tables, g)).filter((d): d is Uint8Array => d !== null);
  const isDotted = (d: Uint8Array | null) => d !== null && dotted.some((x) => x.length === d.length && x.every((b, i) => b === d[i]));

  const added = new Map<number, Written[]>();
  const [lo, pk, hi] = sideSpan(-1);
  for (let g = 0, count = view(maxp).getUint16(4); g < count; g++) {
    const data = glyphData(tables, g);
    if (!isDotted(data)) continue;
    const source = readSource(data);
    if (source.kind !== "simple") continue;
    const tuples = readTuples(gvar, g, pointCount(source) + 4);
    const lift = lifts(source.glyph, tuples, axes);
    if (!lift) continue;
    const dot = dotOf(source.glyph)!.dot;
    // Each narrowing tuple's region lifts the dot (DOTP at 1, its default); a companion on DOTP's
    // other end takes the lift off again. Only the dot's points are listed, so the rest stays.
    added.set(g, tuples.flatMap((t, k): Written[] => {
      if (!lift[k]) return [];
      const span = (s: number[] | null, d: number) => s ?? t.peak.map((p) => (d < 0 ? Math.min(p, 0) : Math.max(p, 0)));
      const zeros = dot.map(() => 0), up = dot.map(() => lift[k]!);
      return [
        { peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total), points: dot, dx: zeros, dy: up },
        { peak: grown(t.peak, total, axes, pk), start: grown(span(t.start, -1), total, axes, lo), end: grown(span(t.end, 1), total, axes, hi), points: dot, dx: zeros, dy: up.map((u) => -u) },
      ];
    }));
  }
  if (!added.size) return null;

  const out = withNewAxes(tables, [DOTP], [STRAIGHT]);
  out.set("gvar", widenGvar(gvar, 1, added));
  const gdef = tables.get("GDEF");
  if (gdef) out.set("GDEF", widenGdef(gdef, 1));
  return writeFont(font, out);
}
