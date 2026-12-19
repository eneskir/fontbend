import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "../core/catalog";
import { setAxis, startEditing } from "../core/editor";
import { letterFor, movedAxes } from "./loupe";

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
  it("names only the axes a change moved, a slider set back to its start included", () => {
    const font = parseCatalog(catalog).fonts.find((f) => f.id === "fraunces")!;
    const a = setAxis(setAxis(startEditing(font), "wght", 700), "SOFT", 50);
    expect(movedAxes(a, setAxis(a, "SOFT", 60))).toEqual(["SOFT"]);
    expect(movedAxes(a, setAxis(a, "wght", font.axes.find((x) => x.tag === "wght")!.default))).toEqual(["wght"]);
    // A change that moves no axis names none, so the close-up keeps its letters.
    expect(movedAxes(a, { ...a, settings: { ...a.settings } })).toEqual([]);
  });
});
