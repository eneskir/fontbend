import { describe, expect, it } from "vitest";
import { onPaper } from "./backdrop";

/** 100 by 100 pixels, each as `at` says: brightness and opacity. */
const laid = (at: (x: number, y: number) => readonly [number, number]) => {
  const data = new Uint8ClampedArray(40000);
  for (let i = 0; i < 10000; i++) { const [v, a] = at(i % 100, Math.floor(i / 100)); data.set([v, v, v, a], i * 4); }
  onPaper(data, 100, 100);
  return (x: number, y: number) => data[(y * 100 + x) * 4]!;
};
const stroke = (x: number, y: number) => x >= 40 && x < 60 && y >= 20 && y < 80;

describe("a picture with see-through parts", () => {
  it("keeps a dark letter on its light card", () => {
    const at = laid((x, y) => (Math.min(x, y, 99 - x, 99 - y) < 1 ? [0, 0] : [stroke(x, y) ? 0 : 255, 255]));
    expect([at(50, 50), at(10, 50), at(0, 0)]).toEqual([0, 255, 255]);
  });
  it("reads a letter on no ground where it is opaque, light or dark", () => {
    for (const v of [255, 0, 130]) {
      const at = laid((x, y) => (stroke(x, y) ? [v, 255] : [0, 0]));
      expect([at(50, 50), at(10, 50)]).toEqual([0, 255]);
    }
  });
});
