/**
 * A glyph's contours as polygons, each curve in eight pieces, and what Softness and Serifs ask of
 * them: which side ink lies on, whether a point lies on the letter's outline, and how far a ray
 * goes before it meets ink.
 */
import { segments, type Glyph } from "./glyf";

export type XY = { readonly x: number; readonly y: number };
export type Poly = readonly XY[];

/** Each contour as a polygon, each curve in eight pieces. */
export function polygons(glyph: Glyph): Poly[] {
  return segments(glyph).map((contour) => {
    const out: XY[] = [];
    for (const s of contour) {
      if (s.cx === null || s.cy === null) out.push({ x: s.x1, y: s.y1 });
      else for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        out.push({ x: u * u * s.x0 + 2 * u * t * s.cx + t * t * s.x1, y: u * u * s.y0 + 2 * u * t * s.cy + t * t * s.y1 });
      }
    }
    return out;
  });
}

/** Twice the signed area: positive when the polygon runs counterclockwise. */
export function area(poly: Poly): number {
  return poly.reduce((sum, b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!;
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
}

/** The side of a contour's way its ink lies on (+1 left), shown by the largest contour, an outer one. */
export function inkSide(polys: readonly Poly[]): 1 | -1 {
  return area(polys.reduce((p, q) => (Math.abs(area(q)) > Math.abs(area(p)) ? q : p))) > 0 ? 1 : -1;
}

/** A polygon's bounding box. */
type Box = { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
const boxes = new WeakMap<Poly, Box>();

/** The polygon's bounding box, measured once: every corner of a glyph asks about the same polygons. */
function box(poly: Poly): Box {
  let b = boxes.get(poly);
  if (!b) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const { x, y } of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    boxes.set(poly, (b = { minX, minY, maxX, maxY }));
  }
  return b;
}

/** How many times the polygon runs counterclockwise around `p`; none from a polygon whose box `p` lies beside. */
function winding(poly: Poly, p: XY): number {
  const b = box(poly);
  if (p.y < b.minY || p.y > b.maxY || p.x > b.maxX) return 0;
  let w = 0;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[(k + poly.length - 1) % poly.length]!, c = poly[k]!;
    const side = (c.x - a.x) * (p.y - a.y) - (p.x - a.x) * (c.y - a.y);
    if (a.y <= p.y && c.y > p.y && side > 0) w++;
    else if (a.y > p.y && c.y <= p.y && side < 0) w--;
  }
  return w;
}

/** Whether `p` lies within `near` of the polygon's edges. */
function within(poly: Poly, p: XY, near: number): boolean {
  const b = box(poly);
  if (p.x < b.minX - near || p.x > b.maxX + near || p.y < b.minY - near || p.y > b.maxY + near) return false;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[(k + poly.length - 1) % poly.length]!, c = poly[k]!, dx = c.x - a.x, dy = c.y - a.y, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= near) return true;
  }
  return false;
}

/**
 * Whether a point of contour `c` lies on the letter's outline: farther than `near` from the other
 * contours, and with no ink from their winding on one side of this contour there.
 */
export function onOutline(polys: readonly Poly[], c: number, p: XY, near: number): boolean {
  const others = polys.filter((_, d) => d !== c);
  if (others.some((poly) => within(poly, p, near))) return false;
  const w = others.reduce((sum, poly) => sum + winding(poly, p), 0);
  return w === 0 || w + Math.sign(area(polys[c]!)) === 0;
}

/** How far a ray from `o` along `d` goes before it meets the outline (past half a unit); Infinity when it never does. */
export function ray(polys: readonly Poly[], o: XY, d: XY): number {
  let best = Infinity;
  for (const poly of polys) {
    // Where the ray runs through the polygon's box (slabs); a box it misses, or meets farther than the best, holds no nearer edge.
    const bx = box(poly);
    let near = 0, far = best;
    for (const [from, step, lo, hi] of [[o.x, d.x, bx.minX, bx.maxX], [o.y, d.y, bx.minY, bx.maxY]] as const) {
      if (Math.abs(step) < 1e-12) { if (from < lo || from > hi) far = -1; continue; }
      const t1 = (lo - from) / step, t2 = (hi - from) / step;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
    }
    if (near > far + 1e-9) continue;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[(k + poly.length - 1) % poly.length]!, b = poly[k]!, ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
      if (Math.abs(den) < 1e-9) continue;
      const s = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den, u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den;
      if (s > 0.5 && u >= 0 && u <= 1 && s < best) best = s;
    }
  }
  return best;
}

/** Whether `p` lies in the letter's ink: the contours wind around it, nonzero. */
export function inked(polys: readonly Poly[], p: XY): boolean {
  return polys.reduce((sum, poly) => sum + winding(poly, p), 0) !== 0;
}

/**
 * Whether no outline enters the triangle `c`, `p`, `q` (a corner and a point on each of its edges):
 * no edge crosses `p`-`q` and no polygon point lies inside.
 */
export function triangleClear(polys: readonly Poly[], c: XY, p: XY, q: XY): boolean {
  const side = (o: XY, a: XY, b: XY) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const turn = Math.sign(side(c, p, q)), eps = 1e-6;
  const inside = (v: XY) => side(c, p, v) * turn > eps && side(p, q, v) * turn > eps && side(q, c, v) * turn > eps;
  // A polygon whose box lies beside the triangle's has no edge or point in it.
  const minX = Math.min(c.x, p.x, q.x), maxX = Math.max(c.x, p.x, q.x), minY = Math.min(c.y, p.y, q.y), maxY = Math.max(c.y, p.y, q.y);
  return polys.every((poly) => {
    const bx = box(poly);
    if (bx.maxX < minX || bx.minX > maxX || bx.maxY < minY || bx.minY > maxY) return true;
    return poly.every((b, k) => {
      const a = poly[(k + poly.length - 1) % poly.length]!;
      if (inside(b)) return false;
      const s1 = side(p, q, a), s2 = side(p, q, b), s3 = side(a, b, p), s4 = side(a, b, q);
      return !(s1 * s2 < -eps && s3 * s4 < -eps);
    });
  });
}

/** The stretches of ink a line crosses: a level one at height `at` ("y"), or an upright one ("x"). */
export function inkRuns(polys: readonly Poly[], at: number, by: "x" | "y"): [number, number][] {
  const cuts: [number, number][] = [];
  for (const poly of polys) poly.forEach((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!, [p, q] = by === "y" ? [a.y, b.y] : [a.x, b.x];
    if (p <= at === q <= at) return;
    const t = (at - p) / (q - p);
    cuts.push([by === "y" ? a.x + t * (b.x - a.x) : a.y + t * (b.y - a.y), q > p ? 1 : -1]);
  });
  cuts.sort((m, n) => m[0] - n[0]);
  const out: [number, number][] = [];
  let turns = 0, from = 0;
  for (const [x, d] of cuts) {
    if (turns === 0) from = x;
    turns += d;
    if (turns === 0 && x > from) out.push([from, x]);
  }
  return out;
}
