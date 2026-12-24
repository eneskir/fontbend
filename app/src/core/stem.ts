/**
 * How thick a letter's strokes are: the narrowest stretch of ink a level line crosses at some height.
 * Mixing uses it to draw a borrowed letter at the weight whose strokes match the font's own.
 */
import type { Glyph } from "./glyf";

/** The outline as straight pieces, each quadratic curve cut in eight. */
function segments(glyph: Glyph): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  let start = 0;
  for (const end of glyph.ends) {
    const pts = glyph.points.slice(start, end + 1);
    start = end + 1;
    if (pts.length < 2) continue;
    // Between two off-curve points lies an implied on-curve point at their middle.
    const full: { x: number; y: number; on: boolean }[] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length]!;
      full.push(p);
      if (!p.on && !q.on) full.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, on: true });
    });
    const first = full.findIndex((p) => p.on);
    if (first < 0) continue;
    const ring = [...full.slice(first), ...full.slice(0, first)];
    let from = ring[0]!;
    for (let i = 1; i <= ring.length; i++) {
      const p = ring[i % ring.length]!;
      if (p.on) { out.push([from.x, from.y, p.x, p.y]); from = p; continue; }
      const to = ring[(i + 1) % ring.length]!;
      let px = from.x, py = from.y;
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
        const x = a * from.x + b * p.x + c * to.x, y = a * from.y + b * p.y + c * to.y;
        out.push([px, py, x, y]);
        px = x; py = y;
      }
      from = to;
      i++;
    }
  }
  return out;
}

/** Where each stretch of ink at height `y` starts and ends, from the left. */
export function inkAt(glyph: Glyph, y: number): (readonly [from: number, to: number])[] {
  const met: { x: number; way: 1 | -1 }[] = [];
  for (const [x0, y0, x1, y1] of segments(glyph)) {
    if ((y0 <= y) === (y1 <= y)) continue;
    met.push({ x: x0 + ((y - y0) / (y1 - y0)) * (x1 - x0), way: y1 > y0 ? 1 : -1 });
  }
  met.sort((a, b) => a.x - b.x);
  // Contours laid over each other, as many variable fonts draw their letters, are one ink.
  const ink: [from: number, to: number][] = [];
  let depth = 0, from = 0;
  for (const { x, way } of met) {
    if (!depth) from = x;
    depth += way;
    if (depth || x <= from) continue;
    const last = ink.at(-1);
    if (last && from <= last[1]) last[1] = x; else ink.push([from, x]);
  }
  return ink;
}

/** The narrowest stretch of ink at height `y`, or null where the line meets no ink. */
export function stemAt(glyph: Glyph, y: number): number | null {
  const widths = inkAt(glyph, y).map(([from, to]) => to - from);
  return widths.length ? Math.min(...widths) : null;
}
