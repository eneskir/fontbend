import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "./catalog";
import { codePoints } from "./cmap";
import { resetAxes, setMix, startEditing } from "./editor";
import { catalogFiles, fraunces, inter } from "./fixtures";
import { linkText, openLink } from "./link";
import { mixLetters } from "./mix";
import { mixText, readMix } from "./mixing";
import { readTables } from "./sfnt";
import { changeList } from "./summary";
import { variableGlyph } from "./variation";

const fonts = parseCatalog(data).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;
const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];

/** A letter's outline box at some axis values: left, right, bottom, top. */
function box(bytes: Uint8Array, c: string, at: Record<string, number> = {}) {
  const p = variableGlyph(bytes, c.codePointAt(0)!)!(at).points;
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

describe("letters from another font in a link", () => {
  it("writes donors in order, each one's letters in code order, and reads them back", () => {
    const mix = { g: "fraunces", R: "playfair", a: "fraunces", "7": "fraunces" };
    expect(mixText(mix)).toBe("fraunces.7ag,playfair.R");
    expect(readMix(mixText(mix))).toEqual(mix);
    expect(readMix("")).toEqual({});
  });

  it("refuses a letter twice, a mark, an empty part or a bad id", () => {
    for (const bad of ["fraunces.a,inter.a", "fraunces.-", "fraunces.", ".a", "Fraunces.a", "fraunces"]) expect(readMix(bad)).toBeNull();
  });

  it("opens the mixed font from a shared link, and resetting gives back the font's own letters", () => {
    let s = setMix(startEditing(font("inter")), "a", "fraunces", fonts);
    s = setMix(s, "g", "fraunces", fonts);
    expect(s.font.id).toBe("inter~fraunces.ag");
    expect(s.font.files.upright.path).toBe("mix:inter~fraunces.ag");
    expect(changeList(s)).toBe("a g from Fraunces.");
    const { state, opened } = openLink(fonts, linkText(s));
    expect(state.font).toBe(s.font);
    expect(opened).toEqual({ kind: "shared", changes: 2 });
    const back = resetAxes(s);
    expect(back.font.id).toBe("inter");
    expect(back.settings.mix).toEqual({});
  });

  it("takes nothing from the font itself, and a letter back makes the plain font again", () => {
    const s = startEditing(font("inter"));
    expect(setMix(s, "a", "inter", fonts)).toBe(s);
    expect(setMix(s, "ab", "fraunces", fonts)).toBe(s);
    expect(setMix(setMix(s, "a", "fraunces", fonts), "a", null, fonts).font).toBe(font("inter"));
  });

  it("keeps a font's own letter when the link names a font no longer in the catalog", () => {
    const { state, opened } = openLink(fonts, "v=1&f=inter&mix=gone.a&sub=all&out=ttf");
    expect(state.settings.mix).toEqual({});
    expect(opened.kind).toBe("older");
  });
});

describe("drawing letters from another font", () => {
  const mixed = mixLetters(inter, [{ bytes: fraunces, chars: "ag" }]);

  it("draws the donor's letter at the font's x-height, following the font's weight", () => {
    const own = box(inter, "x"), a = box(mixed, "a");
    expect(Math.abs(a.top - own.top)).toBeLessThan(60);
    const thin = box(mixed, "a", { wght: 100 }), black = box(mixed, "a", { wght: 900 });
    expect(black.right - black.left).toBeGreaterThan(thin.right - thin.left + 40);
    expect(box(mixed, "a")).not.toEqual(box(inter, "a"));
  });

  it("leaves the other letters and the character map as they were", () => {
    for (const c of "bnxAZ") for (const wght of [100, 400, 900]) expect(box(mixed, c, { wght })).toEqual(box(inter, c, { wght }));
    expect(codePoints(readTables(mixed).get("cmap")!)).toEqual(codePoints(readTables(inter).get("cmap")!));
  });

  it("sizes a capital to the font's cap height", () => {
    const own = box(inter, "H"), R = box(mixLetters(inter, [{ bytes: file("playfair"), chars: "R" }]), "R");
    expect(Math.abs(R.top - own.top)).toBeLessThan(40);
  });
});
