import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { donorLetters } from "./addScript";
import { letterDots } from "./dots";
import { readDrawings, writeCmap } from "./draw";
import { drawEffect } from "./effects";
import { needed } from "./fewest";
import { fillFont } from "./fill";
import { catalogFiles } from "./fixtures";
import { glyphData, outline, segments, type Glyph } from "./glyf";
import { writeGlyphs } from "./newaxes";
import { pointAt, region } from "./planar";
import { seedVariable } from "./seed";
import { readTables, view, writeFont } from "./sfnt";
import { setTurn } from "./shapeEdit";
import { drawnOutline, shapesOf, type Shape } from "./shapes";
import { thicken } from "./thicken";
import { inkIn, letterAt, shapesIn } from "./trace";
import { encodeComposite, encodeSimple, readSource, slant, transformFont } from "./transform";
import { variableGlyph } from "./variation";

type Ring = readonly (readonly [number, number, boolean?])[];
const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
const inter = file("inter"), tables = readTables(inter), gid = (c: string, t = tables) => glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!;
const box = (l: number, b: number, r: number, t: number): Ring => [[l, b], [l, t], [r, t], [r, b]], hole = (...at: Parameters<typeof box>): Ring => [...box(...at)].reverse();
const glyph = (...rings: Ring[]): Glyph => { let n = 0; return { points: rings.flat().map(([x, y, on = true]) => ({ x, y, on })), ends: rings.map((r) => (n += r.length) - 1) }; };
/** Inter without its variations, each glyph of `drawn` as given. */
function fixed(drawn: Record<string, Uint8Array>): Uint8Array {
  const t = new Map([...tables].filter(([tag]) => !["fvar", "avar", "gvar", "HVAR", "MVAR", "STAT", "GDEF", "GPOS"].includes(tag))), out = new Map(t);
  writeGlyphs(t, out, new Map(Object.entries(drawn).map(([c, data]) => [gid(c), { data, lsb: view(data).getInt16(2) }])));
  return writeFont(inter, out);
}
const part = (of: string, dx: number, dy: number) => ({ gid: gid(of), dx, dy, m: [1, 0, 0, 1] as const, flags: 2 });
/** How often the outline turns around a point, along its points. */
const turns = (g: Glyph, x: number, y: number) => segments(g).flat().reduce((n, s) => (s.y0 > y) === (s.y1 > y) || s.x0 + ((y - s.y0) * (s.x1 - s.x0)) / (s.y1 - s.y0) < x ? n : n + (s.y1 > s.y0 ? 1 : -1), 0);

describe("letters of unusual shape", () => {
  it("get a stencil bridge at every counter, also where a narrow one stands beside the line of a wide one", () => {
    const f = fixed({ B: encodeSimple(glyph(box(0, 0, 1400, 1400), hole(100, 100, 1240, 600), hole(120, 800, 360, 1240)), true) });
    const cut = outline(readTables(drawEffect(f, { id: "stencil", values: [45] })), gid("B"))!;
    // The counter is open to the outside: nothing goes around its middle, and it is no ring of its own.
    const rings = cut.ends.map((end, i) => cut.points.slice(i ? cut.ends[i - 1]! + 1 : 0, end + 1));
    expect(rings.some((r) => r.every((p) => p.x >= 119 && p.x <= 361 && p.y >= 799 && p.y <= 1241))).toBe(false);
  });

  it("keep a small counter open inside a wide inline", () => {
    const f = fixed({ O: encodeSimple(glyph(box(0, 0, 720, 720), hole(300, 300, 420, 420)), true) });
    for (const width of [50, 60, 70]) expect(turns(outline(readTables(drawEffect(f, { id: "inline", values: [width] })), gid("O"))!, 361, 361), String(width)).toBe(0);
  });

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

  it("get as much wider with an accent as without it when bold, each keeping its own width", () => {
    const f = fixed({}), t = readTables(f);
    for (const c of "ÌÎÏĥ") { const d = view(glyphData(t, gid(c))!); d.setUint16(10, d.getUint16(10) & ~0x200); }
    const look = donorLetters(thicken(seedVariable(writeFont(f, t)))!), wide = (c: string) => look.at([16384])(c)!.advance - look.at([0])(c)!.advance;
    expect(wide("I")).toBeGreaterThan(0);
    expect([..."ÌÎÏ"].map(wide)).toEqual([wide("I"), wide("I"), wide("I")]);
    expect(wide("ĥ")).toBe(wide("h"));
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

  it("have square dots with clean corners at every weight and size", () => {
    const draw = variableGlyph(letterDots(inter)!, "i".charCodeAt(0))!;
    for (const wght of [100, 250, 400, 900]) for (const DOTZ of [50, 100, 200]) {
      const g = draw({ wght, DOTS: 100, DOTZ }), dot = segments(g).at(-1)!, xs = dot.flatMap((s) => [s.x0, s.x1]), ys = dot.flatMap((s) => [s.y0, s.y1]);
      const [l, r, b, t] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const least = Math.min(...dot.flatMap((s) => Array.from({ length: 20 }, (_, i) => pointAt(s, i / 20))).map((p) => Math.max(Math.abs(2 * p.x - l - r) / (r - l), Math.abs(2 * p.y - b - t) / (t - b))));
      expect(least, `${wght} ${DOTZ}`).toBeGreaterThan(0.96);
      expect(Math.max(...dot.flatMap((s) => Array.from({ length: 20 }, (_, i) => pointAt(s, i / 20))).map((p) => Math.max(p.x - r, l - p.x, p.y - t, b - p.y))), `${wght} ${DOTZ}`).toBeLessThan(5);
    }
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
