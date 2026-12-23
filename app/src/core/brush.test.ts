import { describe, expect, it } from "vitest";
import { strokeShape, type Touch } from "./brush";
import { boxOf } from "./shapeEdit";
import { drawnOutline } from "./shapes";

const way = (at: (t: number) => readonly [number, number], wide: (t: number) => number = () => 1): Touch[] => Array.from({ length: 50 }, (_, i) => { const [x, y] = at(i / 49); return { x, y, wide: wide(i / 49) }; });

describe("a brush's stroke", () => {
  it("is a bar with round ends where the hand went straight", () => {
    const shape = strokeShape(way((t) => [100, 100 + 500 * t]), 80, "add")!;
    expect(shape.nodes).toHaveLength(6);
    const { l, r, b, t } = boxOf([shape])!;
    for (const [got, want] of [[l, 60], [r, 140], [b, 60], [t, 640]] as const) expect(Math.abs(got - want)).toBeLessThanOrEqual(2);
  });

  it("is a dot where the hand stayed", () => {
    const { l, r, b, t } = boxOf([strokeShape([{ x: 300, y: 200, wide: 1 }], 60, "cut")!])!;
    expect([l, r, b, t]).toEqual([270, 330, 170, 230]);
  });

  it("grows with the pressure", () => {
    const { b, t } = boxOf([strokeShape(way((s) => [500 * s, 0], (s) => 0.5 + s), 100, "add")!])!;
    expect(t - b).toBeGreaterThan(130);
    const start = boxOf([strokeShape(way((s) => [500 * s, 0], () => 0.5), 100, "add")!])!;
    expect(start.t - start.b).toBeLessThan(55);
  });

  it("draws every way in few points, also where it crosses itself or turns sharply", () => {
    const ways = [way((t) => [300 + 200 * Math.cos(7 * t), 350 + 250 * Math.sin(7 * t)]), way((t) => (t < 0.5 ? [100 + 400 * t, 100 + 1000 * t] : [300 + 400 * (t - 0.5), 600 - 1000 * (t - 0.5)])), way((t) => [100 + 400 * t + 120 * Math.sin(14 * t), 300 + 160 * Math.cos(14 * t)])];
    for (const touches of ways) for (const width of [20, 80, 160]) {
      const shape = strokeShape(touches, width, "add")!;
      expect(shape.nodes.length).toBeLessThanOrEqual(32);
      expect(shape.nodes.every((n) => Number.isInteger(n.x) && Number.isInteger(n.y))).toBe(true);
      expect(drawnOutline({ shapes: [shape], advance: 600 })?.d).toMatch(/^M.*Z$/);
    }
  });

  it("draws nothing without a touch", () => { expect(strokeShape([], 80, "add")).toBeNull(); });
});
