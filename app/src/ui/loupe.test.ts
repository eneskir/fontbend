import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "../core/catalog";
import { setAxis, startEditing } from "../core/editor";
import { layOut, letterFor, lookFrom, movedAxes, WHOLE } from "./loupe";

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

describe("close-up placing", () => {
  it("centres each original letter on yours, whatever the first one's width did", () => {
    const at = layOut([{ center: 50, width: 100 }, { center: 150, width: 100 }], [{ center: 40, width: 80 }, { center: 110, width: 60 }], 400);
    expect(at).toEqual({ scale: 1, apart: 0, made: 100, original: [110, 220] });
  });
  it("moves your letters apart where the original's stand further from each other", () => {
    const at = layOut([{ center: 20, width: 40 }, { center: 60, width: 40 }], [{ center: 50, width: 100 }, { center: 150, width: 100 }], 400);
    expect(at.apart).toBe(60);
    expect(at.original[1]! - at.original[0]!).toBe(100);
  });
  it("shrinks both to the room left by the margins", () => {
    const at = layOut([{ center: 200, width: 400 }], [{ center: 400, width: 800 }], 432);
    expect(at.scale).toBe(0.5);
    expect(at.original).toEqual([16]);
    expect(at.made).toBe(116);
  });
});

describe("looking closer", () => {
  const view = { width: 400, height: 300 };
  it("keeps the point under the pointer in its place", () => {
    const near = lookFrom(WHOLE, view, 2, 100, 60), nearer = lookFrom(near, view, 1.5, 100, 60);
    for (const { zoom, x, y } of [near, nearer]) expect([(100 - x) / zoom, (60 - y) / zoom]).toEqual([100, 60]);
  });
  it("never leaves the edge of the whole view, and goes back to all of it", () => {
    const near = lookFrom(WHOLE, view, 2, 200, 150);
    expect(lookFrom(near, view, 1, 0, 0, 9999, 9999)).toEqual({ zoom: 2, x: 0, y: 0 });
    expect(lookFrom(near, view, 1, 0, 0, -9999, -9999)).toEqual({ zoom: 2, x: -400, y: -300 });
    const back = lookFrom(near, view, 0.01, 10, 10);
    expect([back.zoom, Math.abs(back.x), Math.abs(back.y)]).toEqual([1, 0, 0]);
    expect(lookFrom(near, view, 100, 0, 0).zoom).toBe(12);
  });
});
