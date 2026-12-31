import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "./catalog";
import { followAccents, takenChars } from "./accents";
import { codePoints, glyphMap } from "./cmap";
import { saleOf } from "./download";
import { resetAxes, setLiving, setMix, setScript, setTweak, startEditing } from "./editor";
import { catalogFiles, fraunces, inter } from "./fixtures";
import { outline } from "./glyf";
import { linkText, openLink } from "./link";
import { mixLetters } from "./mix";
import { creditsOf, mixText, readMix } from "./mixing";
import { addCopyright, readNames, writeNames } from "./names";
import { readTables } from "./sfnt";
import { stepChange } from "./summary";
import { NO_TWEAK } from "./tweak";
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

describe("the copyright of letters from another font", () => {
  const line = (id: string) => font(id).copyright;
  it("is known for each font letters come from, also after other changes, and not for the font itself", () => {
    const s = setMix(setMix(startEditing(font("inter")), "a", "fraunces", fonts), "R", "playfair", fonts);
    expect(creditsOf(s.font)).toEqual([line("fraunces"), line("playfair")]);
    expect(creditsOf(setTweak(s, "b", { ...NO_TWEAK, size: 120 }).font)).toEqual([line("fraunces"), line("playfair")]);
    expect(creditsOf(font("inter"))).toEqual([]);
  });

  it("keeps library credits when a script changes with only the built-in catalog available", () => {
    const base = { ...font("inter"), id: "sample-original", own: true };
    const catalog = fonts.filter((f) => f.id !== "fraunces" && f.id !== "playfair");
    const added = setScript(startEditing(base), "greek", "inter", catalog);
    const mixed = setMix(added, "g", "fraunces", fonts);
    const varied = setLiving(mixed, { kind: "font", from: "playfair", every: 3 }, fonts);
    const removed = setScript(varied, "greek", null, catalog);
    expect(creditsOf(removed.font)).toEqual([line("fraunces"), line("playfair")]);
    expect(saleOf(removed.font)).toEqual({ may: false, why: "ofl", families: ["Fraunces", font("playfair").family] });
    const back = setScript(removed, "greek", "commissioner", catalog);
    expect(creditsOf(back.font)).toEqual([line("fraunces"), line("playfair"), line("commissioner")]);
  });

  it("stands in the made font under the font's own", () => {
    const names = readTables(addCopyright(inter, [line("fraunces")])).get("name")!;
    const made = readNames(writeNames(names, { family: "Mine", style: "Regular", variable: false })).find((r) => r.id === 0)!.text.split("\n");
    expect(made).toEqual([readNames(readTables(inter).get("name")!).find((r) => r.platform === 3 && r.id === 0)!.text, line("fraunces"), "Modified with Fontbend (fontbend.com)."]);
  });
});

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
    expect(stepChange(startEditing(font("inter")), s)).toBe("a g from Fraunces");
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

describe("which characters come from another font", () => {
  // The outline each character draws, so the characters that really changed can be counted.
  const outlines = (bytes: Uint8Array) => {
    const tables = readTables(bytes);
    return new Map([...glyphMap(tables.get("cmap")!)].map(([c, g]) => [c, JSON.stringify(outline(tables, g))]));
  };
  it.each(["inter", "roboto-flex", "literata", "caveat"])("marks the letters taken and every one drawn with them, and no other: %s", (id) => {
    const mix = { a: "fraunces", g: "fraunces", R: "playfair", s: "fraunces" };
    const mixed = followAccents(mixLetters(file(id), [{ bytes: fraunces, chars: "ags" }, { bytes: file("playfair"), chars: "R" }]), new Set(Object.keys(mix)));
    const before = outlines(file(id)), after = outlines(mixed);
    const changed = [...after].filter(([c, o]) => o !== before.get(c)).map(([c]) => String.fromCodePoint(c)).sort();
    const taken = takenChars(mixed, mix);
    expect([...taken.keys()].map((c) => String.fromCodePoint(c)).sort()).toEqual(changed);
    expect(changed).toEqual(expect.arrayContaining(["a", "à", "ğ", "ş", "R"]));
    expect(taken.get("ğ".codePointAt(0)!)).toBe("fraunces");
    expect(taken.get("R".codePointAt(0)!)).toBe("playfair");
  });

  it("leaves out a letter the user drew over", () => {
    const mixed = mixLetters(inter, [{ bytes: fraunces, chars: "a" }]);
    expect(takenChars(mixed, { a: "fraunces" }, new Set(["a"])).size).toBe(0);
  });
});
