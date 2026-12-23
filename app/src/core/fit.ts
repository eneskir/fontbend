/**
 * A letter's edge as few points as its form needs. A font file holds a round as many short quadratic curves; to be
 * drawn on it wants one cubic curve from each corner or furthest point to the next, handles along the edge.
 */
import type { Segment } from "./glyf";
import { pointAt } from "./planar";
import type { Pt } from "./svg";

/** A curve or, without handles, a straight line; it starts where the one before it ends. */
export type Curve = { readonly from: Pt; readonly out: Pt | null; readonly in: Pt | null; readonly to: Pt };

/** How far the new curve may lie from the edge, in thousandths of an em. */
const TOLERANCE = 1;
/** Edges that meet at a sharper angle than this, in radians, form a corner. */
export const CORNER = 0.05;
/** An edge this near to level or upright, in radians, has reached its furthest point there. */
const LEVEL = 0.02;

const minus = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const unit = (p: Pt): Pt => { const n = Math.hypot(p.x, p.y) || 1; return { x: p.x / n, y: p.y / n }; };
const start = (s: Segment): Pt => ({ x: s.x0, y: s.y0 }), end = (s: Segment): Pt => ({ x: s.x1, y: s.y1 });
/** The way the segment leaves its start and reaches its end. */
const leaves = (s: Segment) => unit({ x: (s.cx ?? s.x1) - s.x0, y: (s.cy ?? s.y1) - s.y0 });
const arrives = (s: Segment) => unit({ x: s.x1 - (s.cx ?? s.x0), y: s.y1 - (s.cy ?? s.y0) });
/** The turn from one way to another, in radians. */
export const turn = (a: Pt, b: Pt) => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, dot(a, b)));

const cubicAt = (a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt => {
  const u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t;
  return { x: p * a.x + q * b.x + r * c.x + s * d.x, y: p * a.y + q * b.y + r * c.y + s * d.y };
};

/** One cubic curve along the segments, or several where one would stray: the handle lengths by least squares (Schneider). */
export function fitted(run: readonly Segment[]): Curve[] {
  const a = start(run[0]!), d = end(run.at(-1)!), out = leaves(run[0]!), back = arrives(run.at(-1)!);
  if (run.length === 1) {
    const { cx, cy } = run[0]!, third = (c: number, p: number) => p + (2 / 3) * (c - p);
    return [cx === null ? { from: a, out: null, in: null, to: d } : { from: a, out: { x: third(cx, a.x), y: third(cy!, a.y) }, in: { x: third(cx, d.x), y: third(cy!, d.y) }, to: d }];
  }
  const { curve, off } = along(run.flatMap((s) => [1, 2, 3, 4, 5, 6].map((k) => pointAt(s, k / 6))).slice(0, -1), a, out, d, back);
  if (curve && off <= TOLERANCE) return [curve];
  const middle = run.length >> 1;
  return [...fitted(run.slice(0, middle)), ...fitted(run.slice(middle))];
}

/** The cubic curve from `a`, leaving along `out`, to `d`, arriving along `back`, that lies nearest to the points between them, and how far it strays from them. */
export function along(points: readonly Pt[], a: Pt, out: Pt, d: Pt, back: Pt): { readonly curve: Curve | null; readonly off: number } {
  let sum = 0, last = a;
  let at = points.map((p) => { sum += Math.hypot(p.x - last.x, p.y - last.y); last = p; return sum; });
  sum += Math.hypot(d.x - last.x, d.y - last.y);
  at = at.map((t) => t / sum);
  let best: Curve | null = null, off = Infinity;
  for (let round = 0; round < 6; round++) {
    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    points.forEach((p, i) => {
      const t = at[i]!, u = 1 - t, b1 = 3 * u * u * t, b2 = 3 * u * t * t;
      const w1 = { x: out.x * b1, y: out.y * b1 }, w2 = { x: -back.x * b2, y: -back.y * b2 }, rest = minus(p, cubicAt(a, a, d, d, t));
      c00 += dot(w1, w1); c01 += dot(w1, w2); c11 += dot(w2, w2); x0 += dot(w1, rest); x1 += dot(w2, rest);
    });
    const det = c00 * c11 - c01 * c01;
    if (Math.abs(det) < 1e-9) break;
    const l0 = (x0 * c11 - x1 * c01) / det, l1 = (c00 * x1 - c01 * x0) / det;
    if (l0 <= 0 || l1 <= 0) break;
    const b = { x: a.x + out.x * l0, y: a.y + out.y * l0 }, c = { x: d.x - back.x * l1, y: d.y - back.y * l1 };
    let worst = 0;
    at = at.map((t, i) => {
      const u = 1 - t, gap = minus(cubicAt(a, b, c, d, t), points[i]!);
      worst = Math.max(worst, Math.hypot(gap.x, gap.y));
      // One step of Newton's method towards the curve's nearest place to the point.
      const v = { x: 3 * (u * u * (b.x - a.x) + 2 * u * t * (c.x - b.x) + t * t * (d.x - c.x)), y: 3 * (u * u * (b.y - a.y) + 2 * u * t * (c.y - b.y) + t * t * (d.y - c.y)) };
      const w = { x: 6 * (u * (c.x - 2 * b.x + a.x) + t * (d.x - 2 * c.x + b.x)), y: 6 * (u * (c.y - 2 * b.y + a.y) + t * (d.y - 2 * c.y + b.y)) };
      const slope = dot(v, v) + dot(gap, w);
      return slope > 1e-9 ? Math.min(1, Math.max(0, t - dot(gap, v) / slope)) : t;
    });
    if (worst < off) { off = worst; best = { from: a, out: b, in: c, to: d }; }
    if (worst < TOLERANCE / 4) break;
  }
  return { curve: best, off };
}

/** The closed contour as lines and as few cubic curves as follow it. */
export function fewer(contour: readonly Segment[]): Curve[] {
  const n = contour.length, level = (p: Pt) => Math.min(Math.abs(p.x), Math.abs(p.y)) < LEVEL;
  // A new curve starts at a corner, beside a line and at a furthest point.
  const starts = contour.flatMap((s, i) => {
    const before = contour[(i + n - 1) % n]!;
    return s.cx === null || before.cx === null || turn(arrives(before), leaves(s)) >= CORNER || level(leaves(s)) ? [i] : [];
  });
  if (!starts.length) starts.push(0);
  return starts.flatMap((from, k) => {
    const to = starts[(k + 1) % starts.length]!, length = (to - from + n) % n || n;
    return fitted(Array.from({ length }, (_, i) => contour[(from + i) % n]!));
  });
}
