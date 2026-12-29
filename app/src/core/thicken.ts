/**
 * A Weight axis for a font drawn at one weight. Every edge moves along its own direction out of
 * the ink (lighter: into it), strokes growing as much per step as the catalog's own families do
 * from Regular to Bold. Letters keep their heights: what a level stroke gains it gains inward.
 *
 * How much an edge moves differs by its direction: a level stroke grows less than an upright one,
 * by the share its thickness has of an upright's, so a thin serif stays thin beside a heavy stem.
 * White inside a letter gives up a set share of its width at most, so an e keeps its eye; ink a
 * lighter weight takes from leaves a set share of each stroke. Points stay as many as they were,
 * so the axis is one set of moves on each side and the browser draws every weight between.
 *
 * Room: a letter grows wider by a share of the stem's growth that rises with its number of stems,
 * the rest comes out of its side bearings, as in families drawn by hand (measured on the
 * catalog's eighteen). In a font of one width nothing grows but the ink.
 */
import { drawnWeight, type Axis } from "./axis";
import { glyphMap } from "./cmap";
import { toGlyph } from "./cut";
import { glyphData, outline, rings, segments, type Glyph } from "./glyf";
import { sharedPeaks, writeGvar, type Written } from "./gvar";
import { widenGdef } from "./layout";
import { STRAIGHT, advanceOffset, fvarTags, grown, lsbOffset, sideSpan, withNewAxes, writeGlyphs } from "./newaxes";
import { united } from "./planar";
import { inkRuns, area, inkSide, onOutline, polygons, type Poly } from "./polygons";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple, plainOffset, pointCount, readSource, type Part } from "./transform";
import { readTuples } from "./variation";

const STEP = 0.0021; // of a Regular's stem, for each unit of weight: a Bold's stem is 1.63 times a Regular's
const STEM_MOST = 0.1; // of the em: strokes already heavier grow no faster than ones this thick
const LEVEL = 0.85, LEVEL_BEND = 1.5; // a level stroke's growth beside an upright's: LEVEL × (its thickness / the upright's) ^ LEVEL_BEND
const ROOM = 0.3, ROOM_EACH = 0.1; // of the stem's growth, a letter's width: a base and one more share for each stem across it
const WHITE_KEPT = 0.42, GAP_KEPT = 0.5; // of the white between level strokes, and between upright ones, at least
const INK_KEPT = 0.4; // of a stroke, at least
const MITER = 2, NOTCH = 6; // how far past the edge's move the point of a sharp corner may go, and that of white between two strokes
const STRAIGHT_ON = 0.35; // the sine of a turn small enough for two edges to be one curve
const ROWS = 16; // heights a letter's gaps are looked at
const EVEN = 0.75; // a gap this much as wide a row further is one between two strokes, not a notch that closes
const SLANT_KEPT = 0.3, SLANT_LEAST = 0.45, SLANT_MOST = 0.85; // N, M and W: the white beside a slanted stroke that is kept, and how much of an upright's growth that stroke takes
const BEARING_KEPT = 0.25; // of a side bearing in a font of one width, at least
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const XY_VALUES = 2, SCALED_OFFSET = 0x800;

/** What the font's own strokes say: its x-height and capital height, and its strokes at Regular, upright and level. */
type Build = { readonly weight: number; readonly xHeight: number; readonly capital: number; readonly stem: number; readonly level: number; readonly fixed: boolean; readonly lean: number };
/** How far edges move for one end of the axis (positive: out), and the letter's width by its number of stems. */
type Move = { readonly x: number; readonly y: number };

/** The Weight axis Fontbend can give the font, from its named weight; null when the font has one or no Latin letter to measure. */
export function weightAxis(font: Uint8Array): Axis | null {
  const tables = readTables(font), fvar = tables.get("fvar");
  if (fvar && fvarTags(fvar).includes("wght")) return null;
  const b = build(tables);
  return b && drawnWeight(b.weight);
}

function build(tables: Map<string, Uint8Array>): Build | null {
  const cmap = glyphMap(tables.get("cmap")!), em = view(tables.get("head")!).getUint16(18);
  const drawn = (c: string) => { const g = cmap.get(c.codePointAt(0)!); return g === undefined ? null : outline(tables, g); };
  const top = (c: string) => { const o = drawn(c); return o?.points.length ? Math.max(...o.points.map((p) => p.y)) : null; };
  const xHeight = top("x") ?? top("z") ?? top("n"), capital = top("H") ?? top("I") ?? top("E") ?? xHeight;
  if (!xHeight || !capital) return null;
  // The thinnest stroke the lines at those shares of the letter cross.
  const across = (c: string, shares: readonly number[], by: "x" | "y") => {
    const o = drawn(c);
    if (!o?.points.length) return null;
    const polys = polygons(o), box = bounds(polys);
    const runs = shares.flatMap((share) => inkRuns(polys, by === "y" ? box.y0 + share * (box.y1 - box.y0) : box.x0 + share * (box.x1 - box.x0), by));
    return runs.length ? Math.min(...runs.map(([a, b]) => b - a)) : null;
  };
  const middle = (all: readonly number[]) => (all.length ? [...all].sort((a, b) => a - b)[all.length >> 1]! : null);
  const strokes = (all: string, shares: readonly number[], by: "x" | "y") => [...all].map((c) => across(c, shares, by)).filter((n) => n !== null);
  // The frames an alphabet shows for letters still to draw are far thinner than those drawn.
  // Three heights, as one alone may run along a bar.
  const every = strokes(LETTERS, [0.2, 0.3, 0.6], "y"), thick = Math.max(0, ...every) / 3, inked = (w: number) => w > thick;
  const stem = middle(strokes("lniHI", [0.3], "y").filter(inked)) ?? middle(every.filter(inked));
  if (!stem) return null;
  const level = middle(strokes("Hoze", [0.5], "x").filter((w) => w > thick / 4)) ?? stem;
  const os2 = tables.get("OS/2"), named = os2 ? view(os2).getUint16(4) : 400, weight = named >= 100 && named <= 900 ? named : 400;
  const hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), wide = (c: string) => { const g = cmap.get(c.codePointAt(0)!); return g === undefined ? null : hmtx.getUint16(advanceOffset(hhea, g)); };
  const post = tables.get("post"), angle = post ? view(post).getInt32(4) / 65536 : 0;
  const widths = [..."ilmMW1"].map(wide).filter((n) => n !== null);
  const regular = stem / (1 + STEP * (weight - 400));
  return { weight, xHeight, capital, stem: Math.min(regular, STEM_MOST * em), level: Math.min(1, level / stem), fixed: widths.length > 3 && new Set(widths).size === 1, lean: Math.abs(angle) < 45 ? Math.tan((-angle * Math.PI) / 180) : 0 };
}

/** The font with a Weight axis, or as it is when it has one or none can be made. */
export function thicken(font: Uint8Array): Uint8Array {
  const axis = weightAxis(font);
  if (!axis) return font;
  const tables = apart(readTables(font)), b = build(tables)!;
  const hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), gvar = tables.get("gvar")!, fvar = tables.get("fvar")!;
  const old = view(fvar).getUint16(8), total = old + 1, count = view(tables.get("maxp")!).getUint16(4);
  const out = withNewAxes(tables, [axis], [STRAIGHT]);
  const ends = ([[1, axis.max], [-1, axis.min]] as const).filter(([, end]) => end !== axis.default).map(([sign, end]) => {
    const by = (b.stem * STEP * (end - axis.default)) / 2;
    const move: Move = { x: by, y: by * LEVEL * b.level ** LEVEL_BEND };
    return { sign, shape: shaper(tables, b, move) };
  });
  const glyphs = Array.from({ length: count }, (_, g): Written[] => {
    const source = readSource(glyphData(tables, g)), n = pointCount(source);
    const kept = readTuples(gvar, g, n + 4).map((t) => ({ ...t, peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total) }));
    return [...kept, ...ends.flatMap(({ sign, shape }) => {
      const s = shape(g);
      if (!s) return [];
      const dx = [...s.dx, 0, s.width, 0, 0], dy = [...s.dy, 0, 0, 0, 0];
      return dx.some((v) => v) || dy.some((v) => v) ? [{ peak: grown([], total, old, sideSpan(sign)[1]), start: null, end: null, points: null, dx, dy }] : [];
    })];
  });
  out.set("gvar", writeGvar(total, sharedPeaks(gvar).map((p) => grown(p, total)), glyphs));
  const gdef = tables.get("GDEF");
  if (gdef) out.set("GDEF", widenGdef(gdef, 1));
  return writeFont(font, out);

  /** The advance and side bearings a glyph has at the default. */
  function shaper(t: Map<string, Uint8Array>, made: Build, move: Move) {
    const cache = new Map<number, Shape | null>();
    const shape = (g: number, depth = 0): Shape | null => {
      if (cache.has(g)) return cache.get(g)!;
      const data = glyphData(t, g), source = readSource(data);
      let s: Shape | null = null;
      if (source.kind === "simple") {
        const advance = hmtx.getUint16(advanceOffset(hhea, g)), left = view(data!).getInt16(2) - hmtx.getInt16(lsbOffset(hhea, g));
        s = drawn(source.glyph, made, move, { left, right: left + advance });
      } else if (source.kind === "composite" && depth < 8) s = placed(t, source.parts, (part) => shape(part, depth + 1));
      cache.set(g, s);
      return s;
    };
    return shape;
  }
}

/**
 * The font with letters drawn of overlapping strokes as one edge each, so an edge between two strokes does not
 * move as if it were the letter's. A letter other axes move stays: its points answer to theirs.
 */
function apart(tables: Map<string, Uint8Array>): Map<string, Uint8Array> {
  const hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), replaced = new Map<number, { data: Uint8Array; lsb: number }>();
  const sources = Array.from({ length: view(tables.get("maxp")!).getUint16(4) }, (_, g) => readSource(glyphData(tables, g)));
  // A part placed by one of its points would lose it.
  if (sources.some((s) => s.kind === "composite" && s.parts.some((p) => !(p.flags & XY_VALUES)))) return tables;
  sources.forEach((s, g) => {
    if (s.kind !== "simple" || !strokesMeet(s.glyph) || readTuples(tables.get("gvar")!, g, s.glyph.points.length + 4).length) return;
    const clean = united(segments(s.glyph)), drawn = clean && toGlyph(clean);
    if (!drawn?.points.length) return;
    const data = encodeSimple(drawn, false), left = view(glyphData(tables, g)!).getInt16(2) - hmtx.getInt16(lsbOffset(hhea, g));
    replaced.set(g, { data, lsb: view(data).getInt16(2) - left });
  });
  if (!replaced.size) return tables;
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  return out;
}

/** Whether two contours that run the same way round reach into each other's boxes, as strokes drawn over each other do. */
function strokesMeet(glyph: Glyph): boolean {
  if (glyph.ends.length < 2) return false;
  const polys = polygons(glyph).filter((p) => p.length > 2), boxes = polys.map((p) => bounds([p])), ways = polys.map((p) => Math.sign(area(p)));
  return boxes.some((a, i) => boxes.some((b, k) => k > i && ways[i] === ways[k] && a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1));
}

/** Moves of a glyph's points (a composite's parts), and how much wider it is. `shift`: how far the middle of its ink went. */
type Shape = { readonly dx: readonly number[]; readonly dy: readonly number[]; readonly width: number; readonly shift: number };

/**
 * A composite's parts after their glyphs changed: a part beside the others goes along by what the
 * ones before it gained, and one over or under another (an accent) stays at its middle.
 */
function placed(tables: Map<string, Uint8Array>, parts: readonly Part[], shape: (gid: number) => Shape | null): Shape {
  const boxes = parts.map((p) => { const o = outline(tables, p.gid); return o?.points.length ? bounds(polygons(o)) : null; });
  const at = parts.map((p, i) => {
    const b = boxes[i], [ox] = p.flags & XY_VALUES ? plainOffset(p, p.dx, p.dy) : [0];
    if (!b) return null;
    const xs = [p.m[0] * b.x0, p.m[0] * b.x1, p.m[0] * b.x0 + p.m[2] * b.y1, p.m[0] * b.x1 + p.m[2] * b.y1];
    return { x0: ox + Math.min(...xs), x1: ox + Math.max(...xs) };
  });
  // The parts that carry the word along: each begins past the middle of those before it.
  const order = parts.map((_, i) => i).filter((i) => at[i]).sort((a, b) => at[a]!.x0 - at[b]!.x0);
  const bearing: { i: number; before: number }[] = [];
  for (const i of order) {
    const under = bearing.find(({ i: k }) => Math.min(at[k]!.x1, at[i]!.x1) - Math.max(at[k]!.x0, at[i]!.x0) > 0.3 * Math.min(at[k]!.x1 - at[k]!.x0, at[i]!.x1 - at[i]!.x0));
    if (under) {
      // The wider letter carries: an accent wider than its i still sits on it, so the part drawn first wins.
      if (i < under.i) under.i = i;
      continue;
    }
    bearing.push({ i, before: 0 });
  }
  let gained = 0;
  for (const c of bearing) { c.before = gained; gained += shape(parts[c.i]!.gid)?.width ?? 0; }
  const dx = parts.map(() => 0);
  parts.forEach((p, i) => {
    if (!at[i] || !(p.flags & XY_VALUES)) return;
    const own = bearing.find((c) => c.i === i), s = shape(p.gid);
    if (own) { dx[i] = own.before; return; }
    const mid = (at[i]!.x0 + at[i]!.x1) / 2;
    const near = bearing.reduce((a, c) => (gap(at[c.i]!, mid) < gap(at[a.i]!, mid) ? c : a));
    dx[i] = near.before + (shape(parts[near.i]!.gid)?.shift ?? 0) - p.m[0] * (s?.shift ?? 0);
  });
  const width = bearing.length ? gained : 0;
  return { dx: parts.map((p, i) => Math.round(p.flags & SCALED_OFFSET && p.m[0] ? dx[i]! / p.m[0] : dx[i]!)), dy: parts.map(() => 0), width, shift: bearing.length ? bearing[0]!.before + (shape(parts[bearing[0]!.i]!.gid)?.shift ?? 0) : 0 };
}
const gap = (b: { x0: number; x1: number }, x: number) => Math.max(b.x0 - x, x - b.x1, 0);

type Box = { readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number };
function bounds(polys: readonly Poly[]): Box {
  const xs = polys.flatMap((p) => p.map((q) => q.x)), ys = polys.flatMap((p) => p.map((q) => q.y));
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** A glyph of its own outline at one end of the axis. */
function drawn(glyph: Glyph, made: Build, move: Move, frame: { readonly left: number; readonly right: number }, least = 0, was?: Sign): Shape | null {
  const upright = made.lean ? { points: glyph.points.map((p) => ({ ...p, x: p.x - made.lean * p.y })), ends: glyph.ends } : glyph;
  const polys = polygons(upright);
  if (!polys.some((p) => Math.abs(area(p)) > 1)) return null;
  const box = bounds(polys), wide = box.x1 - box.x0, high = box.y1 - box.y0;
  if (!(wide > 0 && high > 0)) return null;
  const side = inkSide(polys), sign = was === undefined ? small(polys, box, made) : was, x = sign === "dash" ? 0.02 * move.y : move.x;
  const rows = Array.from({ length: ROWS - 1 }, (_, k) => inkRuns(polys, box.y0 + ((k + 1) / ROWS) * high + 0.1, "y"));
  const stems = Math.max(1, rows.map((r) => r.length).sort((a, b) => a - b)[rows.length >> 1]!);
  // A dot grows as much every way and stays on its line, a dash grows thicker and stays as long; a letter keeps its height.
  const heights = !sign ? keepHeights(inkRuns(polys, box.x0 + wide / 2, "x"), box, made, move.y) : { knots: [], by: sign === "dash" ? move.y : x };
  const y = heights.by;
  const gaps = keepGaps(rows, x);
  const pts = upright.points, to = pts.map((p) => ({ x: p.x, y: p.y }));
  // Where three strokes or more stand side by side, a slanted one grows less than the uprights, as the white beside it has no more to give.
  const middle = rows[rows.length >> 1]!, white = middle.slice(1).map(([a], k) => a - middle[k]![1]).sort((a, b) => a - b);
  const slanted = x > 0 && white.length > 1 ? Math.min(SLANT_MOST, Math.max(SLANT_LEAST, ((1 - SLANT_KEPT) * white[white.length >> 1]!) / x - 1)) : 1;
  const met = rings(glyph).flatMap((ring, c) => offset(pts, ring, side, x, y, slanted, polys, c, to, least));
  const dx = pts.map((p) => at(gaps.knots, p.x)), dy = pts.map((p) => at(heights.knots, p.y));
  // Points that came to meet go on together.
  for (const ids of met) for (const moves of [dx, dy]) { const mean = ids.reduce((n, i) => n + moves[i]!, 0) / ids.length; for (const i of ids) moves[i] = mean; }
  to.forEach((p, i) => { p.x += dx[i]!; p.y += dy[i]!; });
  if (sign === "dot" && (Math.abs(box.y0) <= 0.05 * made.capital || box.y0 > 0.7 * made.xHeight)) {
    const up = Math.min(...pts.map((p) => p.y)) - Math.min(...to.map((p) => p.y));
    for (const p of to) p.y += up;
  }
  const advance = frame.right - frame.left, extra = gaps.knots.at(-1)?.[1] ?? 0;
  const width = made.fixed || !(advance > 0) ? 0 : Math.round(2 * x * (ROOM + ROOM_EACH * stems) + extra);
  if (made.fixed && x > 0 && advance > 0) keepInside(to, box, frame);
  const shift = made.fixed || !(advance > 0) ? 0 : (width - extra) / 2;
  if (made.lean) to.forEach((p) => { p.x += made.lean * p.y; });
  return { dx: to.map((p, i) => Math.round(p.x + shift - glyph.points[i]!.x)), dy: to.map((p, i) => Math.round(p.y - pts[i]!.y)), width, shift: made.fixed ? 0 : width / 2 };
}

/** Moves of the points of a letter whose edges go out of its ink by `by` (into it: negative), in a font measured as `made`; no stroke gets thinner than `least`. `sign`: what `signOf` said of it before it moved. */
export const reweighed = (glyph: Glyph, made: Omit<Build, "weight">, by: number, frame: { readonly left: number; readonly right: number }, least = 0, sign?: Sign): Pick<Shape, "dx" | "dy" | "width"> | null =>
  drawn(glyph, { ...made, weight: 0 }, { x: by, y: by * LEVEL * made.level ** LEVEL_BEND }, frame, least, sign);

/** The same along x only, for a letter in a cell of one width whose level strokes stay as they are. */
export const rewidened = (glyph: Glyph, made: Omit<Build, "weight" | "fixed">, by: number, frame: { readonly left: number; readonly right: number }): readonly number[] | null =>
  drawn(glyph, { ...made, fixed: true, weight: 0 }, { x: by, y: 0 }, frame)?.dx ?? null;

/** Whether a glyph is a dot, or dots side by side, or a dash below the height accents stand at: far lower than the letters, and as wide as high or wider. */
function small(polys: readonly Poly[], box: Box, made: Omit<Build, "weight">): Sign {
  const high = box.y1 - box.y0, near = 0.05 * made.capital;
  const each = polys.map((p) => bounds([p]));
  if (high > 0.35 * made.xHeight || each.some((b) => b.x1 - b.x0 < 0.8 * high || Math.abs(b.y0 - box.y0) > near || Math.abs(b.y1 - box.y1) > near)) return null;
  if (each.every((b) => b.x1 - b.x0 <= 1.5 * high)) return "dot";
  return each.length === 1 && box.y0 <= 0.7 * made.xHeight ? "dash" : null;
}

export type Sign = "dot" | "dash" | null;
/** What `small` says of a whole glyph, for a letter that grows step by step: a dot stays one however large it gets. */
export function signOf(glyph: Glyph, made: Omit<Build, "weight">): Sign {
  const polys = polygons(glyph);
  return polys.length ? small(polys, bounds(polys), made) : null;
}

/** How far places move, by where they are: even between two knots, as at the end knot past the ends. */
type Knots = readonly (readonly [place: number, move: number])[];
function at(knots: Knots, v: number): number {
  if (!knots.length) return 0;
  const i = knots.findIndex(([k]) => k >= v);
  if (i <= 0) return i < 0 ? knots.at(-1)![1] : knots[0]![1];
  const [a, m] = knots[i - 1]!, [b, n] = knots[i]!;
  return b === a ? n : m + ((n - m) * (v - a)) / (b - a);
}

/**
 * How far heights move so the letter stays as tall once its edges moved by `by`: its foot, baseline,
 * x-height and top hold still, and the white between the level strokes of its middle gives up what they
 * gain, each stretch by its size. Less than `by` where the white would lose more than its share.
 */
function keepHeights(runs: readonly (readonly [number, number])[], box: Box, made: Build, by: number): { knots: Knots; by: number } {
  // Marks keep their distance to the letter: one over it grows up, one under it down.
  if (box.y0 > 0.7 * made.xHeight) return { knots: runs.length ? outward(runs, by) : [[0, by]], by };
  if (box.y1 < 0.15 * made.xHeight) return { knots: runs.length ? outward(runs.map(([a, b]) => [-b, -a] as const).reverse(), by).map(([a, m]) => [-a, -m] as const).reverse() : [[0, -by]], by };
  const near = 0.05 * made.capital, is = (a: number, b: number) => Math.abs(a - b) <= near;
  type Edge = { at: number; top: boolean; held: boolean };
  const edges: Edge[] = runs.flatMap(([a, b]) => [
    { at: a, top: false, held: is(a, box.y0) || is(a, 0) },
    { at: b, top: true, held: is(b, box.y1) || is(b, made.xHeight) || is(b, made.capital) },
  ]);
  if (!edges.some((e) => e.held && !e.top && is(e.at, box.y0))) edges.unshift({ at: box.y0 < -near && !edges.some((e) => e.at < 0) ? 0 : box.y0, top: false, held: true });
  if (!edges.some((e) => e.held && e.top && is(e.at, box.y1))) edges.push({ at: box.y1, top: true, held: true });
  // A held foot or top beside the strokes bounds white, not ink.
  const inkAfter = (k: number) => runs.some(([a, b]) => a === edges[k]!.at && b === edges[k + 1]?.at);
  const held = edges.flatMap((e, k) => (e.held ? [k] : []));
  const spans = held.slice(1).map((to, i) => {
    const from = held[i]!;
    let white = 0, strokes = 0;
    for (let k = from; k < to; k++) if (inkAfter(k)) strokes++; else white += edges[k + 1]!.at - edges[k]!.at;
    return { from, to, white, strokes };
  });
  for (const s of spans) if (s.strokes && s.white > 0 && by > 0) by = Math.min(by, ((1 - WHITE_KEPT) * s.white) / (2 * s.strokes));
  const knots: [number, number][] = [];
  const put = (e: Edge, target: number) => { knots.push([e.at, target - (e.at + (e.top ? by : -by))]); };
  put(edges[held[0]!]!, edges[held[0]!]!.at);
  for (const s of spans) {
    const share = s.white > 0 ? (s.white - 2 * by * s.strokes) / s.white : 1;
    let target = edges[s.from]!.at;
    for (let k = s.from; k < s.to; k++) {
      const size = edges[k + 1]!.at - edges[k]!.at;
      target += inkAfter(k) ? size + 2 * by : size * share;
      put(edges[k + 1]!, k + 1 === s.to ? edges[s.to]!.at : target);
    }
  }
  return { knots: knots.sort((a, b) => a[0] - b[0]), by };
}

/** How far up places go so the first stroke's foot holds still and each white over it keeps its share. */
function outward(runs: readonly (readonly [number, number])[], by: number): Knots {
  let shift = by;
  return runs.flatMap(([a, b], k): [number, number][] => {
    if (k) shift += Math.max(0, 2 * by - (1 - GAP_KEPT) * (a - runs[k - 1]![1]));
    return [[a, shift], [b, shift]];
  });
}

/**
 * How far to the right places go so each gap between two strokes keeps its share of white once edges moved by `by`.
 * The tightest gap counts where several lie over each other.
 */
function keepGaps(rows: readonly (readonly (readonly [number, number])[])[], by: number): { knots: Knots } {
  if (by <= 0) return { knots: [] };
  const white = rows.map((runs) => runs.slice(1).map(([a], k) => ({ from: runs[k]![1], to: a })));
  const even = (g: { from: number; to: number }, row: number) => (white[row] ?? []).some((h) => h.from < g.to && g.from < h.to && Math.min(h.to - h.from, g.to - g.from) > EVEN * Math.max(h.to - h.from, g.to - g.from));
  const tight = white.flatMap((row, k) => row.filter((g) => even(g, k - 1) && even(g, k + 1)).map((g) => ({ ...g, need: 2 * by - (1 - GAP_KEPT) * (g.to - g.from) })))
    .filter((g) => g.need > 0).sort((g, h) => h.need - g.need);
  const kept: typeof tight = [];
  for (const g of tight) if (!kept.some((h) => h.from < g.to && g.from < h.to)) kept.push(g);
  let shift = 0;
  return { knots: kept.sort((g, h) => g.from - h.from).flatMap((g): [number, number][] => [[g.from, shift], [g.to, (shift += g.need)]]) };
}

/** In a font of one width the ink stays off the edges of its box: past a share of its side bearings the letter is drawn in. */
function keepInside(to: { x: number; y: number }[], box: Box, frame: { readonly left: number; readonly right: number }): void {
  const x0 = Math.min(...to.map((p) => p.x)), x1 = Math.max(...to.map((p) => p.x));
  const from = Math.max(x0, frame.left + BEARING_KEPT * (box.x0 - frame.left)), until = Math.min(x1, frame.right - BEARING_KEPT * (frame.right - box.x1));
  if (box.x0 < frame.left || box.x1 > frame.right || (from === x0 && until === x1)) return;
  const s = (until - from) / (x1 - x0);
  for (const p of to) p.x = from + (p.x - x0) * s;
}

/**
 * Moves one contour's points by (x, y) along the way out of its ink; `side`: the side of its way the ink lies on.
 * Every edge goes along its own direction, a straight slanted one by `slanted` of the way, and one whose neighbors
 * close over it is gone: its two points meet and run on where those neighbors cross. Returns the groups of points that met.
 */
function offset(pts: Glyph["points"], ring: readonly number[], side: 1 | -1, x: number, y: number, slanted: number, polys: readonly Poly[], contour: number, to: { x: number; y: number }[], least: number): number[][] {
  // A point on top of the next one goes with it.
  const own: number[][] = [], on = (i: number, k: number) => pts[i]!.x === pts[k]!.x && pts[i]!.y === pts[k]!.y;
  ring.forEach((i) => {
    const last = own.at(-1);
    if (last && on(last[0]!, i)) last.push(i); else own.push([i]);
  });
  if (own.length > 1 && on(own[0]![0]!, own.at(-1)![0]!)) own[0]!.push(...own.pop()!);
  if (own.length < 3) return [];
  const X = Math.abs(x), Y = Math.max(Math.abs(y), X * 0.02), way = Math.sign(x) || 1;
  if (!X) return [];
  // In a space where the move is one unit every way. An edge belongs to the corner it starts at.
  type Corner = { ids: number[]; x: number; y: number; vx: number; vy: number; since: number; ux: number; uy: number; pace: number; most: number; prev: Corner; next: Corner };
  const corners = own.map((ids) => ({ ids, x: pts[ids[0]!]!.x / X, y: pts[ids[0]!]!.y / Y, vx: 0, vy: 0, since: 0, ux: 0, uy: 0, pace: 1, most: Infinity })) as Corner[];
  corners.forEach((c, k) => {
    c.next = corners[(k + 1) % corners.length]!; c.prev = corners[(k + corners.length - 1) % corners.length]!;
    const dx = c.next.x - c.x, dy = c.next.y - c.y, l = Math.hypot(dx, dy);
    c.ux = dx / l; c.uy = dy / l;
    const a = pts[c.ids.at(-1)!]!, b = pts[c.next.ids[0]!]!, wide = Math.abs(b.x - a.x), high = Math.abs(b.y - a.y);
    if (a.on && b.on && high > 4 * X && wide > 0.1 * high && wide < 2 * high) c.pace = slanted;
  });
  // Out of the ink is right of the way when ink lies left. A corner runs so that both its edges keep pace, to a limit where they meet sharply.
  const aim = (c: Corner) => {
    const p = { x: side * c.prev.uy, y: -side * c.prev.ux }, q = { x: side * c.uy, y: -side * c.ux }, bend = p.x * q.y - p.y * q.x;
    let mx = p.x + q.x, my = p.y + q.y;
    const l = Math.hypot(mx, my), pace = (c.prev.pace + c.pace) / 2;
    if (l < 1e-6) { mx = p.x * pace; my = p.y * pace; }
    else if (c.prev.pace === c.pace || Math.abs(bend) < STRAIGHT_ON) { const m = (pace * l) / (1 + p.x * q.x + p.y * q.y) / l; mx *= m; my *= m; }
    else { mx = (c.prev.pace * q.y - c.pace * p.y) / bend; my = (c.pace * p.x - c.prev.pace * q.x) / bend; }
    const far = Math.hypot(mx, my), most = Math.min(side * bend > 0 ? MITER : NOTCH, c.most);
    if (far > most) { mx *= most / far; my *= most / far; }
    c.vx = way * mx; c.vy = way * my;
  };
  for (const c of corners) aim(c);
  const thinner = (depth: number) => Math.max(0, Math.min(1 - INK_KEPT, 1 - least / depth) / 2) * depth;
  // Lighter: an end hidden in another stroke stays there, so the two do not part, and a stroke thinner here than elsewhere gives up its share only.
  if (x < 0) for (const c of corners) {
    const p = pts[c.ids[0]!]!, length = Math.hypot(c.vx * X, c.vy * Y), pace = Math.hypot(c.vx, c.vy);
    if (!length) continue;
    const most = onOutline(polys, contour, p, 1) ? thinner(inkDepth(polys, p, { x: (c.vx * X) / length, y: (c.vy * Y) / length })) : 0;
    if (most < length) { c.most = (pace * most) / length; c.vx *= most / length; c.vy *= most / length; }
  }
  let first = corners[0]!, count = corners.length, now = 0;
  const place = (c: Corner, t: number) => ({ x: c.x + (t - c.since) * c.vx, y: c.y + (t - c.since) * c.vy });
  /** When an edge closes; never when it grows or stays. */
  const closes = (c: Corner) => {
    const a = place(c, now), b = place(c.next, now), left = (b.x - a.x) * c.ux + (b.y - a.y) * c.uy, rate = (c.next.vx - c.vx) * c.ux + (c.next.vy - c.vy) * c.uy;
    return rate < -1e-9 ? now + Math.max(0, left) / -rate : Infinity;
  };
  while (count > 3) {
    let soon = 1, gone: Corner | null = null, c = first;
    do { const t = closes(c); if (t < soon) { soon = t; gone = c; } c = c.next; } while (c !== first);
    if (!gone) break;
    const a = place(gone, soon), b = place(gone.next, soon), after = gone.next;
    now = soon;
    Object.assign(after, { ids: [...gone.ids, ...after.ids], x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, since: now, most: Math.min(gone.most, after.most), prev: gone.prev });
    gone.prev.next = after;
    if (first === gone) first = after;
    count--;
    aim(after);
  }
  const met: number[][] = [];
  let c = first;
  do {
    const p = place(c, 1);
    for (const i of c.ids) { to[i]!.x = p.x * X; to[i]!.y = p.y * Y; }
    if (c.ids.length > 1) met.push(c.ids);
    c = c.next;
  } while (c !== first);
  return met;
}

/** How far ink runs from a point of the outline along `d`, through strokes that overlap. */
function inkDepth(polys: readonly Poly[], p: { readonly x: number; readonly y: number }, d: { readonly x: number; readonly y: number }): number {
  const cuts: [number, number][] = [];
  for (const poly of polys) for (let k = 0; k < poly.length; k++) {
    const a = poly[(k + poly.length - 1) % poly.length]!, b = poly[k]!;
    const sa = (a.x - p.x) * d.y - (a.y - p.y) * d.x, sb = (b.x - p.x) * d.y - (b.y - p.y) * d.x;
    if (sa <= 0 === sb <= 0) continue;
    const t = sa / (sa - sb), along = (a.x + t * (b.x - a.x) - p.x) * d.x + (a.y + t * (b.y - a.y) - p.y) * d.y;
    if (along > 0.5) cuts.push([along, sb > sa ? 1 : -1]);
  }
  // From the far side, where there is no ink, back to the point: the last place ink ended is this stretch's end.
  cuts.sort((a, b) => b[0] - a[0]);
  let turns = 0, end = Infinity;
  for (const [along, way] of cuts) { if (turns === 0) end = along; turns += way; }
  return cuts.length ? end : Infinity;
}
