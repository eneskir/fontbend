import { describe, expect, it } from "vitest";
import { guideNames, previewSize } from "./previewLayout";

describe("preview defaults", () => {
  it("hides guide names on smaller screens unless explicitly enabled", () => {
    expect(guideNames(null, true)).toBe(false);
    expect(guideNames(null, false)).toBe(true);
    expect(guideNames("on", true)).toBe(true);
    expect(guideNames("off", false)).toBe(false);
  });

  it("fits the longest word into the space left by the panels", () => {
    for (const width of [220, 272, 292]) {
      const px = previewSize(null, 96, width, 299);
      expect(px * 299 / 96).toBeLessThanOrEqual(width);
      expect((px + 1) * 299 / 96).toBeGreaterThan(width);
    }
    expect(previewSize(null, 96, 532, 299)).toBe(96);
    expect(previewSize(null, 48, 220, 150)).toBe(48);
    expect(previewSize(null, 96, 0, 0)).toBe(96);
  });

  it("keeps a chosen size and wraps very long words at a readable size", () => {
    expect(previewSize(128, 96, 220, 299)).toBe(128);
    expect(previewSize(null, 96, 220, 4200)).toBe(24);
  });
});
