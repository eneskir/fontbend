import { describe, expect, it } from "vitest";
import { BLANK_CHARS, BLANK_FAMILY, BLANK_SHA256, blankFont } from "./blank";
import { glyphMap } from "./cmap";
import { drawLetters } from "./draw";
import { checksumOk, shaper } from "./fixtures";
import { readFontFile } from "./open";
import { readTables } from "./sfnt";
import { fitOutline } from "./svg";
import { variableGlyph } from "./variation";

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

describe("The blank alphabet", () => {
  it("is the same bytes every time, which My fonts finds it by", async () => {
    const font = blankFont();
    expect(blankFont()).toEqual(font);
    expect(checksumOk(font)).toBe(true);
    expect(hex(await crypto.subtle.digest("SHA-256", font as BufferSource))).toBe(BLANK_SHA256);
  });

  it("opens as a font of its own with no axes and a slot for every character", async () => {
    const opened = await readFontFile(blankFont(), async (b) => b);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.file.family).toBe(BLANK_FAMILY);
    expect(opened.file.axes).toEqual([]);
    expect(opened.file.license).toBe("unknown");
    const map = glyphMap(readTables(opened.file.bytes).get("cmap")!);
    const slots = [...BLANK_CHARS].map((c) => map.get(c.charCodeAt(0)));
    expect(new Set(slots).size).toBe(BLANK_CHARS.length);
    expect(slots.every((g) => g !== undefined && g > 1)).toBe(true);
  });

  it("draws one slot without touching the others, and shapes a line", async () => {
    const star = fitOutline(`<svg viewBox="0 0 10 10"><polygon points="5,0 6,4 10,4 7,6 8,10 5,8 2,10 3,6 0,4 4,4"/></svg>`, 700)!.outline;
    const opened = await readFontFile(blankFont(), async (b) => b);
    if (!opened.ok) throw new Error("the blank alphabet did not open");
    const drawn = drawLetters(opened.file.bytes, { A: star });
    const at = (font: Uint8Array, c: string) => variableGlyph(font, c.codePointAt(0)!)!({}).points.length;
    expect(at(drawn, "A")).not.toBe(at(opened.file.bytes, "A"));
    expect(at(drawn, "B")).toBe(at(opened.file.bytes, "B"));
    expect((await shaper(drawn))("Ab 1", "en").split(" ")).toHaveLength(4);
  });
});
