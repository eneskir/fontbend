import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { withSynthetic } from "./axis";
import { fontMaker } from "./build";
import { CHARS, fraunces, inter } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { readFontFile } from "./open";
import { seedVariable } from "./seed";
import { readTables, view, writeFont } from "./sfnt";
import { variableGlyph } from "./variation";

const hb = await loadInstancer(await initWasm({}));
const names = { family: "Test Fontbend", style: "Regular" as const };

/** The font at its default, with no axes: one drawing, as a font editor exports a single master. */
function oneDrawing(font: Uint8Array): Uint8Array {
  const fvar = readTables(font).get("fvar")!, v = view(fvar);
  const pins = Object.fromEntries(Array.from({ length: v.getUint16(8) }, (_, i) => {
    const at = v.getUint16(4) + i * v.getUint16(10);
    return [String.fromCharCode(...fvar.subarray(at, at + 4)), v.getInt32(at + 8) / 65536];
  }));
  return hb.instance(font, pins, {}, null);
}

/** How wide a letter's outline is. */
function width(font: Uint8Array, c: string): number {
  const xs = variableGlyph(seedVariable(font), c.codePointAt(0)!)!({}).points.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs);
}

describe("a font of one drawing", () => {
  it.each([["Inter", inter], ["Fraunces", fraunces]])("%s opens with no axes of its own, every other table as it was", async (_, font) => {
    const plain = oneDrawing(font);
    expect(readTables(plain).has("fvar")).toBe(false);
    const opened = await readFontFile(plain, async (b) => b);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.file.axes).toEqual([]);
    const before = readTables(plain), after = readTables(opened.file.bytes);
    // head differs only in the whole file's checksum.
    const unsummed = (tag: string, data: Uint8Array) => (tag === "head" ? Uint8Array.from(data, (x, i) => (i >= 8 && i < 12 ? 0 : x)) : data);
    for (const [tag, data] of before) if (tag !== "GDEF") expect([tag, unsummed(tag, after.get(tag)!)]).toEqual([tag, unsummed(tag, data)]);
    expect([...after.keys()].filter((t) => !before.has(t)).sort()).toEqual(["fvar", "gvar", ...(before.has("GDEF") || !before.has("GPOS") ? [] : ["GDEF"])].sort());
  });

  it.each([["Inter", inter], ["Fraunces", fraunces]])("%s downloads as drawn, and stretched by Fontbend's own axes", async (_, font) => {
    const plain = oneDrawing(font);
    const opened = await readFontFile(plain, async (b) => b);
    if (!opened.ok) throw new Error("not opened");
    const make = fontMaker(hb, { original: opened.file.bytes, category: null, axes: withSynthetic(opened.file.axes, false) });
    const same = make({}, names).bytes, wide = make({ wdth: 125 }, names).bytes;
    for (const made of [same, wide]) expect(readTables(made).has("fvar")).toBe(false);
    const glyphs = (f: Uint8Array) => CHARS.map((c) => variableGlyph(seedVariable(f), c.codePointAt(0)!)?.({}).points.map((p) => [p.x, p.y]).join(" "));
    expect(glyphs(same)).toEqual(glyphs(plain));
    for (const c of "nHo") expect(Math.abs(width(wide, c) - width(plain, c) * 1.25)).toBeLessThanOrEqual(2);
  });

  it("lengthens an older GDEF and keeps what it points to", () => {
    // GDEF 1.0: a header of four offsets, then a glyph class definition (format 1, glyphs 1-2 bases).
    const old = new Uint8Array([0, 1, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 2, 0, 1, 0, 1]);
    const tables = readTables(oneDrawing(inter));
    tables.set("GDEF", old);
    const seeded = readTables(seedVariable(writeFont(oneDrawing(inter), tables))).get("GDEF")!, v = view(seeded);
    expect([v.getUint16(0), v.getUint16(2), v.getUint16(4)]).toEqual([1, 3, 18]);
    expect([...seeded.subarray(18, 18 + 10)]).toEqual([...old.subarray(12)]);
    const store = v.getUint32(14);
    expect(store).toBeGreaterThan(0);
    expect(view(seeded.subarray(store)).getUint16(0)).toBe(1);
  });

  it("leaves a font with axes as it is", () => {
    expect(seedVariable(inter)).toBe(inter);
  });
});
