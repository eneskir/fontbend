import { describe, expect, it } from "vitest";
import { letterFor } from "./loupe";

describe("close-up letter", () => {
  const every = () => true;
  it("follows the newest change: corners for Softness, dots for the dot axes, feet for Serifs", () => {
    expect(letterFor(["SOFT"], every)).toBe("Ek");
    expect(letterFor(["DOTZ", "SOFT"], every)).toBe("öi");
    expect(letterFor(["SERF"], every)).toBe("nH");
  });
  it("skips letters the font lacks and falls back to a", () => {
    expect(letterFor(["DOTG"], (c) => c !== "ö")).toBe("ia");
    expect(letterFor(["ZZZZ"], every)).toBe("aH");
    expect(letterFor([], every)).toBe("aH");
    // The second letter comes from the next change when the newest has one letter only.
    expect(letterFor(["wght", "wdth"], every)).toBe("ao");
  });
});
