import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { readDrawings, writeCmap } from "./draw";
import { needed } from "./fewest";
import { fillFont } from "./fill";
import { catalogFiles } from "./fixtures";
import { glyphData, segments, type Glyph } from "./glyf";
import { writeGlyphs } from "./newaxes";
import { region } from "./planar";
import { seedVariable } from "./seed";
import { readTables, view, writeFont } from "./sfnt";
import { setTurn } from "./shapeEdit";
import { drawnOutline, shapesOf, type Shape } from "./shapes";
import { inkIn, letterAt, shapesIn } from "./trace";
import { encodeComposite, encodeSimple, readSource, slant, transformFont } from "./transform";

type Ring = readonly (readonly [number, number, boolean?])[];
const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
const inter = file("inter"), tables = readTables(inter), gid = (c: string, t = tables) => glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!;
const box = (l: number, b: number, r: number, t: number): Ring => [[l, b], [l, t], [r, t], [r, b]];
const glyph = (...rings: Ring[]): Glyph => { let n = 0; return { points: rings.flat().map(([x, y, on = true]) => ({ x, y, on })), ends: rings.map((r) => (n += r.length) - 1) }; };
/** Inter without its variations, each glyph of `drawn` as given. */
function fixed(drawn: Record<string, Uint8Array>): Uint8Array {
  const t = new Map([...tables].filter(([tag]) => !["fvar", "avar", "gvar", "HVAR", "MVAR", "STAT", "GDEF", "GPOS"].includes(tag))), out = new Map(t);
  writeGlyphs(t, out, new Map(Object.entries(drawn).map(([c, data]) => [gid(c), { data, lsb: view(data).getInt16(2) }])));
  return writeFont(inter, out);
}
const part = (of: string, dx: number, dy: number) => ({ gid: gid(of), dx, dy, m: [1, 0, 0, 1] as const, flags: 2 });

describe("letters of unusual shape", () => {
  it("keep a curved hole when they are taken apart to be edited, whichever way it lies", () => {
    for (const d of ["M0 200L200 0L800 0L1000 200L1000 700L800 900L200 900L0 700ZM10 450Q500 1330 990 450Q500 -430 10 450Z", "M200 0L0 200L0 800L200 1000L700 1000L900 800L900 200L700 0ZM450 10Q1330 500 450 990Q-430 500 450 10Z"]) {
      const { shapes, advance } = shapesOf({ d, advance: 1100 })!;
      expect(shapes.map((s) => s.ink)).toEqual(["add", "cut"]);
      expect(drawnOutline({ shapes, advance })!.d.match(/M/g)).toHaveLength(2);
    }
  });

  it("are cut where two curves meet by less than their chords show", () => {
    const area = (x: number) => {
      const [a, b] = segments(glyph([[0, 0], [900, 500, false], [200, 1000], [-100, 1000], [-100, 0]], [[x, 0], [x + 1, 500, false], [x, 1000], [800, 1000], [800, 0]])) as [ReturnType<typeof segments>[0], ReturnType<typeof segments>[0]];
      const size = (c: readonly (readonly { x0: number; y0: number; cx: number | null; cy: number | null; x1: number; y1: number }[])[]) => c.flat().reduce((n, s) => n + (s.x0 * s.y1 - s.x1 * s.y0) / 2 + (s.cx === null ? 0 : ((s.cx - s.x0) * (s.y1 - s.y0) - (s.cy! - s.y0) * (s.x1 - s.x0)) / 3), 0);
      return Math.abs(size([a])) - Math.abs(size(region([[a], [b]], ([p, q]) => !!p && !q)!));
    };
    const off = [498, 499, 500, 501, 502, 503].map(area);
    for (const [i, a] of off.entries()) if (i) { expect(a).toBeGreaterThan(0); expect(a).toBeLessThan(off[i - 1]!); }
  });

  it("turn smooth at a point both of whose neighbours are one", () => {
    const shapes: Shape[] = [{ ink: "add", nodes: [{ x: 100, y: 300 }, { x: 700, y: 300, in: { x: 700, y: 700 }, out: { x: 700, y: -100 } }] }], at = setTurn(shapes, { shape: 0, node: 0 }, "smooth")[0]!.nodes[0]!;
    expect(Math.hypot(at.in!.x - at.x, at.in!.y - at.y)).toBeGreaterThan(50);
    expect([at.in!.x + at.out!.x, at.in!.y + at.out!.y]).toEqual([2 * at.x, 2 * at.y]);
  });

  it("have ı and í made of an i whose dot is lifted from the line", () => {
    const made = (y: number) => {
      const map = new Map(glyphMap(tables.get("cmap")!));
      map.delete(0x131); map.delete(0xed);
      const i = encodeComposite([part("l", 0, 0), part(".", 0, 1280 - y)]), v = view(i);
      [200, 0, 400, 1480].forEach((n, k) => v.setInt16(2 + 2 * k, n));
      const f = fixed({ i, l: encodeSimple(glyph(box(200, 0, 400, 1000)), false), ".": encodeSimple(glyph(box(200, y, 400, y + 200)), false) });
      const after = readTables(fillFont(writeFont(f, new Map(readTables(f)).set("cmap", writeCmap(null, map))))), there = glyphMap(after.get("cmap")!);
      return ["ı", "í"].map((c) => there.has(c.codePointAt(0)!));
    };
    expect(made(1280)).toEqual([true, true]);
    expect(made(0)).toEqual([true, true]);
  });

  it("are refused where a part would land beyond what a font holds", () => {
    const B = encodeComposite([part("l", 32000, 5000)]);
    [100, 0, 200, 500].forEach((n, k) => view(B).setInt16(2 + 2 * k, n));
    const f = seedVariable(fixed({ B, l: encodeSimple(glyph(box(-31900, -5000, -31800, -4500)), false) }));
    const lean = () => { const s = readSource(glyphData(readTables(transformFont(f, slant(f, 9))), gid("B"))); return s.kind === "composite" ? s.parts[0]!.dx : 0; };
    expect(lean).toThrow("no longer fits");
  });

  it("keep a small dot when traced, and leave out a speck in the ink", () => {
    const data = new Uint8Array(10000).fill(255), paint = (l: number, t: number, r: number, b: number, v: number) => { for (let y = t; y < b; y++) data.fill(v, y * 100 + l, y * 100 + r); };
    paint(40, 30, 60, 90, 0); paint(48, 20, 51, 25, 0); paint(50, 50, 52, 52, 255);
    const ink = inkIn({ width: 100, height: 100, data })!, shapes = shapesIn(ink, letterAt(ink, { x: 45, y: 60 }, 1), { x: 300, y: 300, k: 10, a: 0 });
    expect(shapes.map((s) => s.ink)).toEqual(["add", "add"]);
  });

  it("are refused where they lie too far out to be told apart", () => {
    expect(readDrawings("41.400.M10000000000000000 0L10000000000000000 300L10000000000000300 300Z")).toBeNull();
    expect(readDrawings("41.400.M-9000 0L0 300L9000 0Z")).not.toBeNull();
  });

  it("have a straight edge of many points read at once", () => {
    const n = 4000, edge = segments(glyph([...Array.from({ length: n }, (_, i) => [i, 0] as const), [n - 1, 400], [0, 400]]))[0]!, began = performance.now();
    expect(needed(edge)).toBe(4);
    expect(performance.now() - began).toBeLessThan(1000);
  });
});
