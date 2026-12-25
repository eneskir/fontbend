/** Contours as font sources and PostScript fonts hold them, with cubic curves, and as the TrueType points Fontbend works on. */
import type { Point } from "./glyf";
import { smooth } from "./quads";
import { cubicToQuads, type Contour, type Pt } from "./svg";

/** One closed contour: lines, quadratic curves (`c`) and cubic ones (`a`, `b`). */
export type Drawn = { start: Pt; segs: ({ to: Pt } | { c: Pt; to: Pt } | { a: Pt; b: Pt; to: Pt })[] };

/** The contours at `scale` as whole TrueType points, cubic curves as quadratics within `tolerance`; `turn` runs each the other way round. */
export function trueTypePoints(contours: readonly Drawn[], scale: number, tolerance: number, turn: boolean): { points: Point[]; ends: number[] } {
  const out: Point[] = [], ends: number[] = [], k = (p: Pt) => ({ x: p.x * scale, y: p.y * scale });
  for (const c of contours) {
    const segs: Contour["segs"] = [];
    let from = k(c.start);
    for (const s of c.segs) {
      const to = k(s.to);
      if ("a" in s) cubicToQuads(from, k(s.a), k(s.b), to, tolerance, segs);
      else segs.push("c" in s ? { kind: "Q", c: k(s.c), to } : { kind: "L", to });
      from = to;
    }
    const ring: Point[] = [{ ...k(c.start), on: true }];
    for (const s of segs) { if (s.kind === "Q") ring.push({ ...s.c, on: false }); ring.push({ ...s.to, on: true }); }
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
