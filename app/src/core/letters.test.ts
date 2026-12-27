import { describe, expect, it } from "vitest";
import { fraunces, inter, recursive } from "./fixtures";
import { fewer } from "./fewest";
import { lettersOf, pairsOf } from "./letters";
import { pointAt, type Contours } from "./planar";
import { boxOf } from "./shapeEdit";
import { readTables, writeFont } from "./sfnt";
import { edgeOf, inkOf, shapesFrom } from "./shapes";

const area = (contours: Contours) => Math.abs(contours.flat().reduce((n, s) => n + (s.x0 * s.y1 - s.x1 * s.y0) / 2, 0));
/** Short straight pieces along the edge. */
const pieces = (contours: Contours) => contours.flat().flatMap((s) => Array.from({ length: 12 }, (_, k) => [pointAt(s, k / 12), pointAt(s, (k + 1) / 12)] as const));
/** The furthest any place on one edge lies from the other, in thousandths of an em. */
const gap = (a: Contours, b: Contours) => {
  const [p, q] = [pieces(a), pieces(b)];
  const one = (from: typeof p, to: typeof p) => Math.max(...from.map(([f]) => Math.min(...to.map(([x, y]) => {
    const w = { x: y.x - x.x, y: y.y - x.y }, t = Math.min(1, Math.max(0, ((f.x - x.x) * w.x + (f.y - x.y) * w.y) / (w.x * w.x + w.y * w.y || 1)));
    return Math.hypot(f.x - x.x - w.x * t, f.y - x.y - w.y * t);
  }))));
  return Math.max(one(p, q), one(q, p));
};

describe("a font's letters", () => {
  it("are the ones the font shows at those values, where it swaps some", () => {
    const at = lettersOf(fraunces), n = (WONK: number) => inkOf(shapesFrom(at("n", { WONK, opsz: 144 })!).shapes)!;
    expect(gap(n(1), n(0))).toBeGreaterThan(20);
    expect(gap(inkOf(shapesFrom(at("o", { WONK: 1, opsz: 144 })!).shapes)!, inkOf(shapesFrom(at("o", { WONK: 0, opsz: 144 })!).shapes)!)).toBeLessThan(1);
  });

  it("are read at any weight, with the room they take", () => {
    const at = lettersOf(inter), light = at("H", { wght: 100 })!, heavy = at("H", { wght: 900 })!;
    expect(boxOf(shapesFrom(light).shapes)).toMatchObject({ b: 0, t: 728 });
    expect(area(heavy.ink)).toBeGreaterThan(area(light.ink) * 3);
    expect(heavy.advance).not.toBe(light.advance);
    expect(at("é", {})!.ink).toHaveLength(3);
    expect(at("漢", {})).toBeNull();
  });

  it("are read in a font without variations too", () => {
    const tables = readTables(inter);
    for (const tag of ["fvar", "gvar", "avar", "HVAR", "MVAR", "STAT"]) tables.delete(tag);
    const plain = lettersOf(writeFont(inter, tables)), at = lettersOf(inter);
    for (const c of "Hgé") expect(plain(c, {}), c).toEqual(at(c, {}));
  });

  it("are as wide as the font says", () => {
    // Recursive's fixed width: every letter 600.
    const at = lettersOf(recursive);
    for (const c of "imw") expect(at(c, { MONO: 1, wght: 800 })!.advance).toBeCloseTo(600, 0);
  });
});

describe("a font's own pair spacing", () => {
  it("is read in thousandths of an em, between the last sign of one and the next", () => {
    const at = pairsOf(inter);
    expect(at("A", "V")).toBeLessThan(-20);
    expect(at("HA", "V")).toBe(at("A", "V"));
    expect(at("H", "H")).toBe(0);
    expect(at("A", "漢")).toBe(0);
  });

  it("is none in a font without any", () => {
    const tables = readTables(inter);
    tables.delete("GPOS");
    expect(pairsOf(writeFont(inter, tables))("A", "V")).toBe(0);
  });
});

describe("a letter taken apart", () => {
  it("keeps its form in few points", () => {
    for (const [name, font] of [["fraunces", fraunces], ["inter", inter], ["recursive", recursive]] as const) {
      const at = lettersOf(font);
      for (const c of "aegosBRS58&") {
        const letter = at(c, {})!, { shapes } = shapesFrom(letter), made = inkOf(shapes)!;
        expect(gap(letter.ink, made), `${name} ${c}`).toBeLessThan(2.5);
        expect(shapes.flatMap((s) => s.nodes).length, `${name} ${c}`).toBeLessThan(letter.ink.flat().length);
      }
    }
  });

  it("draws a round with a point at each side", () => {
    const { shapes } = shapesFrom(lettersOf(inter)("o", {})!);
    expect(shapes.map((s) => s.ink)).toEqual(["add", "cut"]);
    for (const s of shapes) {
      expect(s.nodes.length).toBeLessThanOrEqual(8);
      expect(s.nodes.every((n) => n.smooth)).toBe(true);
    }
  });

  it("leaves straight edges as they are", () => {
    const square = edgeOf({ ink: "add", nodes: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] });
    expect(fewer(square).map((c) => c.from)).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]);
  });
});
