import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { withSynthetic } from "./axis";
import { fontMaker } from "./build";
import { catalogFiles, checksumOk, inter, shaper } from "./fixtures";
import { glyphNames } from "./glyphNames";
import { loadInstancer } from "./harfbuzz";
import { drawLetters } from "./draw";
import { blankFont } from "./blank";
import { fitOutline } from "./svg";
import { readFontFile } from "./open";
import { toOtf } from "./otf";
import { readTables, tagAt, view } from "./sfnt";
import { glifNames, kernRows, toUfo } from "./ufo";

const hb = await loadInstancer(await initWasm({}));
const NAMES = { family: "Test Fontbend", style: "Regular" as const };
/** A download of the font with no sliders left, one axis moved so nothing is as it came. */
async function made(file: Uint8Array): Promise<Uint8Array> {
  const opened = await readFontFile(file, async (b) => b);
  if (!opened.ok) throw new Error(opened.problem.kind);
  const axes = withSynthetic(opened.file.axes, true);
  return fontMaker(hb, { original: file, category: null, axes })({ wght: 700 }, NAMES).bytes;
}
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe("OTF", () => {
  it.each(catalogFiles)("%s: sets text as the TTF does, from cubic outlines", async (_, file) => {
    const ttf = await made(file), otf = toOtf(ttf), tables = readTables(otf);
    expect(tagAt(otf, 0)).toBe("OTTO");
    expect(checksumOk(otf)).toBe(true);
    for (const gone of ["glyf", "loca", "fpgm", "prep", "cvt "]) expect(tables.has(gone), gone).toBe(false);
    const a = await shaper(ttf), b = await shaper(otf);
    for (const words of ["Hamburgefonstiv AVATAR To, 0123", "İstanbul'da ılık ığdır çiğ"]) expect(b(words, "tr")).toBe(a(words, "tr"));
  });
  it("keeps every glyph's name when a character is added, and names the new one", () => {
    const outline = fitOutline(`<svg viewBox="0 0 10 10"><path d="M0 0H10V10H0Z"/></svg>`, 700)!.outline;
    const before = glyphNames(readTables(inter)), after = glyphNames(readTables(drawLetters(inter, { "\u{F123}": outline })));
    expect(before).toContain("one.ss01");
    expect(after).toEqual([...before, "uniF123"]);
  });
  it("names the letters of a font without names by their characters", () => {
    const names = glyphNames(readTables(blankFont()));
    for (const n of ["space", "A", "z", "zero", "ampersand"]) expect(names).toContain(n);
  });
  it("refuses a font that still has sliders", () => {
    expect(() => toOtf(inter)).toThrow("sliders");
    expect(() => toUfo(inter, "A.ufo")).toThrow("sliders");
  });
});

describe("UFO", () => {
  it.each(catalogFiles)("%s: holds every glyph once, under file names of its own", async (_, file) => {
    const ttf = await made(file), tables = readTables(ttf), names = glyphNames(tables);
    expect(new Set(names).size).toBe(view(tables.get("maxp")!).getUint16(4));
    const files = toUfo(ttf, "Test.ufo"), paths = files.map((f) => f.name);
    expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(paths.length);
    expect(paths.filter((p) => p.endsWith(".glif")).length).toBe(names.length);
    expect(text(files.find((f) => f.name === "Test.ufo/fontinfo.plist")!.bytes)).toContain("<string>Test Fontbend</string>");
  });
  it.each(catalogFiles)("%s: kerns pairs by what HarfBuzz moves them", async (_, file) => {
    const ttf = await made(file), tables = readTables(ttf), names = glyphNames(tables), rows = kernRows(tables.get("GPOS"), names.length);
    const shape = await shaper(ttf);
    for (const pair of ["AV", "To", "Ty", "LT", "VA", "P.", "nn"]) {
      const [kerned, plain] = [shape(pair, "en"), shape(pair, "en", ["-kern"])].map((s) => /^(\d+)@(-?\d+),\S+ (\d+)@/.exec(s)!);
      expect(rows.get(Number(kerned![1]))?.[Number(kerned![3])] ?? 0, pair).toBe(Number(kerned![2]) - Number(plain![2]));
    }
  });
  it("names files as UFO does, apart also where capitals and small letters are one", () => {
    expect(glifNames([".notdef", "A", "a", "a_", "AE", "con", "f_i.alt"])).toEqual(["_notdef.glif", "A_.glif", "a.glif", "a_000000000000001.glif", "A_E_.glif", "_con.glif", "f_i.alt.glif"]);
  });
});
