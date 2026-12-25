import { describe, expect, it } from "vitest";
import type { Segment } from "../core/glyf";
import { pixels } from "./pixels";

const loop = (...at: [number, number][]): Segment[] => at.map(([x0, y0], i) => { const [x1, y1] = at[(i + 1) % at.length]!; return { x0, y0, cx: null, cy: null, x1, y1 }; });
const BLACK = [0, 0, 0] as const, HERE = { x: 0, y: 10, size: 1 };
const ink = (p: ReturnType<typeof pixels>) => { let sum = 0; for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) sum += 1 - p.at(x, y)[0] / 255; return sum; };

describe("shapes filled into pixels", () => {
  it("darken a pixel by the share of it they cover", () => {
    const p = pixels(10, 10);
    p.fill([loop([2, 2], [2, 6], [5.5, 6], [5.5, 2])], HERE, BLACK);
    expect([p.at(1, 5)[0], p.at(2, 5)[0], p.at(4, 5)[0], p.at(5, 5)[0], p.at(6, 5)[0], p.at(3, 3)[0], p.at(3, 8)[0]]).toEqual([255, 0, 0, 128, 255, 255, 255]);
    expect(ink(p)).toBeCloseTo(14, 1);
  });

  it("leave a hole that runs the other way empty, and count ink over ink once", () => {
    const p = pixels(20, 10), box = (x: number, a: number, b: number): [number, number][] => [[x + a, a], [x + a, b], [x + b, b], [x + b, a]];
    p.fill([loop(...box(0, 1, 9)), loop(...box(0, 3, 7).reverse())], HERE, BLACK);
    expect(ink(p)).toBeCloseTo(48, 1);
    p.fill([loop(...box(10, 1, 6)), loop(...box(10, 3, 9))], HERE, BLACK);
    expect(ink(p)).toBeCloseTo(48 + 25 + 36 - 9, 1);
  });

  it("follow a curve, and slanted edges over many pixels", () => {
    const r = 40, q: Segment[] = Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4, b = a + Math.PI / 4, on = (t: number) => [50 + r * Math.cos(t), 50 + r * Math.sin(t)] as const, c = r / Math.cos(Math.PI / 8);
      return { x0: on(a)[0], y0: on(a)[1], cx: 50 + c * Math.cos(a + Math.PI / 8), cy: 50 + c * Math.sin(a + Math.PI / 8), x1: on(b)[0], y1: on(b)[1] };
    });
    const round = pixels(100, 100), flat = pixels(100, 100);
    round.fill([q], { x: 0, y: 100, size: 1 }, BLACK);
    // A curve may be a twentieth of a pixel off along its way.
    expect(Math.abs(ink(round) - Math.PI * r * r)).toBeLessThan(2 * Math.PI * r * 0.05);
    flat.fill([loop([3, 10], [97, 14.5], [97, 12])], { x: 0, y: 100, size: 1 }, BLACK);
    expect(ink(flat)).toBeCloseTo((94 * 2.5) / 2, 0);
  });

  it("are cut at the picture's edge, on every side", () => {
    const p = pixels(10, 10);
    p.fill([loop([-50, -50], [-50, 60], [60, 60], [60, -50])], HERE, BLACK);
    expect(ink(p)).toBe(100);
    p.fill([loop([100, 0], [100, 5], [110, 5], [110, 0])], HERE, [255, 0, 0]);
    expect(ink(p)).toBe(100);
  });

  it("are written as a PNG with its size and checked parts", () => {
    const p = pixels(3, 2, [1, 2, 3]), file = p.png((b) => b), v = new DataView(file.buffer);
    expect([...file.subarray(1, 4)].map((c) => String.fromCharCode(c)).join("")).toBe("PNG");
    expect([v.getUint32(16), v.getUint32(20)]).toEqual([3, 2]);
    // One byte before each row says it is written as it is.
    expect([...file.subarray(41, 61)]).toEqual([0, 1, 2, 3, 1, 2, 3, 1, 2, 3, 0, 1, 2, 3, 1, 2, 3, 1, 2, 3]);
  });

  it("draw a straight stroke as wide as asked", () => {
    const p = pixels(20, 20);
    p.stroke(2, 10, 18, 10, 2, BLACK);
    expect(ink(p)).toBeCloseTo(32, 1);
    expect(p.at(10, 9)[0]).toBe(0);
  });
});
