import { describe, expect, it } from "vitest";
import { outlineGap } from "./fixtures";
import { mergeRing } from "./stacked";

const on = (x: number, y: number) => ({ x, y, on: true });
const off = (x: number, y: number) => ({ x, y, on: false });
const glyph = (ring: ReturnType<typeof on>[]) => ({ points: ring, ends: [ring.length - 1] });

describe("mergeRing", () => {
  it("leaves a contour with no points on each other as it is", () => {
    const ring = [on(0, 0), off(50, 100), off(150, 100), on(200, 0)];
    expect(mergeRing(ring)).toEqual(ring);
    const circle = [off(0, 50), off(50, 100), off(100, 50), off(50, 0)];
    expect(mergeRing(circle)).toEqual(circle);
  });

  it("merges a corner left sharp into its one point", () => {
    const ring = [on(0, 0), on(100, 0), off(100, 0), on(100, 0), on(100, 100)];
    expect(mergeRing(ring)).toEqual([on(0, 0), on(100, 0), on(100, 100)]);
  });

  it("turns two control points on one place into the on-curve point TrueType puts between them", () => {
    const ring = [on(0, 0), off(50, 80), off(50, 80), on(100, 0)];
    const merged = mergeRing(ring);
    expect(merged).toEqual([on(0, 0), on(50, 80), on(100, 0)]);
    expect(outlineGap(glyph(merged), glyph(ring))).toBe(0);
  });

  it("writes in the point TrueType puts after a control point that lies on its on-curve neighbour", () => {
    const ring = [on(0, 0), on(100, 0), off(100, 0), off(150, 50), on(100, 100)];
    const merged = mergeRing(ring);
    expect(merged).toEqual([on(0, 0), on(100, 0), on(125, 25), off(150, 50), on(100, 100)]);
    expect(outlineGap(glyph(merged), glyph(ring))).toBe(0);
  });

  it("rounds a written-in point halfway between two units to the nearest one", () => {
    // A serif folded into its stem: the two control points at its foot lie on each other.
    const ring = [on(300, 0), off(249, 3), off(188, 2), off(188, 2), on(188, 1)];
    const merged = mergeRing(ring);
    expect(merged).toEqual([on(300, 0), off(249, 3), on(219, 3), on(188, 2), on(188, 1)]);
    expect(outlineGap(glyph(merged), glyph(ring))).toBeLessThanOrEqual(Math.SQRT1_2);
  });

  it("merges again where a point written in lands on its neighbour", () => {
    // The point TrueType puts at 563.5 is written in at 564, on the control point after it.
    const ring = [on(500, 100), on(563, 192), off(563, 192), off(564, 192), on(565, 192), on(600, 100)];
    const merged = mergeRing(ring);
    expect(merged).toEqual([on(500, 100), on(563, 192), on(564, 192), on(565, 192), on(600, 100)]);
    expect(outlineGap(glyph(merged), glyph(ring))).toBeLessThanOrEqual(Math.SQRT1_2);
  });

  it("merges across the contour's start, and never empties it", () => {
    expect(mergeRing([on(5, 5), on(0, 0), on(100, 0), on(5, 5)])).toEqual([on(0, 0), on(100, 0), on(5, 5)]);
    expect(mergeRing([on(5, 5), off(5, 5), on(5, 5)])).toEqual([on(5, 5)]);
  });
});
