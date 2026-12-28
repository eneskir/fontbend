/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { codePoints } from "./cmap";
import { checksumOk, fraunces, inter } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { readTables, view } from "./sfnt";
import { SUBSETS, droppedLetters, keepingSubset, warnedLanguages, type Subset } from "./subsets";
import { LANGS, type Lang } from "../i18n";

const hb = await loadInstancer(await initWasm({}));
const axes = [
  { tag: "opsz", min: 9, default: 9, max: 144 },
  { tag: "wght", min: 100, default: 900, max: 900 },
  { tag: "SOFT", min: 0, default: 0, max: 100 },
  { tag: "WONK", min: 0, default: 1, max: 1 },
];
const names = { family: "Fraunces Fontbend", style: "Regular" as const };
const make = (subset: Subset, text = "") => fontMaker(hb, { original: fraunces, category: null, axes })({ wght: 500 }, names, subset, {}, text).bytes;
const chars = (font: Uint8Array) => codePoints(readTables(font).get("cmap")!);
const glyphCount = (font: Uint8Array) => view(readTables(font).get("maxp")!).getUint16(4);
const has = (font: Uint8Array, text: string) => [...text].map((ch) => chars(font).has(ch.codePointAt(0)!));

describe("character map", () => {
  it("lists the characters fontTools finds, from a format 4 and a format 12 table", () => {
    // Counted with fontTools getBestCmap().
    expect(chars(fraunces).size).toBe(624);
    expect(chars(inter).size).toBe(2849);
  });
});

describe("Characters", () => {
  const all = make("all"), western = make("western"), basic = make("basic");

  it("keeps every character of the font with all glyphs", () => {
    expect(chars(all)).toEqual(chars(fraunces));
  });

  it("keeps only printable ASCII in Basic Latin", () => {
    expect([...chars(basic)].every((c) => c >= 0x20 && c <= 0x7e)).toBe(true);
    expect(has(basic, "Aa0 !~")).toEqual([true, true, true, true, true, true]);
    expect(has(basic, "éç")).toEqual([false, false]);
  });

  it("keeps French and German letters, the euro and curly quotes in Western European, but not Turkish ğ or ı", () => {
    expect(has(western, "éçœŸßü€“”–")).toEqual(Array(10).fill(true));
    expect(has(western, "ğıŞ")).toEqual([false, false, false]);
  });

  it("keeps everything Western European keeps and the Turkish letters in Western European and Turkish", () => {
    const turkish = make("western-turkish");
    expect([...chars(western)].filter((c) => !chars(turkish).has(c))).toEqual([]);
    expect(has(turkish, "ğĞıİşŞçöüðþý€₺")).toEqual(Array(14).fill(true));
    expect(checksumOk(turkish)).toBe(true);
  });

  it("keeps only a text's own characters and the space in a text set", () => {
    const logo = make("text", "Çay Ocağı");
    expect(chars(logo)).toEqual(new Set([..."Çay Ocağı"].map((ch) => ch.codePointAt(0)!)));
    expect(has(logo, "bÇ")).toEqual([false, true]);
    expect(checksumOk(logo)).toBe(true);
    expect(logo.length).toBeLessThan(make("basic").length);
  });

  it("keeps a letter and its mark typed apart, for a font that has no sign for the two", () => {
    expect(has(make("text", "B" + String.fromCharCode(0x307)), "B")).toEqual([true]);
  });

  it("makes smaller, valid files", () => {
    expect(glyphCount(basic)).toBeLessThan(glyphCount(western));
    expect(glyphCount(western)).toBeLessThan(glyphCount(all));
    expect(basic.length).toBeLessThan(western.length);
    for (const f of [all, western, basic]) expect(checksumOk(f)).toBe(true);
  });
});

describe("letters a character set leaves out", () => {
  // A font that draws every letter any interface language needs.
  const everything = new Set(Array.from({ length: 0x2000 }, (_, i) => i));
  const TURKISH = "Ç ç Ğ ğ İ ı Ö ö Ş ş Ü ü".split(" ");
  const expected: Record<Lang, Record<Subset, number>> = {
    en: { all: 0, "western-turkish": 0, western: 0, basic: 0, text: 0 },
    id: { all: 0, "western-turkish": 0, western: 0, basic: 0, text: 0 },
    tr: { all: 0, "western-turkish": 0, western: 6, basic: 12, text: 0 },
    de: { all: 0, "western-turkish": 0, western: 0, basic: 7, text: 0 },
    es: { all: 0, "western-turkish": 0, western: 0, basic: 14, text: 0 },
    fr: { all: 0, "western-turkish": 0, western: 0, basic: 32, text: 0 },
    it: { all: 0, "western-turkish": 0, western: 0, basic: 12, text: 0 },
    pt: { all: 0, "western-turkish": 0, western: 0, basic: 24, text: 0 },
    ru: { all: 0, "western-turkish": 66, western: 66, basic: 66, text: 0 },
    ja: { all: 0, "western-turkish": 0, western: 0, basic: 0, text: 0 },
    ko: { all: 0, "western-turkish": 0, western: 0, basic: 0, text: 0 },
    zh: { all: 0, "western-turkish": 0, western: 0, basic: 0, text: 0 },
  };

  it("counts, for each interface language and set, the letters the set drops", () => {
    for (const { code } of LANGS) {
      for (const subset of SUBSETS) expect(droppedLetters(subset, code, everything).length, `${code} ${subset}`).toBe(expected[code][subset]);
    }
  });

  it("names the Turkish letters Western European drops, and all twelve in Basic Latin", () => {
    expect(droppedLetters("western", "tr", everything)).toEqual(["Ğ", "ğ", "İ", "ı", "Ş", "ş"]);
    expect(droppedLetters("basic", "tr", everything)).toEqual(TURKISH);
  });

  it("leaves out letters the font itself lacks: no set can keep them", () => {
    const noBreve = new Set([...everything].filter((c) => c !== 0x11e && c !== 0x11f));
    expect(droppedLetters("western", "tr", noBreve)).toEqual(["İ", "ı", "Ş", "ş"]);
    expect(droppedLetters("basic", "ru", chars(fraunces))).toEqual([]);
  });

  it("asks about the interface language, the sample's and the browser's languages Fontbend speaks, each once", () => {
    expect(warnedLanguages("en", "en", ["en-US", "tr-TR", "tr", "vi"])).toEqual(["en", "tr"]);
    expect(warnedLanguages("tr", "de", ["tr", "de-AT", "fr"])).toEqual(["tr", "de", "fr"]);
    expect(warnedLanguages("en", "en", [])).toEqual(["en"]);
  });

  // Plan 04 Phase 10: browser lists empty, English only, English and Turkish, Turkish and German.
  it("warns only for a language the person reads or lists, and only when the set drops its letters", () => {
    const LISTS = [[], ["en"], ["en", "tr"], ["tr", "de"]];
    const counts: string[] = [];
    let falseAlarms = 0;
    for (const { code } of LANGS) for (const subset of SUBSETS) for (const list of LISTS) {
      const warned = warnedLanguages(code, "en", list).filter((lang) => droppedLetters(subset, lang, everything).length > 0);
      for (const lang of warned) if (!(lang === code || lang === "en" || list.includes(lang)) || expected[lang as Lang][subset] === 0) falseAlarms++;
      counts.push(`${code} ${subset} [${list.join(" ")}]: ${warned.join(" ") || "-"}`);
    }
    expect(falseAlarms).toBe(0);
    expect(counts).toContain("en basic [en tr]: tr");
    expect(counts).toContain("en western-turkish [en tr]: -");
    expect(counts).toContain("de basic [tr de]: de tr");
  });

  it("finds the smallest set that keeps the letters", () => {
    expect(keepingSubset(TURKISH)).toBe("western-turkish");
    expect(keepingSubset(["ä", "ß"])).toBe("western");
    expect(keepingSubset(["A"])).toBe("basic");
    expect(keepingSubset(["Ж"])).toBe("all");
  });
});
