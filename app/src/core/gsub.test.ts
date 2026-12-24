import { describe, expect, it } from "vitest";
import { catalogFiles, places, shaper } from "./fixtures";
import { glyphMap } from "./cmap";
import { EMPTY, readGsub, substitutes, writeGsub, writeSingles } from "./gsub";
import { readTables, writeFont } from "./sfnt";

// Text that reaches most lookups: both cases, digits, punctuation, Turkish and other accented letters.
const LINES = [
  "Sphinx of black quartz, judge my vow. The five boxing wizards jump quickly; fluffy affix office!",
  "Pijamalı hasta yağız şoföre çabucak güvendi. İstanbul’da ılık bir öğle, ÇĞİÖŞÜ çğıöşü",
  `0123456789 ½ ¼ 10:30 #1 (a) [b] {c} “q” ‘s’ ${String.fromCharCode(0x2014)} – … @ & % ‰ € $ £ ¥ fi fl ff ffi ffl ft st Th`,
  "Åçðßłøžő ÆŒæœ Ñ ñ Ã õ Ā ā Ė ė Ę ę Ő ű Ž ź ż Ț ț Ș ș",
];

describe("GSUB written again unchanged", () => {
  it.each(catalogFiles)("%s shapes exactly as before, with every feature on its own", async (_, font) => {
    const tables = new Map(readTables(font));
    const gsub = tables.get("GSUB")!;
    const again = readGsub(writeGsub(readGsub(gsub)));
    tables.set("GSUB", writeGsub(readGsub(gsub)));
    const before = await shaper(font), after = await shaper(writeFont(font, tables));
    const features = [...new Set(readGsub(gsub).features.map((f) => f.tag))];
    expect(again.lookups.length).toBe(readGsub(gsub).lookups.length);
    for (const lang of ["en", "tr"]) for (const line of LINES) for (const f of [null, ...features]) {
      const on = f ? [f] : [];
      expect(after(line, lang, on), `${lang} ${f ?? "default"}`).toBe(before(line, lang, on));
    }
  });
});

/** HarfBuzz's glyphs and positions for a text in a language at some axis values. */
async function shapeAt(font: Uint8Array) {
  const hb = await import("harfbuzzjs"), f = new hb.Font(new hb.Face(new hb.Blob(font))), buf = new hb.Buffer();
  return (text: string, lang: string, at: Record<string, number>) => {
    f.setVariations(Object.entries(at).map(([tag, value]) => hb.Variation.fromString(`${tag}=${value}`)!));
    buf.reset();
    buf.addText(text); buf.setLanguage(lang); buf.guessSegmentProperties();
    hb.shape(f, buf);
    return buf.getGlyphInfos().map((g, i) => `${g.codepoint}@${buf.getGlyphPositions()[i]!.xAdvance}`).join(" ");
  };
}

describe("GSUB written with a feature added", () => {
  // A feature no shaper applies, with a tag that sorts first: every other feature moves up one
  // place, so each index that points to a feature, feature variations' included, is renumbered.
  it.each(catalogFiles)("%s lists its features by tag and shapes as before on every axis", async (_, font) => {
    const tables = new Map(readTables(font)), g = readGsub(tables.get("GSUB")!);
    tables.set("GSUB", writeGsub({ ...g, features: [...g.features, { tag: "aaaa", lookups: [], params: null }] }));
    const written = readGsub(tables.get("GSUB")!), tags = written.features.map((f) => f.tag);
    expect(tags).toEqual([...tags].sort());
    expect(tags[0]).toBe("aaaa");
    const before = await shapeAt(font), after = await shapeAt(writeFont(font, tables));
    for (const at of places(font, 2)) for (const lang of ["en", "tr"]) for (const line of LINES) expect(after(line, lang, at), `${lang} ${JSON.stringify(at)}`).toBe(before(line, lang, at));
  });
});

it("writes as many lookups and subtables as a font for Gujarati has", () => {
  // Baloo Bhai 2: 2854 lookups with 7447 subtables among them.
  const single = writeSingles([[1, 2]]), lookups = Array.from({ length: 2854 }, (_, i) => ({ type: 1, flag: 0, markSet: null, data: Array.from({ length: i % 150 ? 2 : 90 }, () => single) }));
  const read = readGsub(writeGsub({ ...EMPTY, lookups }));
  expect(read.lookups.map((l) => "at" in l && l.at.length)).toEqual(lookups.map((l) => l.data.length));
});

describe("substitutes", () => {
  const FIGURES = ["tnum", "pnum", "onum", "lnum", "sups", "subs", "sinf", "numr", "dnom", "smcp", "c2sc", "case", "salt", "ss01"];
  it.each(catalogFiles.filter(([name]) => /^(literata|playfair|montagu-slab)[.]/.test(name)))("%s: every glyph a feature shapes a one into is among the one's", async (_, font) => {
    const tables = readTables(font), one = glyphMap(tables.get("cmap")!).get(0x31)!;
    const reach = substitutes(readGsub(tables.get("GSUB")!), [one]), shape = await shaper(font);
    const shaped = new Set(FIGURES.map((f) => Number(shape("1", "en", [f]).split("@")[0])));
    expect(shaped.size).toBeGreaterThan(1);
    for (const gid of shaped) expect(reach.has(gid), `glyph ${gid}`).toBe(true);
  });
});
