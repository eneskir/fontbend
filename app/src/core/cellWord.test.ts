import { describe, expect, it } from "vitest";
import { cellSize, firstWord } from "./cellWord";

describe("the word in the font list's cells", () => {
  it("is the first the user typed, and none for a sample", () => {
    expect(firstWord(null)).toBe("");
    expect(firstWord("   ")).toBe("");
    expect(firstWord("  Harbor lights")).toBe("Harbor");
    expect(firstWord("İğne\niplik")).toBe("İğne");
    expect(firstWord("Donaudampfschiff")).toBe("Donaudampf");
  });
  it("never cuts a letter in two", () => {
    expect(firstWord("abcdefghie\u0301x")).toBe("abcdefghi\u00e9");
    expect(firstWord("123456789\u{1F469}\u200D\u{1F4BB}x")).toBe("123456789\u{1F469}\u200D\u{1F4BB}");
  });
  it("gets smaller in steps as it gets longer", () => {
    expect(["", "Ag", "Harbor", "Donaudampf"].map(cellSize)).toEqual([28, 28, 20, 12]);
  });
});
