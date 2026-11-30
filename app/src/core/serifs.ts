/**
 * The Serifs axis: slab serifs added at its plus end (slabs.ts), and serifs folded into their
 * strokes at its minus end, in a serif or slab font (masters.ts solves each at every master).
 * Both are found on a glyph's default outline, in letters and digits.
 *
 * A stroke edge is a straight line, nearly vertical (a stem) or nearly horizontal (an arm, a bar),
 * pieced together across contours on one line (some fonts draw a serif as a contour of its own
 * over the stem) and running on along a curve's straight handle. Past either end of an edge, the
 * points of its contour on the edge's outer side are a serif when they come back to the edge's
 * line, jut out no more than a foot, only move on past the end (a hook turns back) and end about
 * where they come back (a tail's tip, as in j, lies well past it); so is a contour of its own
 * within reach of the edge's end, past its line or across the whole stroke (not a piece of another
 * stroke) with its part past the line. A stem's serif, or where its contour
 * comes back over the edge (a flag's slanted top), reaches the line the stem ends on (the
 * baseline, x-height, cap height or the glyph's top or bottom); an arm's spur is its end, and does
 * not reach the baseline from above it (a leg, as in я or к, does).
 *
 * At every master each serif point moves onto its edge's line, so the foot, its bracket or the
 * spur fold into the stroke, and where the contour leaves a serif it stays off the line's outer
 * side (another master may draw the serif reaching farther, or a diagonal starting over it).
 */
import type { Category } from "./catalog";
import { glyphMap } from "./cmap";
import { copyPoints } from "./copies";
import { rings, type Glyph, type Point } from "./glyf";
import { readGsub, substitutes, type Gsub } from "./gsub";
import { drawAxis, type Drawing, type Plan } from "./masters";
import { fvarTags, type NewAxis } from "./newaxes";
import { readTables, view } from "./sfnt";
import { findSlabs, slabCopies, slabDrawing, type Slab } from "./slabs";

export const SERF: NewAxis = { tag: "SERF", min: -100, default: 0, max: 100 };

/** What the search measures against: the em, the x-height and the cap height, in font units. */
export type Metrics = { readonly upm: number; readonly xHeight: number; readonly capHeight: number };

/**
 * A serif on the default outline: the points that fold, the edge point they fold onto, and the
 * coordinate they take from it; the serif lies `beyond` that point along the edge (+1 toward
 * greater values). `after` are the ways the contour leaves the serif, whose points past that line,
 * up to the first on-curve point that is not past it, move back onto it.
 */
export type Fold = {
  readonly points: readonly number[]; readonly edge: number; readonly onto: "x" | "y"; readonly inner: 1 | -1; readonly beyond: 1 | -1;
  readonly after: readonly (readonly number[])[];
};

// An edge leans off its axis at most this much: a stem as much as a heavy weight's flared leg, an
// arm less than a cupped serif's foot.
const STEEP = { x: 0.1, y: 0.06 };
const SAME_LINE = 2; // edge pieces this close are on one line, in font units
// Sizes in x-heights. A stem is at least 0.2 long; its serif reaches past its end at most 0.45 and
// juts out from it 0.05 to 0.4 (an r's ear is longer). An arm's straight part may be short (a
// spur's bracket starts early), its spur long and wide, and a drop under its end small.
const STEM = { long: 0.2, gap: 0.45, foot: [0.05, 0.4] }, ARM = { long: 0.08, gap: 0.75, foot: [0.02, 0.5] };
const PAST = 0.15; // an arm on the baseline, x-height or cap height spurs past it at most this far (a crossbar's stem goes on)
const BACK = 0.15; // a spur drawn as a wedge may start this far back over its stroke, or end this far past where it comes back
// Shares of the em: a stem's serif reaches its line within REACH (overshoot), and its way out
// turns back no more than TURN (a hook does).
const REACH = 0.015, TURN = 0.005;

/** The metrics of a font from head and OS/2; null when OS/2 has no x-height (versions 0 and 1). */
function metrics(tables: ReadonlyMap<string, Uint8Array>): Metrics | null {
  const head = tables.get("head"), os2 = tables.get("OS/2");
  if (!head || !os2 || os2.length < 90 || view(os2).getUint16(0) < 2) return null;
  const xHeight = view(os2).getInt16(86), capHeight = view(os2).getInt16(88);
  return xHeight > 0 && capHeight > 0 ? { upm: view(head).getUint16(18), xHeight, capHeight } : null;
}

/**
 * The font with the Serifs axis, or as it is when it has one of its own. A font whose stems lean
 * (an italic) or whose OS/2 gives no x-height gets no slabs.
 */
export function serifs(font: Uint8Array, category: Category | null): Uint8Array {
  const tables = readTables(font), fvar = tables.get("fvar");
  if (fvar && fvarTags(fvar).includes(SERF.tag)) return font;
  const m = metrics(tables), fold = removal(tables, category);
  const letters = m && Math.abs(slope(tables)) <= STEEP.x ? drawing(tables)(letter) : new Set<number>();
  const added = new Map<number, Slab[]>();
  const copied = copyPoints(font, (gid, glyph) => {
    if (!m || !letters.has(gid)) return null;
    const found = findSlabs(glyph, m.xHeight, [0, m.xHeight, m.capHeight], REACH * m.upm);
    if (!found.length) return null;
    added.set(gid, found);
    return slabCopies(glyph, found);
  });
  return drawAxis(copied, SERF, (gid, glyph, sign) => {
    const slabs = added.get(gid) ?? [];
    if (sign > 0) return slabs.length ? slabDrawing(slabs, m!.upm) : null;
    // The glyph's own contours fold; a slab's points stay on the points they copy.
    const n = slabs[0]?.at ?? glyph.points.length, ends = glyph.ends.slice(0, glyph.ends.length - slabs.length);
    const draw = fold?.(gid, { points: glyph.points.slice(0, n), ends }, -1);
    if (!draw) return null;
    return (outline, frame) => {
      const to = [...draw({ points: outline.points.slice(0, n), ends }, frame)];
      for (const s of slabs) to.push(...s.from.map((i) => to[i]!));
      return to;
    };
  });
}

const letter = (code: number) => /[\p{L}\p{N}]/u.test(String.fromCodePoint(code));

/** The catalog's kinds of font whose serifs fold; a font the user opened has no kind. */
const SERIFED: ReadonlySet<Category | null> = new Set(["serif", "slab"]);
/** The code points drawn as a one, whose flag is the figure's own stroke (a sans one keeps it). */
const ONES = new Set([0x31, 0xb9, 0x2081, 0xff11]);

/**
 * The plan for the Serifs axis's minus end: each letter and digit of a serif or slab font folds
 * its serifs, a one only its foot; null for any other font, an italic whose caret leans more than
 * a stem may (its stems are not found), or when OS/2 gives no x-height.
 */
export function removal(tables: ReadonlyMap<string, Uint8Array>, category: Category | null): Plan | null {
  const m = metrics(tables);
  if (!m || !SERIFED.has(category) || Math.abs(slope(tables)) > STEEP.x) return null;
  const glyphs = drawing(tables);
  // A bracket's arms are not serifs.
  const letters = glyphs(letter), skip = new Set([...glyphs((code) => !letter(code))].filter((g) => !letters.has(g)));
  const ones = glyphs((code) => ONES.has(code));
  return (gid, glyph, sign) => {
    if (sign > 0 || skip.has(gid)) return null;
    const folds = findSerifs(glyph, m).filter((f) => !ones.has(gid) || (f.onto === "x" && f.beyond < 0));
    return folds.length ? fold(folds) : null;
  };
}

/** How far the font's strokes lean right for each unit up: its caret's slope from hhea (0 upright). */
function slope(tables: ReadonlyMap<string, Uint8Array>): number {
  const hhea = tables.get("hhea");
  if (!hhea || hhea.length < 22) return 0;
  const rise = view(hhea).getInt16(18), run = view(hhea).getInt16(20);
  return rise ? run / rise : 0;
}

/**
 * The glyphs that draw the code points `codes` picks: the cmap's, and what substitutions turn
 * them into (a tabular or old-style figure). A GSUB this cannot read gives the cmap's alone.
 */
function drawing(tables: ReadonlyMap<string, Uint8Array>): (codes: (code: number) => boolean) => Set<number> {
  const cmap = tables.get("cmap"), table = tables.get("GSUB"), map = cmap ? [...glyphMap(cmap)] : [];
  const gsub = ((): Gsub | null => {
    try {
      return table ? readGsub(table) : null;
    } catch {
      return null;
    }
  })();
  return (codes) => {
    const from = map.filter(([code]) => codes(code)).map(([, g]) => g);
    return gsub ? substitutes(gsub, from) : new Set(from);
  };
}

/** Each serif's points onto its edge's line, and the contour after it back to it, at whatever master the outline is. */
function fold(folds: readonly Fold[]): Drawing {
  const folded = new Set(folds.flatMap((f) => f.points));
  return (outline) => {
    const to = outline.points.map((p) => ({ x: p.x, y: p.y }));
    for (const f of folds) for (const i of f.points) to[i]![f.onto] = outline.points[f.edge]![f.onto];
    for (const f of folds) {
      const line = outline.points[f.edge]![f.onto];
      for (const way of f.after) {
        for (const i of way) {
          const p = to[i]!;
          if (folded.has(i)) break;
          if ((line - p[f.onto]) * f.inner > 0) p[f.onto] = line;
          else if (outline.points[i]!.on) break;
        }
      }
    }
    return to;
  };
}

/** The serifs of a glyph's default outline: on arms first, so a stem never takes an arm with a spur for a foot. */
function findSerifs(glyph: Glyph, m: Metrics): Fold[] {
  const all = rings(glyph);
  if (!all.length) return [];
  const g: Outline = { pts: glyph.points, rings: all, m };
  // TrueType fills right of the way a contour runs; the largest contour shows which way that is.
  const right = area(g.pts, all.reduce((a, b) => (Math.abs(area(g.pts, b)) > Math.abs(area(g.pts, a)) ? b : a))) < 0;
  const arms = edges(g, right, "y", ARM.long), stems = edges(g, right, "x", STEM.long);
  const taken = new Set<number>(), ys = g.pts.map((p) => p.y);
  return [
    ...search(g, arms, stems, "y", ARM, { bound: [0, m.xHeight, m.capHeight] }, taken),
    ...search(g, stems, arms, "x", STEM, { reach: [0, m.xHeight, m.capHeight, Math.min(...ys), Math.max(...ys)] }, taken),
  ];
}

type Outline = { readonly pts: readonly Point[]; readonly rings: readonly (readonly number[])[]; readonly m: Metrics };

/** A piece's end point and the way along its contour that leads away from the piece. */
type End = { readonly point: number; readonly away: 1 | -1 };
type Piece = { readonly lo: number; readonly hi: number; readonly low: End; readonly high: End; readonly ring: readonly number[]; readonly points: readonly [number, number] };
/** A straight line of the outline at `at`, from `lo` to `hi` along it, filled on its `inner` side. */
type Edge = { readonly at: number; readonly lo: number; readonly hi: number; readonly inner: 1 | -1; readonly pieces: readonly Piece[] };

/** The edges that keep `onto` constant (x: stems, y: arms), at least `long` x-heights long. */
function edges({ pts, rings, m }: Outline, right: boolean, onto: "x" | "y", long: number): Edge[] {
  const along = onto === "x" ? "y" : "x";
  // Filled to the right of the way an edge runs: +x going up a stem, -y going right along an arm.
  const hand = (onto === "x" ? 1 : -1) * (right ? 1 : -1);
  const pieces: (Piece & { readonly at: number; readonly inner: 1 | -1 })[] = [];
  for (const ring of rings) {
    ring.forEach((i, k) => {
      const j = ring[(k + 1) % ring.length]!, a = pts[i]!, b = pts[j]!;
      const run = b[along] - a[along], off = b[onto] - a[onto];
      // A straight piece between on-curve points, or a curve's handle on the line the curve leaves.
      if (Math.abs(run) < 1 || !(a.on || b.on) || Math.abs(off) > (a.on && b.on ? STEEP[onto] * Math.abs(run) : 0.5)) return;
      // A handle counts only where it carries a straight piece on, the same way (not at a curve's
      // extreme, not turning back over the piece at a cusp).
      const before = a.on ? pts[ring[(k + ring.length - 1) % ring.length]!]! : pts[ring[(k + 2) % ring.length]!]!, on = a.on ? a : b;
      const go = (on[along] - before[along]) * (a.on ? 1 : -1);
      if (!(a.on && b.on) && !(before.on && go * run > 0 && Math.abs(before[onto] - on[onto]) <= STEEP[onto] * Math.abs(go))) return;
      const rising = run > 0;
      // An end is an on-curve point: past a handle the way on starts at the handle's on-curve point.
      const atA: End = { point: a.on ? i : j, away: -1 }, atB: End = { point: b.on ? j : i, away: 1 };
      pieces.push({
        at: (a[onto] + b[onto]) / 2, lo: Math.min(a[along], b[along]), hi: Math.max(a[along], b[along]),
        inner: ((rising ? 1 : -1) * hand) as 1 | -1, low: rising ? atA : atB, high: rising ? atB : atA, ring, points: [i, j],
      });
    });
  }
  // Where two contours meet, each filling its own side of one line, the line is inside the letter.
  const seam = (p: (typeof pieces)[number]) => pieces.some((q) => q.ring !== p.ring && q.inner === -p.inner && Math.abs(q.at - p.at) <= SAME_LINE && q.lo <= p.lo + SAME_LINE && p.hi <= q.hi + SAME_LINE);
  // Pieces on one line, filled on the same side and touching, make one edge.
  const kept = pieces.filter((p) => !seam(p)).sort((p, q) => p.inner - q.inner || p.at - q.at || p.lo - q.lo);
  const lines: (typeof pieces)[] = [];
  for (const p of kept) {
    const e = lines.find((e) => e[0]!.inner === p.inner && Math.abs(e[0]!.at - p.at) <= SAME_LINE && e.some((q) => p.lo <= q.hi + 1 && q.lo <= p.hi + 1));
    if (e) e.push(p);
    else lines.push([p]);
  }
  return lines
    .map((e) => ({ at: e[0]!.at, inner: e[0]!.inner, lo: Math.min(...e.map((p) => p.lo)), hi: Math.max(...e.map((p) => p.hi)), pieces: e }))
    .filter((e) => e.hi - e.lo >= long * m.xHeight);
}

/**
 * What a serif of an edge reaches: a stem's serif the nearest of `reach` past the end, where the
 * stem ends unless an arm sits there too (a t's stem goes on past its bar); an arm on one of
 * `bound` spurs past it only a little.
 */
type Lines = { readonly reach?: readonly number[]; readonly bound?: readonly number[] };

/**
 * The serifs at the ends of `found` edges (keeping `onto`); `across` are the edges of the other
 * kind. Points in `taken` belong to a serif already; the ones found here join them.
 */
function search({ pts, rings, m }: Outline, found: readonly Edge[], across: readonly Edge[], onto: "x" | "y", size: typeof STEM, lines: Lines, taken: Set<number>): Fold[] {
  const along = onto === "x" ? "y" : "x", xh = m.xHeight, out: Fold[] = [];
  for (const { at, lo, hi, inner, pieces } of found) {
    const bound = lines.bound?.some((y) => Math.abs(y - at) <= REACH * m.upm);
    for (const low of [true, false]) {
      const piece = pieces.find((p) => (low ? p.lo === lo : p.hi === hi))!;
      const end = low ? piece.low : piece.high, endAt = pts[end.point]![along];
      const level = pts[end.point]![onto], side = (i: number) => (level - pts[i]![onto]) * inner; // past the edge's line at its end, on its outer side
      const ahead = (i: number) => (low ? endAt - pts[i]![along] : pts[i]![along] - endAt); // past the edge's end
      const own = walk(piece.ring, end, side, ahead, BACK * xh, TURN * m.upm);
      // A serif drawn as a contour of its own at the end, within reach past it and short of the
      // other end (a stem drawn in pieces is not a serif of its next piece): wholly past the line
      // and touching it, or across the whole stroke, past the edge facing the end, with no
      // straight edge of the other kind (a stroke's piece has one); its points on the line or past
      // it fold.
      const width = Math.min(...found.filter((b) => b.inner === -inner && b.lo - SAME_LINE <= endAt && endAt <= b.hi + SAME_LINE).map((b) => (b.at - at) * inner).filter((d) => d > SAME_LINE));
      const apart = rings.flatMap((ring) => {
        const a = ring.map(ahead), s = ring.map(side), run = ring.filter((i) => side(i) >= -0.5);
        if (pieces.some((p) => p.ring === ring) || Math.max(...a) < -SAME_LINE || Math.max(...a) > size.gap * xh || Math.min(...a) > SAME_LINE || -Math.min(...a) > Math.min(size.gap * xh, hi - lo - 1)) return [];
        if (!run.some((i) => side(i) > SAME_LINE)) return [];
        const touching = Math.min(...s) >= -SAME_LINE && Math.min(...s.map(Math.abs)) <= SAME_LINE;
        const crossing = -Math.min(...s) > width + SAME_LINE && !across.some((e) => e.pieces.some((p) => p.ring === ring));
        return touching || crossing ? [{ points: run, ring, stop: undefined }] : [];
      });
      for (const { points: run, ring, stop } of [...(own ? [{ ...own, ring: piece.ring }] : []), ...apart]) {
        const over = Math.max(...run.map(side)), far = Math.max(...run.map(ahead)), back = stop === undefined ? far : ahead(stop);
        if (over < size.foot[0]! * xh || over > size.foot[1]! * xh || far > size.gap * xh || far - back > BACK * xh || (bound && over > PAST * xh) || run.some((i) => taken.has(i))) continue;
        if (lines.bound && level > REACH * m.upm && Math.abs(level - over * inner) <= REACH * m.upm) continue;
        if (lines.reach) {
          const line = Math.min(...lines.reach.map((y) => (low ? endAt - y : y - endAt)).filter((d) => d >= 0));
          if (line > size.gap * xh || Math.min(Math.abs(far - line), Math.abs(back - line)) > REACH * m.upm) continue;
          const y = low ? endAt - line : endAt + line;
          const goesOn = piece.ring.some((i) => side(i) < 0 && side(i) >= -size.foot[1]! * xh && ahead(i) > line + size.foot[0]! * xh);
          const bar = across.some((b) => Math.abs(b.at - y) <= REACH * m.upm && Math.max(b.lo - at, at - b.hi) <= size.foot[1]! * xh && b.pieces.every((p) => !p.points.some((i) => run.includes(i))));
          if (goesOn && bar) continue;
        }
        run.forEach((i) => taken.add(i));
        out.push({ points: run, edge: end.point, onto, inner, beyond: low ? -1 : 1, after: waysOut(ring, run) });
      }
    }
  }
  return out;
}

/**
 * The points past an edge's end on its outer side, walking its contour away from the edge: a
 * serif when the walk comes back to the edge's line and, out to its farthest point, only moves on
 * past the end (within `slack`; a hook turns back first). Points level with the end count (a
 * bracket's handle), and the walk may first cross back over the stroke: a spur drawn as a wedge,
 * whose way back folds onto the line too, or it would cut a sliver out of the stroke. Past the
 * end a wedge dips no deeper than how far on the walk comes back over the line (a hole between two
 * strokes, as in a looped tail, is deeper than wide). The stop is where it comes back.
 */
function walk(ring: readonly number[], end: End, side: (i: number) => number, ahead: (i: number) => number, back: number, slack: number): { points: number[]; stop: number } | null {
  const run: number[] = [], wedge: number[] = [];
  let k = ring.indexOf(end.point);
  for (let n = 1; n < ring.length; n++) {
    k = (k + end.away + ring.length) % ring.length;
    const i = ring[k]!, s = side(i), a = ahead(i);
    if (a > -1 && s > (a > 0 ? -0.5 : 0.5)) run.push(i);
    else if (!run.length && s < 0 && -s <= back && -a <= back) wedge.push(i);
    else if (!run.length || s > 0.5 || !outward(run.map(ahead), slack)) return null;
    else if (wedge.some((w) => ahead(w) > 0 && -side(w) > ahead(run[0]!))) return null;
    else return { points: [...wedge, ...run], stop: i };
  }
  return null;
}

/** The ways a contour leaves `run`: from each end of each stretch of it, on round the contour. */
function waysOut(ring: readonly number[], run: readonly number[]): number[][] {
  const inRun = new Set(run), n = ring.length, at = (k: number) => ring[(((k % n) + n) % n)]!;
  return ring.flatMap((i, k) => ([1, -1] as const).filter((d) => inRun.has(i) && !inRun.has(at(k + d))).map((d) => Array.from({ length: n - 1 }, (_, m) => at(k + d * (m + 1)))));
}

/** Whether `xs` never falls more than `slack` below the most so far before it nears its largest. */
function outward(xs: readonly number[], slack: number): boolean {
  const top = Math.max(...xs);
  let most = -Infinity;
  for (const x of xs) {
    if (most >= top - slack) return true;
    most = Math.max(most, x);
    if (x < most - slack) return false;
  }
  return true;
}

function area(pts: readonly Point[], ring: readonly number[]): number {
  return ring.reduce((sum, i, k) => {
    const a = pts[ring[(k + ring.length - 1) % ring.length]!]!, b = pts[i]!;
    return sum + a.x * b.y - b.x * a.y;
  }, 0) / 2;
}
