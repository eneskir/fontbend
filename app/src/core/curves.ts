/** Contours as font sources and PostScript fonts hold them, with cubic curves, and as the TrueType points Fontbend works on. */
import type { Point } from "./glyf";
import { smooth } from "./quads";
import { cubicToQuads, type Contour, type Pt } from "./svg";

/** One closed contour: lines, quadratic curves (`c`: a handle, or several with a point halfway between any two) and cubic ones (`a`, `b`). */
export type Drawn = { start: Pt; segs: ({ to: Pt } | { c: readonly Pt[]; to: Pt } | { a: Pt; b: Pt; to: Pt })[] };

/** The contours at `scale` as whole TrueType points, cubic curves as quadratics within `tolerance`; `turn` runs each the other way round. */
export function trueTypePoints(contours: readonly Drawn[], scale: number, tolerance: number, turn: boolean): { points: Point[]; ends: number[] } {
  const out: Point[] = [], ends: number[] = [], k = (p: Pt) => ({ x: p.x * scale, y: p.y * scale });
  for (const c of contours) {
    const ring: Point[] = [{ ...k(c.start), on: true }];
    let from = k(c.start);
    for (const s of c.segs) {
      const to = k(s.to);
      const quads: Contour["segs"] = [];
      if ("a" in s) cubicToQuads(from, k(s.a), k(s.b), to, tolerance, quads);
      for (const q of quads) if (q.kind === "Q") ring.push({ ...q.c, on: false }, { ...q.to, on: true });
      if ("c" in s) ring.push(...s.c.map((p) => ({ ...k(p), on: false })));
      if (!quads.length) ring.push({ ...to, on: true });
      from = to;
    }
    const whole = ring.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), on: p.on })).filter((p, i, all) => { const q = all[i - 1]; return !(q && p.on && q.on && p.x === q.x && p.y === q.y); });
    const first = whole[0]!, last = whole.at(-1)!;
    if (whole.length > 1 && last.on && last.x === first.x && last.y === first.y) whole.pop();
    if (whole.length < 3) continue;
    out.push(whole[0]!, ...(turn ? whole.slice(1).reverse() : whole.slice(1)));
    ends.push(out.length - 1);
  }
  // Quadratic curves come as their maker rounded them.
  return contours.some((c) => c.segs.some((s) => "a" in s)) ? smooth(out, ends) : { points: out, ends };
}

/** A contour through x' = a·x + c·y + dx, y' = b·x + d·y + dy. */
export const mapped = (d: Drawn, [a, b, c, e, x, y]: readonly [a: number, b: number, c: number, d: number, dx: number, dy: number]): Drawn => {
  const at = (p: Pt) => ({ x: a * p.x + c * p.y + x, y: b * p.x + e * p.y + y });
  return { start: at(d.start), segs: d.segs.map((s) => ("a" in s ? { a: at(s.a), b: at(s.b), to: at(s.to) } : "c" in s ? { c: s.c.map(at), to: at(s.to) } : { to: at(s.to) })) };
};
