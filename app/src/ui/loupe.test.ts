import { describe, expect, it } from "vitest";
import { letterFor } from "./loupe";

describe("close-up letter", () => {
  const every = () => true;
  it("follows the newest change: corners for Softness, dots for the dot axes, feet for Serifs", () => {
    expect(letterFor(["SOFT"], every)).toBe("E");
    expect(letterFor(["DOTZ", "SOFT"], every)).toBe("ö");
    expect(letterFor(["SERF"], every)).toBe("n");
  });
  it("skips letters the font lacks and falls back to a", () => {
    expect(letterFor(["DOTG"], (c) => c !== "ö")).toBe("i");
    expect(letterFor(["ZZZZ"], every)).toBe("a");
    expect(letterFor([], every)).toBe("a");
  });
});
