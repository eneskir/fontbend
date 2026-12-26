import { describe, expect, it } from "vitest";
import { KIT, kitLetters } from "./kit";
import { withDotless } from "./ownAccents";
import { boxOf } from "./shapeEdit";
import { drawnOutline, type Shape } from "./shapes";

const box = (l: number, b: number, r: number, t: number): Shape => ({ ink: "add", nodes: [{ x: l, y: b }, { x: l, y: t }, { x: r, y: t }, { x: r, y: b }] });

describe("letters that follow the ones drawn by hand", () => {
  it("hangs the user's own comma under ķ and ș, and turns it over ģ", () => {
    // A comma with a flat head and a point at its foot.
    const comma: Shape = { ink: "add", nodes: [{ x: 40, y: -100 }, { x: 40, y: 100 }, { x: 140, y: 100 }] }, own = { ",": { ...drawnOutline({ shapes: [comma], advance: 180 })!, shapes: [comma] } };
    const mark = (c: string, from: Parameters<typeof kitLetters>[1] = own) => kitLetters(KIT, from, [c]).get(c)!.shapes.at(-1)!;
    for (const c of "ķșģ") expect(mark(c).nodes.length).toBe(3);
    expect(boxOf([mark("ķ")])!.t).toBeCloseTo(boxOf([mark("ķ", {})])!.t, 0);
    expect(boxOf([mark("ģ")])!.b).toBeCloseTo(boxOf([mark("ģ", {})])!.b, 0);
    const feet = (c: string) => { const ys = mark(c).nodes.map((p) => p.y); return ys.filter((y) => y === Math.min(...ys)).length; };
    expect([feet("ķ"), feet("ș"), feet("ģ")]).toEqual([1, 1, 2]);
  });

  it("gives ı, í and ï the user's i without its dot, unless they drew ı too", () => {
    const drawing = (...shapes: Shape[]) => ({ ...drawnOutline({ shapes, advance: 300 })!, shapes }), i = drawing(box(60, 0, 240, 500), box(60, 600, 240, 750));
    const own = withDotless({ i });
    expect(own.ı!.shapes).toEqual([i.shapes[0]]);
    expect(own.ı!.advance).toBe(300);
    expect(withDotless({ i, ı: i }).ı).toBe(i);
    expect(withDotless({ i: drawing(box(60, 0, 240, 750)) }).ı).toBeUndefined();
    const letters = kitLetters(KIT, own, "íł");
    expect(letters.get("í")!.shapes[0]).toMatchObject(i.shapes[0]!);
  });

  it("keeps an accent as far from a letter drawn taller or lower as from the alphabet's", () => {
    const stem = (top: number) => { const shape: Shape = { ink: "add", nodes: [{ x: 50, y: 0 }, { x: 50, y: top }, { x: 200, y: top }, { x: 200, y: 0 }] }; return { ...drawnOutline({ shapes: [shape], advance: 250 })!, shapes: [shape] }; };
    const gap = (top: number, c: string, of: string, own = {}) => boxOf(kitLetters(KIT, { ...own, [of]: stem(top) }, [c]).get(c)!.shapes.slice(1))!.b - top, plain = boxOf(kitLetters(KIT, {}, ["l"]).get("l")!.shapes)!.t;
    const sign: Shape = { ink: "add", nodes: [{ x: 0, y: 600 }, { x: 0, y: 700 }, { x: 80, y: 700 }, { x: 80, y: 600 }] }, own = { "´": { ...drawnOutline({ shapes: [sign], advance: 80 })!, shapes: [sign] } };
    for (const more of [{}, own]) for (const by of [60, -60]) expect(gap(plain + by, "ĺ", "l", more)).toBeCloseTo(gap(plain, "ĺ", "l", more), 0);
    // Over a small letter the user's own sign stands where they drew it.
    expect(gap(540, "í", "ı", own)).toBe(60);
    // One below stays where it is.
    expect(boxOf(kitLetters(KIT, { l: stem(plain + 60) }, ["ļ"]).get("ļ")!.shapes)!.b).toBe(boxOf(kitLetters(KIT, { l: stem(plain) }, ["ļ"]).get("ļ")!.shapes)!.b);
  });

  it("sets an accent over the middle of the ink that is left where a letter was cut back", () => {
    const c: Shape[] = [box(50, 0, 550, 500), { ...box(300, -20, 600, 520), ink: "cut" }], own = { c: { ...drawnOutline({ shapes: c, advance: 320 })!, shapes: c } };
    const accent = boxOf(kitLetters(KIT, own, "ĉ").get("ĉ")!.shapes.slice(2))!;
    expect((accent.l + accent.r) / 2).toBeCloseTo(175, -1);
  });

  it("puts the strokes and signs of đ, ł, ø and the like on the user's letter", () => {
    const pairs = { ď: "d", ľ: "l", Ľ: "L", ť: "t", đ: "d", Đ: "D", Ð: "D", Ł: "L", ł: "l", Ŀ: "L", ŀ: "l", ø: "o", Ø: "O", Ħ: "H", ħ: "h", Ŧ: "T", ŧ: "t" };
    const shape: Shape = { ink: "add", nodes: [{ x: 50, y: 0 }, { x: 50, y: 700 }, { x: 350, y: 700 }, { x: 350, y: 0 }] }, mine = { ...drawnOutline({ shapes: [shape], advance: 400 })!, shapes: [shape] };
    for (const [c, of] of Object.entries(pairs)) {
      const made = kitLetters(KIT, { [of]: mine }, [c]).get(c)!, [first, ...more] = made.shapes, plain = kitLetters(KIT, {}, [c, of]);
      expect(first!.nodes[2]!.x - first!.nodes[0]!.x, c).toBe(300);
      expect(more.length, c).toBeGreaterThan(0);
      expect(made.advance - 400, c).toBe(plain.get(c)!.advance - plain.get(of)!.advance);
    }
  });
});
