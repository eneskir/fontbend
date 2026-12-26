import { describe, expect, it } from "vitest";
import type { Drawing } from "./draw";
import { KIT, kitDrawings, kitLetters } from "./kit";
import { boxOf, inkBoxOf } from "./shapeEdit";
import { drawnOutline, type Shape } from "./shapes";

const poly = (...points: readonly (readonly [number, number])[]): Shape => ({ ink: "add", nodes: points.map(([x, y]) => ({ x, y })) });
const box = (l: number, b: number, r: number, t: number, ink: Shape["ink"] = "add"): Shape => ({ ink, nodes: [{ x: l, y: b }, { x: l, y: t }, { x: r, y: t }, { x: r, y: b }] });
const drawing = (advance: number, ...shapes: Shape[]): Drawing => ({ ...drawnOutline({ shapes, advance })!, shapes });
/** A comma with a tail to the left, so a turned one can be told from it. */
const comma = drawing(200, poly([40, -120], [80, 100], [160, 100], [160, 0]));
const made = (own: Record<string, Drawing>, c: string) => kitLetters(KIT, own, [c]).get(c)!;
const size = (shapes: readonly Shape[]) => { const b = inkBoxOf(shapes)!; return [Math.round(b.r - b.l), Math.round(b.t - b.b)]; };

describe("signs that follow the ones drawn by hand", () => {
  it("makes the quotes from the comma: raised to the capitals, turned to open, twice for the double ones", () => {
    const own = { ",": comma }, close = made(own, "’").shapes, open = made(own, "‘").shapes;
    expect(close).toHaveLength(1);
    expect(boxOf(close)!.t).toBe(700);
    expect(size(close)).toEqual([120, 220]);
    // The narrow end is at the foot of one and at the head of the other.
    const at = (shapes: readonly Shape[], y: number) => shapes[0]!.nodes.filter((p) => p.y === y).length;
    expect([at(close, 480), at(open, 700)]).toEqual([1, 1]);
    expect(made(own, "“").shapes).toHaveLength(2);
    expect(size(made(own, "‚").shapes)).toEqual([120, 220]);
    // A quote drawn by hand is the one the others come from.
    expect(size(made({ ...own, "’": drawing(100, box(20, 500, 60, 700)) }, "”").shapes.slice(0, 1))).toEqual([40, 200]);
  });

  it("turns a bracket to face the one drawn, whichever it was", () => {
    const bracket = drawing(200, box(60, -60, 100, 740), box(60, 700, 180, 740), box(60, -60, 180, -20));
    const right = made({ "[": bracket }, "]").shapes, left = made({ "]": bracket }, "[").shapes;
    for (const shapes of [right, left]) {
      const all = boxOf(shapes)!, upright = boxOf(shapes.slice(0, 1))!;
      expect([upright.r, upright.r - upright.l]).toEqual([all.r, 40]);
    }
  });

  it("makes the colon, the dots and the raised dot from the point", () => {
    const own = { ".": drawing(140, box(40, 0, 100, 60)), x: drawing(400, box(40, 0, 360, 480)) };
    const colon = made(own, ":").shapes;
    expect(colon.map((s) => boxOf([s])!).map((b) => [b.b, b.t])).toEqual([[0, 60], [420, 480]]);
    expect(made(own, "…").shapes.map((s) => boxOf([s])!.l - boxOf(made(own, "…").shapes)!.l)).toEqual([0, 140, 280]);
    expect(boxOf(made(own, "·").shapes)!.b).toBe(210);
  });

  it("draws small figures, © and the like from the figures and letters drawn", () => {
    const own = { 1: drawing(300, box(100, 0, 200, 700)), C: drawing(500, box(60, 0, 440, 700), box(160, 200, 500, 500, "cut")) };
    const one = size(made(own, "¹").shapes);
    // A little heavier than the figure at that size, or it would look thin.
    expect(one[0]).toBeGreaterThan(58);
    expect(one[0]).toBeLessThan(85);
    expect(Math.abs(one[1]! - 700 * 0.58)).toBeLessThan(12);
    // The opening of C reaches past it and must not cut the ring.
    const ring = (o: Record<string, Drawing>) => inkBoxOf(made(o, "©").shapes)!;
    expect(ring(own)).toEqual(ring({}));
    expect(kitDrawings(KIT, own, "©")["©"]).not.toEqual(kitDrawings(KIT, {}, "©")["©"]);
  });

  it("sets two letters in one place as they stand side by side", () => {
    const own = { I: drawing(180, box(40, 0, 140, 700)), J: drawing(260, box(30, 0, 200, 700)) }, both = made(own, "Ĳ").shapes.map((s) => boxOf([s])!);
    expect(both[1]!.l - both[0]!.r).toBe(70);
  });

  it("leaves the alphabet's signs alone where nothing they are made of was drawn", () => {
    const own = { k: drawing(400, box(40, 0, 360, 740)) };
    expect(kitDrawings(KIT, own, "’“]:…·½©ĳ")).toEqual(kitDrawings(KIT, {}, "’“]:…·½©ĳ"));
  });
});
