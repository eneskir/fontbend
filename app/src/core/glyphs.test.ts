import { describe, expect, it } from "vitest";
import { codeName, glyphList } from "./glyphs";

describe("glyph list", () => {
  it("keeps the characters that show ink, in code point order", () => {
    const chars = new Set(["ç", "A", " ", "\u00a0", "\u200d", "\u0009", "a", "\u00ad", "€", "\u0307"].map((c) => c.codePointAt(0)!));
    expect(glyphList(chars).map((c) => String.fromCodePoint(c)).join("")).toBe("Aaç\u0307€");
  });

  it("names a character as Unicode does", () => {
    expect([codeName(0xe7), codeName(0x20ac), codeName(0x1f600)]).toEqual(["U+00E7", "U+20AC", "U+1F600"]);
  });
});
