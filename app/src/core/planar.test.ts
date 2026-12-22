import { describe, expect, it } from "vitest";
import type { Segment } from "./glyf";
import { grown, inset, reversed, united, type Contours } from "./planar";

/** A box, its ink on the left of its edge. */
const box = (l: number, b: number, r: number, t: number): Segment[] => {
  const p = [[l, b], [r, b], [r, t], [l, t]] as const;
  return p.map(([x0, y0], i) => { const [x1, y1] = p[(i + 1) % 4]!; return { x0, y0, cx: null, cy: null, x1, y1 }; });
};
/** The area closed in, by the shoelace rule on straight contours: ink counts up, a hole down. */
const area = (contours: Contours | null) => contours!.flat().reduce((n, s) => n + (s.x0 * s.y1 - s.x1 * s.y0) / 2, 0);

describe("planar regions", () => {
  it("joins boxes that overlap into one shape", () => {
    const one = united([box(0, 0, 100, 40), box(60, 0, 100, 200)]);
    expect(one).toHaveLength(1);
    expect(area(one)).toBeCloseTo(100 * 40 + 40 * 160, 0);
  });

  it("joins boxes that share a side, and leaves apart ones alone", () => {
    expect(united([box(0, 0, 50, 50), box(50, 0, 100, 50)])).toHaveLength(1);
    expect(united([box(0, 0, 50, 50), box(80, 0, 100, 50)])).toHaveLength(2);
  });

  it("keeps a hole, running the other way", () => {
    const ring = united([box(0, 0, 100, 100), ...reversed([box(30, 30, 70, 70)])]);
    expect(ring).toHaveLength(2);
    expect(area(ring)).toBeCloseTo(100 * 100 - 40 * 40, 0);
    expect(area(inset(ring!, 10))).toBeCloseTo(80 * 80 - 60 * 60, 0);
  });

  it("moves an edge in, and leaves nothing of a stroke thinner than twice as much", () => {
    expect(area(inset([box(0, 0, 100, 60)], 20))).toBeCloseTo(60 * 20, 0);
    expect(inset([box(0, 0, 100, 30)], 20)).toEqual([]);
  });

  it("drops the thin arm of an L and keeps the thick one", () => {
    const left = inset(united([box(0, 0, 200, 30), box(0, 0, 80, 200)])!, 20);
    expect(left).toHaveLength(1);
    expect(Math.max(...left!.flat().map((s) => s.x0))).toBeLessThan(81);
  });

  it("moves an edge out, corners kept, so in and out again gives the shape back", () => {
    expect(area(grown([box(0, 0, 100, 60)], 10))).toBeCloseTo(120 * 80, 0);
    expect(area(grown(inset([box(0, 0, 100, 60)], 10)!, 10))).toBeCloseTo(100 * 60, 0);
  });
});
