import { describe, expect, it } from "vitest";
import { catalogFiles, checksumOk, inter, shaper } from "./fixtures";
import { kernLetters, kernText, oldPairs, pairAsk, pairSubtables, readKerns, SUBTABLE_MAX } from "./kern";
import { drawnTags, withSynthetic } from "./axis";
import { blankFont } from "./blank";
import { parseCatalog } from "./catalog";
import { setKerns, startEditing } from "./editor";
import { readFontFile } from "./open";
import { previewFont } from "./previewFont";
import { glyphMap } from "./cmap";
import { readTables, view, writeFont } from "./sfnt";
import { kernRows } from "./ufo";
import data from "../catalog.json";

const em = (font: Uint8Array) => view(readTables(font).get("head")!).getUint16(18);
/** The first glyph's advance in `text` as HarfBuzz shapes it. */
const advance = (shape: (t: string, l: string) => string, text: string) => Number(/@(-?\d+)/.exec(shape(text, "en"))![1]);

describe("Pair spacing", () => {
  it("keeps both outside spaces of AfiV when fi joins", async () => {
    const font = catalogFiles.find(([n]) => n.startsWith("nunito."))![1];
    const widths = async (bytes: Uint8Array) => (await shaper(bytes))("AfiV", "en").split(" ").map((g) => Number(/@(\d+)/.exec(g)![1]));
    const [a, fi, v] = await widths(font);
    expect(await widths(kernLetters(font, { Af: 100, fi: 80, iV: 50 }))).toEqual([a! + 100, fi! + 50, v]);
  });

  it("keeps qV spacing across an acute", async () => {
    const before = await shaper(inter), after = await shaper(kernLetters(inter, { qV: 100 }));
    expect(advance(after, "q\u0301V") - advance(before, "q\u0301V")).toBe(Math.round(em(inter) / 10));
  });

  it("leaves a pair of capitals alone where the small letters have one", async () => {
    const font = catalogFiles.find(([n]) => n.startsWith("fraunces"))![1], plain = advance(await shaper(font), "AV");
    const of = async (kerns: Record<string, number>) => advance(await shaper(kernLetters(font, kerns)), "AV");
    expect(await of({ av: 100 })).toBe(plain);
    expect(await of({ AV: -100, av: 100 })).toBe(await of({ av: 100, AV: -100 }));
  }, 60000);

  it("reads back what it writes and refuses anything else", () => {
    const kerns = { AV: -60, "To": 40, "\u{E000}a": 10 };
    expect(readKerns(kernText(kerns))).toEqual(kerns);
    expect(readKerns("")).toEqual({});
    for (const bad of ["41-56", "41-56.0", "41-56.400", "41.-20", "20-41.10", "41-56.10,41-56.20", "zz-56.10"]) expect(readKerns(bad)).toBeNull();
  });

  it.each(catalogFiles)("%s: a pair moves by its room on top of the font's kerning, and nothing else moves", async (_, font) => {
    const kerned = kernLetters(font, { AV: -60, To: 30 });
    expect(checksumOk(kerned)).toBe(true);
    const before = await shaper(font), after = await shaper(kerned);
    const units = Math.round((-60 * em(font)) / 1000);
    expect(advance(after, "AV") - advance(before, "AV")).toBe(units);
    // Only before V: the A of "VA", before a space, keeps its advance.
    expect(advance(after, "AVA") - advance(before, "AVA")).toBe(units);
    expect(after("VA Hamburgefonstiv", "tr")).toBe(before("VA Hamburgefonstiv", "tr"));
  });

  it("keeps every pair of a letter that has more than one table holds", () => {
    const row = new Map(Array.from({ length: 20000 }, (_, i) => [i + 1, -10])), tables = pairSubtables(new Map([[5, row], [6, new Map([[1, 7]])]]));
    expect(tables.every((t) => t.length <= SUBTABLE_MAX + 100)).toBe(true);
    const pairs = tables.reduce((n, t) => { const v = view(t), sets = v.getUint16(8); return n + Array.from({ length: sets }, (_, i) => v.getUint16(v.getUint16(10 + i * 2))).reduce((a, b) => a + b, 0); }, 0);
    expect(pairs).toBe(20001);
  });

  it("leaves a font alone when no pair has both characters", () => {
    const [, font] = catalogFiles[0]!;
    expect(kernLetters(font, { "\u{E000}\u{E001}": 50 })).toBe(font);
  });
});

describe("Pair spacing in a font that had no GPOS", () => {
  it("gives a variable font GDEF's variation store, so Serifs and Softness can be added to it", async () => {
    const opened = await readFontFile(blankFont(), async (b) => b);
    if (!opened.ok) throw new Error(opened.problem.kind);
    expect(readTables(opened.file.bytes).has("GDEF")).toBe(false);
    const kerned = kernLetters(opened.file.bytes, { bA: -40 });
    expect(checksumOk(kerned)).toBe(true);
    expect(() => previewFont(kerned, withSynthetic(opened.file.axes, false), null, drawnTags(withSynthetic(opened.file.axes, false)))).not.toThrow();
  });
});

describe("What someone says of a pair, for an AI", () => {
  it("names both letters, the key in the file and the room now", () => {
    expect(pairAsk("To", 70, " Too loose ").split("\n")).toEqual(["The space between T and o: Too loose", 'Change only this pair, "pairs": { "To": ... }. It is 70 now, thousandths of an em on top of the font\'s own; below 0 is closer, above 0 wider.']);
    expect(pairAsk('"A', 0, "x")).toContain(JSON.stringify('"A'));
  });
});

describe("An old font whose pairs are in a kern table", () => {
  it("keeps them once a pair is added", () => {
    const font = blankFont(), tables = readTables(font), map = glyphMap(tables.get("cmap")!), [a, b, v] = ["A", "b", "V"].map((c) => map.get(c.codePointAt(0)!)!) as [number, number, number];
    const words = [0, 1, 0, 20, 1, 1, 6, 0, 0, a, v, -80 & 0xffff], old = new Map(tables).set("kern", Uint8Array.from(words.flatMap((w) => [w >> 8, w & 0xff])));
    old.delete("GPOS");
    expect(oldPairs(old)).toEqual(new Map([[a, new Map([[v, -80]])]]));
    const rows = kernRows(readTables(kernLetters(writeFont(font, old), { bA: -40 })).get("GPOS"), 2000);
    expect([rows.get(a)?.[v], rows.get(b)?.[a]]).toEqual([-80, -40]);
  });
});

it("a pair set to nothing against the one it would follow stays, whichever comes first", () => {
  const state = startEditing(parseCatalog(data).fonts[0]!);
  for (const pairs of [{ "ÁV": 0, AV: -30 }, { AV: -30, "ÁV": 0 }]) expect(setKerns(state, pairs).settings.kerns).toEqual({ AV: -30, "ÁV": 0 });
});
