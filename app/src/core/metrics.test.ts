import { describe, expect, it } from "vitest";
import { catalogFiles, fraunces } from "./fixtures";
import { heightsOf } from "./metrics";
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
