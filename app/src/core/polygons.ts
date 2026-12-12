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

/** How many times the polygon runs counterclockwise around `p`. */
function winding(poly: Poly, p: XY): number {
  let w = 0;
  poly.forEach((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!;
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y && b.y > p.y && side > 0) w++;
    else if (a.y > p.y && b.y <= p.y && side < 0) w--;
  });
  return w;
}

/** How far `p` lies from the polygon's edges. */
function distance(poly: Poly, p: XY): number {
  return Math.min(...poly.map((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!, dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }));
}

/**
 * Whether a point of contour `c` lies on the letter's outline: farther than `near` from the other
 * contours, and with no ink from their winding on one side of this contour there.
 */
export function onOutline(polys: readonly Poly[], c: number, p: XY, near: number): boolean {
  const others = polys.filter((_, d) => d !== c);
  if (others.some((poly) => distance(poly, p) <= near)) return false;
  const w = others.reduce((sum, poly) => sum + winding(poly, p), 0);
  return w === 0 || w + Math.sign(area(polys[c]!)) === 0;
}

/** How far a ray from `o` along `d` goes before it meets the outline (past half a unit); Infinity when it never does. */
export function ray(polys: readonly Poly[], o: XY, d: XY): number {
  let best = Infinity;
  for (const poly of polys) poly.forEach((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!, ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-9) return;
    const s = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den, u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den;
    if (s > 0.5 && u >= 0 && u <= 1 && s < best) best = s;
  });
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
  return polys.every((poly) => poly.every((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!;
    if (inside(b)) return false;
    const s1 = side(p, q, a), s2 = side(p, q, b), s3 = side(a, b, p), s4 = side(a, b, q);
    return !(s1 * s2 < -eps && s3 * s4 < -eps);
  }));
}
