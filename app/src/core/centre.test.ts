import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { centreLines, type Stroke } from "./centre";
import { glyphMap } from "./cmap";
import { catalogFiles } from "./fixtures";
import { outline, type Glyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { polygons } from "./polygons";
import { readTables, view } from "./sfnt";
import type { Pt } from "./svg";
import { axisRanges } from "./variation";

const hb = await loadInstancer(await initWasm({}));
/** The font at its lightest, a letter at a time, in thousandths of an em. */
function light(id: string) {
  const file = catalogFiles.find(([f]) => f.startsWith(`${id}.`))![1], at = Object.fromEntries(axisRanges(readTables(file)).filter((a) => a.tag === "wght").map((a) => [a.tag, a.min]));
  const tables = readTables(hb.instance(file, at)), map = glyphMap(tables.get("cmap")!), em = view(tables.get("head")!).getUint16(18);
  return (c: string): Glyph => {
    const g = outline(tables, map.get(c.codePointAt(0)!)!)!;
    return { points: g.points.map((p) => ({ x: (p.x * 1000) / em, y: (p.y * 1000) / em, on: p.on })), ends: g.ends };
  };
}
/** Places along the stroke, close together. */
const along = (s: Stroke): Pt[] => s.curves.flatMap((c) => Array.from({ length: 41 }, (_, k) => {
  const t = k / 40, u = 1 - t, a = c.out ?? { x: c.from.x + (c.to.x - c.from.x) / 3, y: c.from.y + (c.to.y - c.from.y) / 3 }, b = c.in ?? { x: c.from.x + (2 * (c.to.x - c.from.x)) / 3, y: c.from.y + (2 * (c.to.y - c.from.y)) / 3 };
  const at = (p: number, q: number, r: number, w: number) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * w;
  return { x: at(c.from.x, a.x, b.x, c.to.x), y: at(c.from.y, a.y, b.y, c.to.y) };
}));
const inInk = (rings: readonly (readonly Pt[])[], p: Pt) => rings.reduce((turns, r) => turns + r.reduce((n, a, i) => {
  const b = r[(i + 1) % r.length]!;
  return a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x) ? n + (b.y > a.y ? 1 : -1) : n;
}, 0), 0) !== 0;

describe("centreLines", () => {
  const inter = light("inter");

  it("draws straight strokes as single straight lines", () => {
    const h = centreLines(inter("H"), 1000);
    expect(h.map((s) => s.curves.length)).toEqual([1, 1, 1]);
    expect(h.every((s) => !s.closed && !s.curves[0]!.out)).toBe(true);
    // Two that cross on the slant, which thinning can lose.
    const x = centreLines(inter("×"), 1000);
    expect(x.map((s) => s.curves.length)).toEqual([1, 1]);
  });

  it("closes a round on itself and gives a dot a ring of its own", () => {
    expect(centreLines(inter("O"), 1000).map((s) => s.closed)).toEqual([true]);
    const i = centreLines(inter("i"), 1000), dot = i.find((s) => s.closed)!;
    expect(i).toHaveLength(2);
    expect(Math.min(...along(dot).map((p) => p.y))).toBeGreaterThan(Math.max(...along(i.find((s) => !s.closed)!).map((p) => p.y)));
  });

  it("keeps a corner sharp", () => {
    const [v] = centreLines(inter("V"), 1000);
    expect(v!.curves).toHaveLength(2);
    expect(v!.curves.every((c) => !c.out)).toBe(true);
  });

  it.each(["inter", "fraunces", "caveat", "recursive", "big-shoulders"])("%s: follows every stroke and stays in the ink", (id) => {
    const letter = light(id), wrong: string[] = [];
    for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&@?!%#€×") {
      const glyph = letter(c), rings = polygons(glyph), line = centreLines(glyph, 1000).flatMap(along);
      const out = line.filter((p) => !inInk(rings, p) && !rings.some((r) => r.some((a, i) => { const b = r[(i + 1) % r.length]!, d = Math.hypot(b.x - a.x, b.y - a.y) || 1, t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (d * d))); return Math.hypot(a.x + t * (b.x - a.x) - p.x, a.y + t * (b.y - a.y) - p.y) < 8; })));
      if (out.length > line.length / 50) wrong.push(`${c}: ${out.length} of ${line.length} places outside the ink`);
      // The edge is never far from the line: no stroke was lost.
      const far = Math.max(...rings.flat().map((p) => Math.min(...line.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))));
      if (far > (id === "fraunces" || id === "caveat" ? 110 : 60)) wrong.push(`${c}: the edge is ${Math.round(far)} from the line`);
    }
    expect(wrong).toEqual([]);
  });
});
