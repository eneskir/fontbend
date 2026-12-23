import { expect, it } from "vitest";
import { blankFont } from "./blank";
import { drawLetters, type Drawings } from "./draw";
import { shaper } from "./fixtures";
import { formKey } from "./forms";
import { KIT, KITS, type Kit } from "./kit";
import { EXTRA_KEYS, smallCapSize, wholeAlphabet } from "./kitExtras";
import { withWeights } from "./kitWeights";
import { letterOptions } from "./options";

const font = (kit: Kit, own: Drawings = {}) => drawLetters(blankFont(), wholeAlphabet(kit, own));
const glyphs = (row: string) => row.split(" ").map((g) => Number(g.split("@")[0])), widths = (row: string) => row.split(" ").map((g) => Number(/@(-?[0-9]+)/.exec(g)![1]));

it("asks for small capitals, in Turkish with the dot kept", async () => {
  const shape = await shaper(font(KIT)), on = (word: string, lang: string, ...tags: string[]) => glyphs(shape(word, lang, tags));
  expect(on("abc", "en", "smcp")).toEqual(on("ABC", "en", "c2sc"));
  expect(on("ABC", "en", "smcp")).toEqual(on("ABC", "en"));
  expect(on("éßı", "en", "smcp")).toEqual(on("ÉẞI", "en", "c2sc"));
  expect(on("i", "en", "smcp")).toEqual(on("I", "en", "c2sc"));
  expect(on("iı", "tr", "smcp")).toEqual(on("İI", "tr", "c2sc"));
  expect(on("figs", "tr")).toEqual(on("figs", "en"));
});

it("makes fractions of any size, and leaves figures alone", async () => {
  const shape = await shaper(font(KIT)), frac = glyphs(shape("12/345", "en", ["frac"]));
  expect(frac.slice(0, 2)).toEqual(glyphs(shape("¹²", "en")));
  expect(frac[2]).toBe(glyphs(shape("⁄", "en"))[0]);
  expect(frac.slice(3)).toEqual(glyphs(shape("345", "en", ["dnom"])));
  expect(frac.slice(3)).not.toEqual(glyphs(shape("³⁴⁵", "en")));
  expect(glyphs(shape("12", "en", ["sups"]))).toEqual(glyphs(shape("¹²", "en")));
  expect(glyphs(shape("12", "en", ["subs"]))).toEqual(glyphs(shape("₁₂", "en")));
});

it.each(Object.entries(KITS))("gives %s figures of one width, and every extra", async (_, kit) => {
  const shape = await shaper(font(kit)), wide = widths(shape("0123456789", "en", ["tnum"]));
  expect(new Set(wide).size).toBe(1);
  expect(new Set(widths(shape("0123456789", "en"))).size).toBeGreaterThan(1);
  const all = wholeAlphabet(kit);
  expect(EXTRA_KEYS.filter((k) => !all[k])).toEqual([]);
  expect(smallCapSize(kit) * 700).toBeGreaterThan(kit.small);
});

it("offers small capitals and column figures among the letter options", () => {
  expect(letterOptions(font(KIT)).map((o) => o.tag)).toEqual(["smcp", "tnum"]);
});

it("moves them along with the Weight slider", async () => {
  const slides = await withWeights(font(KIT), KIT), at = async (w: number) => shaper(slides, { wght: w });
  const [thin, black] = [await at(100), await at(900)];
  for (const [word, tag] of [["abc", "smcp"], ["123", "tnum"], ["123", "dnom"]] as const) expect(widths(thin(word, "en", [tag]))).not.toEqual(widths(black(word, "en", [tag])));
  expect(new Set(widths(black("0123456789", "en", ["tnum"]))).size).toBe(1);
});

it.each(Object.entries(KITS))("sets a typed fraction of %s as wide as its own ½", async (_, kit) => {
  const shape = await shaper(font(kit)), total = (row: string) => widths(row).reduce((a, b) => a + b, 0);
  expect(Math.abs(total(shape("1/2", "en", ["frac"])) - total(shape("½", "en")))).toBeLessThanOrEqual(3);
});

it("keeps columns even at every weight around a figure drawn by hand", async () => {
  const own = { 8: { d: "M50 0L50 700L650 700L650 0Z", advance: 700 } }, slides = await withWeights(font(KIT, own), KIT, own);
  for (const wght of [100, 900]) {
    const shape = await shaper(slides, { wght });
    expect(new Set(widths(shape("0123456789", "en", ["tnum"]))).size).toBe(1);
    expect(widths(shape("8", "en"))).toEqual([700]);
  }
});

it("makes a hand-drawn capital's small form from that drawing", () => {
  const own = { A: { d: "M50 0L50 700L650 700L650 0Z", advance: 700 } }, k = smallCapSize(KIT), small = wholeAlphabet(KIT, own)[formKey("A", "small")]!;
  expect(small.advance).toBe(Math.round(700 * k));
  expect(small.d).toContain(`${Math.round(650 * k)} ${Math.round(700 * k)}`);
});
