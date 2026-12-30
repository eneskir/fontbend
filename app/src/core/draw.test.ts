import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { blankFont } from "./blank";
import { drawLetters, withXHeight, writeCmap, drawingsKey, drawingsText, readDrawings } from "./draw";
import { catalogFiles, inter, recursive, shaper } from "./fixtures";
import { glyphData } from "./glyf";
import { addLookup, readGsub, swapped, writeGsub, writeSingles } from "./gsub";
import { KITS } from "./kit";
import { wholeAlphabet } from "./kitExtras";
import { advanceOffset } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { shapesOf } from "./shapes";
import { fitOutline } from "./svg";
import { variableGlyph } from "./variation";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const STAR = `<svg viewBox="0 0 100 100"><polygon points="50,0 61,35 98,35 68,57 79,91 50,70 21,91 32,57 2,35 39,35"/></svg>`;
const star = fitOutline(STAR, 700)!.outline;

function advance(bytes: Uint8Array, code: number): number {
  const t = readTables(bytes), g = glyphMap(t.get("cmap")!).get(code)!;
  return view(t.get("hmtx")!).getUint16(advanceOffset(t.get("hhea")!, g));
}

/** The box a font says its letters stay in, and the one they do: left, bottom, right, top. */
function boxes(bytes: Uint8Array): { said: number[]; real: number[] } {
  const t = readTables(bytes), of = (v: DataView, at: number) => [0, 2, 4, 6].map((k) => v.getInt16(at + k));
  const all = [...new Set(glyphMap(t.get("cmap")!).values())].map((g) => glyphData(t, g)).filter((d) => d && d.length >= 10).map((d) => of(view(d!), 2));
  return { said: of(view(t.get("head")!), 36), real: [0, 1, 2, 3].map((k) => Math[k < 2 ? "min" : "max"](...all.map((b) => b[k]!))) };
}

describe("the user's drawings as letters", () => {
  it("moves the acute with my q", async () => {
    const acute = async (font: Uint8Array) => {
      const row = (await shaper(font))("q\u0301", "en").split(" ");
      return Number(row[0]!.split("@")[1]!.split(",")[0]) + Number(row[1]!.split(",")[1]);
    };
    const t = readTables(inter), q = view(glyphData(t, glyphMap(t.get("cmap")!).get(113)!)!);
    const center = (q.getInt16(2) + q.getInt16(6)) / 2, old = await acute(inter);
    for (const x of [Math.round(center * 1000 / 2048), 900]) {
      const font = drawLetters(inter, { q: { d: `M${x - 100} 0L${x - 100} 700L${x + 100} 700L${x + 100} 0Z`, advance: 1200 } });
      expect(Math.abs((await acute(font)) - old - (x * 2.048 - center))).toBeLessThan(2);
    }
  });

  it("draws my q in a font whose accent places are damaged", () => {
    const t = readTables(inter), g = readGsub(t.get("GPOS")!, 9), gpos = t.get("GPOS")!.slice();
    for (const l of g.lookups) if (l.type === 4 && "at" in l) for (const at of l.at) view(gpos).setUint16(at, 9);
    t.set("GPOS", gpos);
    const made = readTables(drawLetters(writeFont(inter, t), { q: { ...star, advance: 1200 } }));
    expect(made.get("GPOS")).toEqual(gpos);
  });

  it("keeps my a when slanted and still offers the other a", async () => {
    const t = readTables(recursive), g = readGsub(t.get("GSUB")!), a = glyphMap(t.get("cmap")!).get(97)!;
    const target = swapped(g).get(a)![0]!;
    t.set("GSUB", writeGsub(addLookup(g, "ss20", { type: 1, flag: 0, markSet: null, data: [writeSingles([[a, target]])] })));
    const original = writeFont(recursive, t), font = drawLetters(original, { a: { ...star, advance: 1200 } });
    const plain = await shaper(font), slanted = await shaper(font, { slnt: -15 });
    expect(slanted("a", "en")).toBe(plain("a", "en"));
    expect(plain("a", "en", ["ss20"])).toBe((await shaper(original))("a", "en", ["ss20"]));
  });

  // Chrome leaves a line out of the parts of a page that box does not reach: g and y of a drawn alphabet lost their tails.
  it("stay inside the box the font gives for all its letters", () => {
    for (const font of [drawLetters(blankFont(), wholeAlphabet(KITS.narrow)), drawLetters(file("inter"), { g: { advance: 600, d: "M-900 -900L-900 1800L4000 1800L4000 -900Z" } })]) {
      const { said, real } = boxes(font);
      expect(said.map((v, k) => (k < 2 ? v <= real[k]! : v >= real[k]!)), `${said} for ${real}`).toEqual([true, true, true, true]);
    }
  });

  it("write each drawing with its code point and advance, and read them back", () => {
    const drawings = { "\u{E000}": star, a: star };
    const text = drawingsText(drawings);
    expect(text.startsWith(`61.${star.advance}.M`)).toBe(true);
    expect(readDrawings(text)).toEqual(drawings);
    expect(readDrawings("")).toEqual({});
    for (const bad of ["20.500.M0 0L1 0L1 1Z", "61.500.M0 0L1 0", "61.x.M0 0L1 0L1 1Z", `61.5.M0 0L1 0L1 1Z|61.5.M0 0L1 0L1 1Z`]) expect(readDrawings(bad)).toBeNull();
    expect(drawingsKey(drawings)).toBe(drawingsKey({ a: star, "\u{E000}": star }));
    expect(drawingsKey(drawings)).not.toBe(drawingsKey({ a: star }));
    expect(drawingsKey({ a: { ...star, shapes: shapesOf(star)!.shapes } })).not.toBe(drawingsKey({ a: star }));
  });

  it("stay apart where the font has one glyph for both characters", () => {
    const font = file("inter"), t = readTables(font), map = new Map(glyphMap(t.get("cmap")!)), A = map.get(0x41)!;
    const shared = writeFont(font, new Map(t).set("cmap", writeCmap(t.get("cmap")!, map.set(0x410, A))));
    const made = drawLetters(shared, { A: star, "\u0410": { ...star, advance: 333 } }), now = glyphMap(readTables(made).get("cmap")!);
    expect(now.get(0x41)).toBe(A);
    expect(now.get(0x410)).not.toBe(A);
    expect([advance(made, 0x41), advance(made, 0x410)]).toEqual([star.advance, 333].map((n) => Math.round((n * view(t.get("head")!).getUint16(18)) / 1000)));
    // Drawn alone, it changes both, as they are one letter of the font.
    expect(glyphMap(readTables(drawLetters(shared, { A: star })).get("cmap")!).get(0x410)).toBe(A);
  });

  it("are found in a font whose characters are too scattered for the short map", () => {
    for (const n of [8187, 8188, 8189, 9000]) {
      const map = new Map(Array.from({ length: n }, (_, i) => [0x20 + i * 2, (i * 7) % 60000 + 1])), written = writeCmap(null, map);
      expect(glyphMap(written), `${n}`).toEqual(map);
      const v = view(written), at = v.getUint32(8);
      expect(v.getUint16(at + 2), `${n}`).toBe(16 + (v.getUint16(at + 6) / 2) * 8);
    }
  });

  it("replace a letter and add a symbol, both as drawn at every axis value, leaving the other letters", () => {
    const font = file("roboto-flex"), em = 2048;
    const made = drawLetters(font, { a: star, "\u{E000}": star });
    const map = glyphMap(readTables(made).get("cmap")!), before = glyphMap(readTables(font).get("cmap")!);
    expect(map.size).toBe(before.size + 1);
    for (const [c, g] of before) expect(map.get(c)).toBe(g);
    const count = view(readTables(font).get("maxp")!).getUint16(4);
    expect(map.get(0xe000)).toBe(count);
    expect(view(readTables(made).get("maxp")!).getUint16(4)).toBe(count + 1);
    for (const code of [0x61, 0xe000]) {
      const at400 = variableGlyph(made, code)!({}).points, at900 = variableGlyph(made, code)!({ wght: 900 }).points;
      expect(at900).toEqual(at400);
      expect(Math.max(...at400.map((p) => p.y))).toBeCloseTo((700 * em) / 1000, -1);
      expect(advance(made, code)).toBe(Math.round((star.advance * em) / 1000));
    }
    expect(variableGlyph(made, 0x62)!({ wght: 900 })).toEqual(variableGlyph(font, 0x62)!({ wght: 900 }));
    expect(drawLetters(font, {})).toBe(font);
  });
  it("raise the heights Windows cuts ink off at to a letter that passes them, and leave the lines as far apart", () => {
    const heights = (f: Uint8Array) => { const o = view(readTables(f).get("OS/2")!), h = view(readTables(f).get("hhea")!); return { cut: [o.getUint16(74), o.getUint16(76)], line: [o.getInt16(68), o.getInt16(70), o.getInt16(72)], mac: [h.getInt16(4), h.getInt16(6), h.getInt16(8)] }; };
    const box = (foot: number, top: number) => ({ d: `M0 ${foot}L0 ${top}L100 ${top}L100 ${foot}Z`, advance: 100 }), blank = blankFont(), was = heights(blank);
    expect(heights(drawLetters(blank, { a: box(0, 500) }))).toEqual(was);
    expect(heights(drawLetters(blank, { a: box(-340, 1040) }))).toEqual({ cut: [1040, 340], line: [1000, -200, 0], mac: [1000, -200, 0] });
    expect(heights(drawLetters(blank, { a: box(-340, 500) })).mac).toEqual([860, -340, 0]);
    expect(heights(drawLetters(blank, { a: box(0, 900) })).mac).toEqual([950, -250, 0]);
    expect(was.mac).toEqual([800, -200, 200]);
    expect(view(readTables(withXHeight(blank, 560)).get("OS/2")!).getInt16(86)).toBe(560);
  });

  // Letters at the end of a font may share one width in the file.
  it("leave the width of every other letter as it was", () => {
    for (const [id, one, others] of [["fraunces", "ź", "żž"], ["evenly-mono", "a", "bc"]] as const) {
      const font = file(id), made = drawLetters(font, { [one]: { ...star, advance: 900 } }), em = view(readTables(font).get("head")!).getUint16(18);
      expect(advance(made, one.codePointAt(0)!)).toBe(Math.round(0.9 * em));
      for (const c of others) expect(advance(made, c.codePointAt(0)!), c).toBe(advance(font, c.codePointAt(0)!));
    }
  });

  it("are refused where the file has no room for the numbers, not written wrong", () => {
    expect(() => drawLetters(file("inter"), { a: { advance: 600, d: "M0 0L0 500L17000 500L17000 0Z" } })).toThrow(RangeError);
  });
});
