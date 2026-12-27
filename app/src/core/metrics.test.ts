import { describe, expect, it } from "vitest";
import { catalogFiles, fraunces } from "./fixtures";
import { HEIGHT_AXES } from "./axis";
import { heights as drawHeights } from "./heights";
import { heightsOf, valueFor, withDrawn } from "./metrics";
import { readTables, view } from "./sfnt";

const os2 = (font: Uint8Array) => {
  const t = view(readTables(font).get("OS/2")!);
  return { xHeight: t.getInt16(86), capHeight: t.getInt16(88) };
};
const robotoFlex = catalogFiles.find(([name]) => name.startsWith("roboto-flex."))![1];

describe("heightsOf", () => {
  it("reads the x-height and cap height the font states for its default", () => {
    const at = heightsOf(fraunces)!({});
    const stated = os2(fraunces);
    expect(at.em).toBe(2000);
    expect(at.xHeight).toBe(stated.xHeight);
    expect(at.capHeight).toBe(stated.capHeight);
    expect(at.ascender!).toBeGreaterThan(at.capHeight!);
    expect(at.descender!).toBeLessThan(0);
  });

  it("moves the x-height with Roboto Flex's lowercase height and leaves the capitals", () => {
    const heights = heightsOf(robotoFlex)!;
    const low = heights({ YTLC: 416 }), high = heights({ YTLC: 570 });
    expect(high.xHeight! - low.xHeight!).toBeGreaterThan(100);
    expect(high.capHeight).toBe(low.capHeight);
  });
});

describe("withDrawn", () => {
  it("knows where the lines go before the font is drawn", () => {
    const values = { YTUC: 120, YTLC: 85, YTAS: 110, YTDE: 140 };
    const said = withDrawn(heightsOf(fraunces)!, HEIGHT_AXES)(values), drawn = heightsOf(drawHeights(fraunces, HEIGHT_AXES.map((a) => a.tag), []))!(values);
    for (const key of ["capHeight", "xHeight", "ascender", "descender"] as const) expect(Math.abs(said[key]! - drawn[key]!), key).toBeLessThan(6);
  }, 30000);
});

describe("valueFor", () => {
  const heights = heightsOf(robotoFlex)!, YTLC = { tag: "YTLC", min: 416, default: 514, max: 570 }, YTDE = { tag: "YTDE", min: -305, default: -203, max: -98 };

  it("finds the value that brings a line to a height, up or down", () => {
    for (const v of [430, 514, 560]) expect(valueFor(heights, {}, YTLC, "xHeight", heights({ YTLC: v }).xHeight!)).toBeCloseTo(v, -0.5);
    expect(valueFor(heights, {}, YTDE, "descender", heights({ YTDE: -250 }).descender!)).toBeCloseTo(-250, -0.5);
  });

  it("stops at the ends of the slider, and says when an axis moves something else", () => {
    expect(valueFor(heights, {}, { ...YTLC, synthetic: "drawn" }, "xHeight", 99999)).toBe(570);
    expect(valueFor(heights, {}, { ...YTLC, synthetic: "drawn" }, "xHeight", -99999)).toBe(416);
    expect(valueFor(heights, {}, YTLC, "capHeight", 1000)).toBeNull();
  });
});
