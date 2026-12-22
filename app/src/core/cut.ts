/**
 * Cutting an outline along straight lines, its curves kept as curves and what is left closed along the cut.
 * Contours of a letter may lie over each other, as in a variable font.
 */
import type { Glyph, Point, Segment } from "./glyf";

type Axis = "x" | "y";

const key = (s: Segment, axis: Axis): readonly [number, number | null, number] => (axis === "x" ? [s.x0, s.cx, s.x1] : [s.y0, s.cy, s.y1]);

/** The part of a segment from `a` to `b` of its way. */
function part(s: Segment, a: number, b: number): Segment {
  if (s.cx === null || s.cy === null) {
    const at = (t: number) => ({ x: s.x0 + (s.x1 - s.x0) * t, y: s.y0 + (s.y1 - s.y0) * t });
    const p = at(a), q = at(b);
    return { x0: p.x, y0: p.y, cx: null, cy: null, x1: q.x, y1: q.y };
  }
  // The curve's blossom: its ends at (a, a) and (b, b), its control point at (a, b).
  const blossom = (p0: number, c: number, p1: number, u: number, v: number) => (1 - u) * (1 - v) * p0 + (u * (1 - v) + v * (1 - u)) * c + u * v * p1;
  const x = (u: number, v: number) => blossom(s.x0, s.cx!, s.x1, u, v), y = (u: number, v: number) => blossom(s.y0, s.cy!, s.y1, u, v);
  return { x0: x(a, a), y0: y(a, a), cx: x(a, b), cy: y(a, b), x1: x(b, b), y1: y(b, b) };
}

/** Where the segment meets the line, as shares of its way, in order. */
function meets([p0, c, p1]: readonly [number, number | null, number], line: number): number[] {
  if (c === null) return (p0 < line) === (p1 < line) ? [] : [(line - p0) / (p1 - p0)];
  const a = p0 - 2 * c + p1, b = 2 * (c - p0), d = p0 - line;
  if (Math.abs(a) < 1e-9) return b === 0 ? [] : [-d / b].filter((t) => t > 0 && t < 1);
  const root = b * b - 4 * a * d;
  if (root <= 0) return [];
  return [(-b - Math.sqrt(root)) / (2 * a), (-b + Math.sqrt(root)) / (2 * a)].filter((t) => t > 0 && t < 1).sort((u, v) => u - v);
}

type XY = readonly [x: number, y: number];

/**
 * What is left of the contours once `drops` pieces are gone: pieces split where they meet `lines`, and what stays
 * closed along the edge of what went. `along` says where on that edge a point lies, counted from a place outside the
 * letter, and `corners` the edge's own corners. Crossings pair up by winding over all contours at once, so a stroke
 * cut across is closed from its outer side to its inner one, as a designer would draw it.
 */
function cut(contours: readonly Segment[][], lines: readonly { axis: Axis; at: number }[], drops: (x: number, y: number) => boolean, along: (x: number, y: number) => number, corners: readonly { at: number; p: XY }[]): Segment[][] {
  const out: Segment[][] = [], runs: Segment[][] = [];
  for (const contour of contours) {
    const pieces = lines.reduce((list: Segment[], line) => list.flatMap((s) => {
      const at = [0, ...meets(key(s, line.axis), line.at), 1];
      if (at.length === 2) return [s];
      return at.slice(1).map((t, i) => {
        const p = part(s, at[i]!, t);
        // Exactly on the line, so both sides of a stroke round to the same unit.
        if (i > 0) p[line.axis === "x" ? "x0" : "y0"] = line.at;
        if (t < 1) p[line.axis === "x" ? "x1" : "y1"] = line.at;
        return p;
      });
    }), contour);
    const middle = (s: Segment): XY => (s.cx === null || s.cy === null ? [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2] : [(s.x0 + 2 * s.cx + s.x1) / 4, (s.y0 + 2 * s.cy + s.y1) / 4]);
    const kept = pieces.map((s) => !drops(...middle(s)));
    if (kept.every(Boolean)) { out.push(contour); continue; }
    const start = kept.indexOf(false);
    // The runs left standing, each from the edge back to the edge.
    let run: Segment[] | null = null;
    for (let i = 0; i < pieces.length; i++) {
      const k = (start + i) % pieces.length;
      if (!kept[k]) run = null;
      else if (run) run.push(pieces[k]!);
      else runs.push((run = [pieces[k]!]));
    }
  }
  const ends = runs.flatMap((r, i) => [
    { run: i, starts: true, at: along(r[0]!.x0, r[0]!.y0) },
    { run: i, starts: false, at: along(r.at(-1)!.x1, r.at(-1)!.y1) },
  ]).sort((a, b) => a.at - b.at);
  const next = new Map<number, { run: number; way: Segment[] }>(), open: (typeof ends)[number][] = [];
  for (const e of ends) {
    const last = open.at(-1);
    if (!last || last.starts === e.starts) { open.push(e); continue; }
    open.pop();
    const [from, to] = last.starts ? [e, last] : [last, e];
    const [a, b] = [runs[from.run]!.at(-1)!, runs[to.run]![0]!];
    const passed = corners.filter((c) => c.at > last.at && c.at < e.at).map((c) => c.p);
    if (last.starts) passed.reverse();
    const stops: XY[] = [[a.x1, a.y1], ...passed, [b.x0, b.y0]];
    next.set(from.run, { run: to.run, way: stops.slice(1).map((p, i) => ({ x0: stops[i]![0], y0: stops[i]![1], cx: null, cy: null, x1: p[0], y1: p[1] })) });
  }
  const done = new Set<number>();
  for (let i = 0; i < runs.length; i++) {
    const joined: Segment[] = [];
    for (let k = i; !done.has(k);) {
      done.add(k);
      const step = next.get(k)!;
      joined.push(...runs[k]!, ...step.way);
      k = step.run;
    }
    if (joined.length) out.push(joined);
  }
  return out;
}

/** The contours on one side of a line; `line` between two whole units, so no corner lies on it. */
export const side = (contours: readonly Segment[][], axis: Axis, line: number, above: boolean): Segment[][] =>
  cut(contours, [{ axis, at: line }], (x, y) => (axis === "x" ? x : y) > line !== above, (x, y) => (axis === "x" ? y : x), []);

/** The contours with a box cut out of them; the middle of its top edge lies outside the letter. Its edges between two whole units. */
export function without(contours: readonly Segment[][], box: { left: number; right: number; bottom: number; top: number }): Segment[][] {
  const { left, right, bottom, top } = box, w = right - left, h = top - bottom, half = w / 2;
  // Round the edge from the middle of the top: to the right, down, along the bottom and back up.
  const along = (x: number, y: number) => {
    if (x === right) return half + top - y;
    if (y === bottom) return half + h + right - x;
    if (x === left) return half + h + w + y - bottom;
    return x >= left + half ? x - left - half : 2 * (w + h) - (left + half - x);
  };
  return cut(contours, [{ axis: "x", at: left }, { axis: "x", at: right }, { axis: "y", at: bottom }, { axis: "y", at: top }],
    (x, y) => x > left && x < right && y > bottom && y < top, along,
    [{ at: half, p: [right, top] }, { at: half + h, p: [right, bottom] }, { at: half + h + w, p: [left, bottom] }, { at: half + 2 * h + w, p: [left, top] }]);
}

export const moved = (contours: readonly Segment[][], dx: number): Segment[][] =>
  contours.map((c) => c.map((s) => ({ ...s, x0: s.x0 + dx, cx: s.cx === null ? null : s.cx + dx, x1: s.x1 + dx })));

/** Contours as a glyph's points, on whole units; a contour that comes to nothing goes. */
export function toGlyph(contours: readonly Segment[][]): Glyph {
  const points: Point[] = [], ends: number[] = [];
  for (const contour of contours) {
    const ring: Point[] = [];
    const add = (x: number, y: number, on: boolean) => {
      const p = { x: Math.round(x), y: Math.round(y), on }, last = ring.at(-1);
      if (!(last && last.on && on && last.x === p.x && last.y === p.y)) ring.push(p);
    };
    for (const s of contour) {
      add(s.x0, s.y0, true);
      if (s.cx !== null && s.cy !== null) add(s.cx, s.cy, false);
    }
    while (ring.length > 1 && ring[0]!.on && ring.at(-1)!.on && ring[0]!.x === ring.at(-1)!.x && ring[0]!.y === ring.at(-1)!.y) ring.pop();
    if (ring.length < 3 || ring.every((p) => p.x === ring[0]!.x) || ring.every((p) => p.y === ring[0]!.y)) continue;
    points.push(...ring);
    ends.push(points.length - 1);
  }
  return { points, ends };
}
