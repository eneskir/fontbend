import { describe, expect, it } from "vitest";
import { KIT, kitLetters } from "./kit";
import { withDotless } from "./ownAccents";
import { drawnOutline, type Shape } from "./shapes";

describe("letters that follow the ones drawn by hand", () => {

  it("gives ı, í and ï the user's i without its dot, unless they drew ı too", () => {
    const box = (l: number, b: number, r: number, t: number): Shape => ({ ink: "add", nodes: [{ x: l, y: b }, { x: l, y: t }, { x: r, y: t }, { x: r, y: b }] });
    const drawing = (...shapes: Shape[]) => ({ ...drawnOutline({ shapes, advance: 300 })!, shapes }), i = drawing(box(60, 0, 240, 500), box(60, 600, 240, 750));
    const own = withDotless({ i });
    expect(own.ı!.shapes).toEqual([i.shapes[0]]);
    expect(own.ı!.advance).toBe(300);
    expect(withDotless({ i, ı: i }).ı).toBe(i);
    expect(withDotless({ i: drawing(box(60, 0, 240, 750)) }).ı).toBeUndefined();
    const letters = kitLetters(KIT, own, "íł");
    expect(letters.get("í")!.shapes[0]).toMatchObject(i.shapes[0]!);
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
