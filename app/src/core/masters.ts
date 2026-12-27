/**
 * A new axis that draws what a function does to a glyph, for functions that are not linear
 * (rounding corners, adding or folding serifs): at every master of the font, the default and each
 * tuple's peak, the axis end is the function's outline of that master. Between masters the font
 * interpolates, as it does on its own axes. Only simple glyphs are drawn; composites follow their
 * parts, and advances, anchors and kerning stay as they are.
 *
 * There, the axis end adds the new axis's tuples to the old outline: one on the default, which
 * applies everywhere, and one on each old tuple's region times the new axis. They are solved the
 * way a font's masters are: the default first, then each tuple once every tuple whose region
 * holds its peak is known, taking what is still missing at its peak. Each is rounded before the
 * next one counts it, so no master misses by more than half a unit.
 */
import { glyphData, type Glyph } from "./glyf";
import { sharedPeaks, writeGvar, type Written } from "./gvar";
import { widenGdef } from "./layout";
import { STRAIGHT, advanceOffset, grown, lsbOffset, sideSpan, withNewAxes, type NewAxis } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { pointCount, readSource } from "./transform";
import { deltasFor, readTuples, scalar, type Tuple } from "./variation";

/** Where a glyph's origin and advance lie along x, at a master. */
export type Frame = { readonly left: number; readonly right: number };

/** What the axis end draws: a new place for each point of an outline, in its frame. `coords`: the master's, empty for the default. */
export type Drawing = (outline: Glyph, frame: Frame, coords?: readonly number[]) => readonly { readonly x: number; readonly y: number }[];

/** One end of a new axis: its index among the font's axes with it, their count, and the side. */
export type AxisEnd = { readonly axis: number; readonly total: number; readonly sign: 1 | -1 };

/** What one end of the axis draws in a simple glyph, chosen from its default outline; null leaves it as it is. */
export type Plan = (gid: number, glyph: Glyph, sign: 1 | -1) => Drawing | null;

function fail(why: string): never {
  throw new Error(`masters: ${why}`);
}

/** The font with `axis` added, each end drawing what `plan` gives. */
export function drawAxis(input: Uint8Array, axis: NewAxis, plan: Plan): Uint8Array {
  const tables = readTables(input);
  const need = (tag: string) => tables.get(tag) ?? fail(`no ${tag} table`);
  const fvar = need("fvar"), gvar = need("gvar"), maxp = need("maxp"), hhea = need("hhea"), hmtx = view(need("hmtx"));
  const out = withNewAxes(tables, [axis], [STRAIGHT]);
  const old = view(fvar).getUint16(8), total = old + 1;
  const signs = ([[1, axis.max], [-1, axis.min]] as const).filter(([, end]) => end !== axis.default).map(([sign]) => sign);

  const glyphs = Array.from({ length: view(maxp).getUint16(4) }, (_, g): Written[] => {
    const data = glyphData(tables, g), source = readSource(data);
    const tuples = readTuples(gvar, g, pointCount(source) + 4);
    const kept = tuples.map((t) => ({ ...t, peak: grown(t.peak, total), start: grown(t.start, total), end: grown(t.end, total) }));
    if (source.kind !== "simple") return kept;
    return [...kept, ...signs.flatMap((sign) => {
      const draw = plan(g, source.glyph, sign);
      if (!draw) return [];
      // The origin: the left side bearing back from the glyph's leftmost point.
      const left = view(data!).getInt16(2) - hmtx.getInt16(lsbOffset(hhea, g)), advance = hmtx.getUint16(advanceOffset(hhea, g));
      return endTuples(source.glyph, tuples, draw, { axis: old, total, sign }, { left, right: left + advance });
    })];
  });

  out.set("gvar", writeGvar(total, sharedPeaks(gvar).map((p) => grown(p, total)), glyphs));
  const gdef = tables.get("GDEF");
  if (gdef) out.set("GDEF", widenGdef(gdef, 1));
  return writeFont(input, out);
}

/**
 * The tuples of a simple glyph that draw `draw` at an axis end, on every point and phantom (phantoms
 * stay). `frame` is the glyph's at the default.
 */
export function endTuples(glyph: Glyph, tuples: readonly Tuple[], draw: Drawing, end: AxisEnd, frame: Frame): Tuple[] {
  const n = glyph.points.length;
  const deltas = tuples.map((t) => deltasFor(t, glyph));
  // How each tuple moves the origin and advance phantoms along x (a phantom a tuple does not list stays).
  const moves = tuples.map((t) => [n, n + 1].map((p) => {
    const k = t.points ? t.points.indexOf(p) : p;
    return k < 0 ? 0 : t.dx[k] ?? 0;
  }));
  // weight[t][u]: how much tuple u applies at tuple t's peak (1 for t itself).
  const weight = tuples.map((t) => tuples.map((u) => scalar(u, t.peak)));
  const missing = (w: readonly number[] | null, coords: readonly number[]): [number[], number[]] => {
    const xs = glyph.points.map((p) => p.x), ys = glyph.points.map((p) => p.y);
    let { left, right } = frame;
    w?.forEach((s, u) => {
      if (s === 0) return;
      const [dx, dy] = deltas[u]!;
      for (let i = 0; i < n; i++) { xs[i]! += s * dx[i]!; ys[i]! += s * dy[i]!; }
      left += s * moves[u]![0]!;
      right += s * moves[u]![1]!;
    });
    const to = draw({ points: glyph.points.map((p, i) => ({ x: xs[i]!, y: ys[i]!, on: p.on })), ends: glyph.ends }, { left, right }, coords);
    if (to.length !== n) fail(`the drawing has ${to.length} points, the outline ${n}`);
    return [to.map((p, i) => p.x - xs[i]!), to.map((p, i) => p.y - ys[i]!)];
  };

  const [bx, by] = missing(null, []).map((d) => d.map(Math.round)) as [number[], number[]];
  const solved: ([number[], number[]] | null)[] = tuples.map(() => null);
  for (const t of order(weight)) {
    const [mx, my] = missing(weight[t]!, tuples[t]!.peak);
    for (let i = 0; i < n; i++) { mx[i]! -= bx[i]!; my[i]! -= by[i]!; }
    weight[t]!.forEach((s, u) => {
      const e = solved[u];
      if (s === 0 || !e) return;
      for (let i = 0; i < n; i++) { mx[i]! -= s * e[0][i]!; my[i]! -= s * e[1][i]!; }
    });
    solved[t] = [mx.map(Math.round), my.map(Math.round)];
  }

  const [lo, pk, hi] = sideSpan(end.sign);
  const still = [0, 0, 0, 0];
  const out: Tuple[] = [];
  const add = (peak: number[], start: number[] | null, stop: number[] | null, [dx, dy]: [number[], number[]]) => {
    if (dx.some((x) => x !== 0) || dy.some((y) => y !== 0)) out.push({ peak, start, end: stop, points: null, dx: [...dx, ...still], dy: [...dy, ...still] });
  };
  add(grown([], end.total, end.axis, pk), null, null, [bx, by]);
  tuples.forEach((t, u) => add(grown(t.peak, end.total, end.axis, pk), grown(t.start, end.total, end.axis, lo), grown(t.end, end.total, end.axis, hi), solved[u]!));
  return out;
}

/**
 * Tuples in an order where each comes after every tuple that applies at its peak. When regions
 * hold each other's peaks no such order exists, and those come last (none in the catalog).
 */
export function order(weight: readonly (readonly number[])[]): number[] {
  const k = weight.length;
  const waiting = weight.map((w, t) => w.filter((s, u) => u !== t && s !== 0).length);
  const out: number[] = [];
  const queue = waiting.flatMap((c, t) => (c === 0 ? [t] : []));
  while (queue.length) {
    const u = queue.shift()!;
    out.push(u);
    for (let t = 0; t < k; t++) if (t !== u && weight[t]![u] !== 0 && --waiting[t]! === 0) queue.push(t);
  }
  if (out.length < k) for (let t = 0; t < k; t++) if (!out.includes(t)) out.push(t);
  return out;
}
