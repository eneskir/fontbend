import { describe, expect, it } from "vitest";
import { catalogFiles, checksumOk, shaper } from "./fixtures";
import { kernLetters, kernText, readKerns } from "./kern";
import { withSynthetic } from "./axis";
import { blankFont } from "./blank";
import { readFontFile } from "./open";
import { previewFont } from "./previewFont";
import { readTables, view } from "./sfnt";

const em = (font: Uint8Array) => view(readTables(font).get("head")!).getUint16(18);
/** The first glyph's advance in `text` as HarfBuzz shapes it. */
const advance = (shape: (t: string, l: string) => string, text: string) => Number(/@(-?\d+)/.exec(shape(text, "en"))![1]);

describe("Pair spacing", () => {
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
    expect(() => previewFont(kerned, withSynthetic(opened.file.axes, false), null, true)).not.toThrow();
  });
});
