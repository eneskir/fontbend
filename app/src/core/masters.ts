/**
 * The end of a new axis that draws what a function does to a glyph, for functions that are not
 * linear (rounding corners, adding or folding serifs): at every master of the font, the default
 * and each tuple's peak, the axis end is the function's outline of that master. Between masters
 * the font interpolates, as it does on its own axes.
 *
 * There, the axis end adds the new axis's tuples to the old outline: one on the default, which
 * applies everywhere, and one on each old tuple's region times the new axis. They are solved the
 * way a font's masters are: the default first, then each tuple once every tuple whose region
 * holds its peak is known, taking what is still missing at its peak. Each is rounded before the
 * next one counts it, so no master misses by more than half a unit.
 */
import type { Glyph } from "./glyf";
import { ONE, sideSpan } from "./newaxes";
import { deltasFor, scalar, type Tuple } from "./variation";

/** What the axis end draws: a new place for each point of an outline. */
export type Drawing = (outline: Glyph) => readonly { readonly x: number; readonly y: number }[];

/** One end of a new axis: its index among the font's axes with it, their count, and the side. */
export type AxisEnd = { readonly axis: number; readonly total: number; readonly sign: 1 | -1 };

function fail(why: string): never {
  throw new Error(`masters: ${why}`);
}

/** The tuples of a simple glyph that draw `draw` at an axis end, on every point and phantom (phantoms stay). */
export function endTuples(glyph: Glyph, tuples: readonly Tuple[], draw: Drawing, end: AxisEnd): Tuple[] {
  const n = glyph.points.length;
  const deltas = tuples.map((t) => deltasFor(t, glyph));
  // weight[t][u]: how much tuple u applies at tuple t's peak (1 for t itself).
  const weight = tuples.map((t) => tuples.map((u) => scalar(u, t.peak)));
  const missing = (w: readonly number[] | null): [number[], number[]] => {
    const xs = glyph.points.map((p) => p.x), ys = glyph.points.map((p) => p.y);
    w?.forEach((s, u) => {
      if (s === 0) return;
      const [dx, dy] = deltas[u]!;
      for (let i = 0; i < n; i++) { xs[i]! += s * dx[i]!; ys[i]! += s * dy[i]!; }
    });
    const to = draw({ points: glyph.points.map((p, i) => ({ x: xs[i]!, y: ys[i]!, on: p.on })), ends: glyph.ends });
    if (to.length !== n) fail(`the drawing has ${to.length} points, the outline ${n}`);
    return [to.map((p, i) => p.x - xs[i]!), to.map((p, i) => p.y - ys[i]!)];
  };

  const [bx, by] = missing(null).map((d) => d.map(Math.round)) as [number[], number[]];
  const solved: ([number[], number[]] | null)[] = tuples.map(() => null);
  for (const t of order(weight)) {
    const [mx, my] = missing(weight[t]!);
    for (let i = 0; i < n; i++) { mx[i]! -= bx[i]!; my[i]! -= by[i]!; }
    weight[t]!.forEach((s, u) => {
      const e = solved[u];
      if (s === 0 || !e) return;
      for (let i = 0; i < n; i++) { mx[i]! -= s * e[0][i]!; my[i]! -= s * e[1][i]!; }
    });
    solved[t] = [mx.map(Math.round), my.map(Math.round)];
  }

  const [lo, pk, hi] = sideSpan(end.sign);
  const on = (xs: readonly number[] | null, x: number) => {
    if (!xs) return null;
    const r = [...xs, ...new Array<number>(end.total - xs.length).fill(0)];
    r[end.axis] = x;
    return r;
  };
  const phantoms = [0, 0, 0, 0];
  const out: Tuple[] = [];
  const add = (peak: number[], start: number[] | null, stop: number[] | null, [dx, dy]: [number[], number[]]) => {
    if (dx.some((x) => x !== 0) || dy.some((y) => y !== 0)) out.push({ peak, start, end: stop, points: null, dx: [...dx, ...phantoms], dy: [...dy, ...phantoms] });
  };
  add(on(new Array<number>(end.total).fill(0), pk)!, null, null, [bx, by]);
  tuples.forEach((t, u) => add(on(t.peak, pk)!, on(t.start, lo), on(t.end, hi), solved[u]!));
  return out;
}

/**
 * Tuples in an order where each comes after every tuple that applies at its peak. When regions
 * hold each other's peaks no such order exists, and those come last (none in the catalog).
 */
function order(weight: readonly (readonly number[])[]): number[] {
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
