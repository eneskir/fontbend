import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import files from "./photo.fixture.json";
import { photoOf } from "./photo";

const W = 43, H = 30;
const bytesOf = (name: keyof typeof files) => Uint8Array.from(atob(files[name]), (c) => c.charCodeAt(0));
const read = (name: keyof typeof files) => photoOf(bytesOf(name), (b) => new Uint8Array(inflateSync(b)));
/** What the pictures show: light that grows to the right, a dark disc, a red corner. */
const light = (x: number, y: number) => (x > 34 && y > 21 ? 101.86 : Math.hypot(x - 14, y - 15) < 8 ? 30 : 110 + 3 * x);
/** How far a picture is from that, on average and at most, away from the edges a JPEG blurs. */
const off = (data: Uint8Array) => {
  let sum = 0, n = 0, most = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (Math.abs(Math.hypot(x - 14, y - 15) - 8) < 2.5 || (x > 31 && y > 18)) continue;
    const d = Math.abs(data[y * W + x]! - light(x, y));
    sum += d; n++; most = Math.max(most, d);
  }
  return { mean: sum / n, most };
};

describe("a photo's brightness", () => {
  it("comes from a JPEG of any usual kind", () => {
    for (const name of ["baseline", "progressive", "restarts", "grey"] as const) {
      const { width, height, data } = read(name), { mean, most } = off(data);
      expect([name, width, height, mean < 2, most < 14]).toEqual([name, W, H, true, true]);
    }
    // The same picture, packed another way.
    expect(read("progressive").data).toEqual(read("baseline").data);
  });

  it("comes from a PNG, with paper where nothing covers it", () => {
    expect(off(read("png").data).most).toBeLessThan(1);
    expect(Math.abs(read("png").data[H * W - 1]! - light(W - 1, H - 1))).toBeLessThan(1);
    expect(read("clear").data[0]).toBe(255);
    expect(read("clear").data.slice(1)).toEqual(read("png").data.slice(1));
    expect(off(read("palette").data).mean).toBeLessThan(3);
    const bits = read("bits").data;
    expect([bits[15 * W + 14], bits[15 * W + 30]]).toEqual([0, 255]);
  });

  it("says why it can't be read", () => {
    const same = (b: Uint8Array) => b, heic = Uint8Array.from([0, 0, 0, 24, ...[..."ftypheic"].map((c) => c.charCodeAt(0))]);
    expect(() => photoOf(heic, same)).toThrow("save it as JPEG");
    expect(() => photoOf(new Uint8Array(20), same)).toThrow("not a JPEG or PNG");
    expect(() => photoOf(bytesOf("baseline").slice(0, 200), same)).toThrow("it is");
  });
});
