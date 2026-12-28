import { describe, expect, it } from "vitest";
import { blankFont } from "./blank";
import { cffToTrueType } from "./cff";
import { drawLetters } from "./draw";
import { outline, type Glyph } from "./glyf";
import { glyphNames } from "./glyphNames";
import { KIT, kitDrawings } from "./kit";
import { readFontFile } from "./open";
import { advances, toOtf } from "./otf";
import { readTables, view, writeFont } from "./sfnt";

const bytes = (...parts: (number | Uint8Array | number[])[]) => Uint8Array.from(parts.flatMap((p) => (typeof p === "number" ? [p] : [...p])));
/** A number as charstrings and dictionaries both write it. */
const n = (v: number) => (v >= -107 && v <= 107 ? [v + 139] : [28, (v >> 8) & 255, v & 255]);
const nums = (...v: number[]) => v.flatMap(n);
const index = (items: Uint8Array[]) => {
  if (!items.length) return bytes(0, 0);
  let at = 1;
  const ends = [at, ...items.map((i) => (at += i.length))];
  return bytes(items.length >> 8, items.length & 255, 2, ends.flatMap((e) => [e >> 8, e & 255]), ...items);
};
const word = (v: number) => [29, v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];

type Made = { glyphs: number[][]; local?: number[][]; global?: number[][]; sids?: number[]; cid?: boolean; matrix?: number[] };
/** An OTF of `glyphs` as charstrings, after .notdef; `cid` puts the subroutines in a font dictionary, as large fonts do. */
function otf({ glyphs, local = [], global = [], sids = glyphs.map((_, i) => 34 + i), cid = false, matrix = [] }: Made): Uint8Array {
  const all = [[14], ...glyphs].map((g) => bytes(g)), head = bytes(1, 0, 4, 2), name = index([bytes(65)]), strings = index([]), subrs = index(global.map((s) => bytes(s)));
  const chars = index(all), privates = bytes(...(local.length ? [n(2), 19] : [])), locals = local.length ? index(local.map((s) => bytes(s))) : bytes();
  const charset = bytes(0, sids.flatMap((s) => [s >> 8, s & 255])), select = bytes(3, 0, 1, 0, 0, 0, all.length >> 8, all.length);
  // Offsets are written at a fixed size, so the dictionary's length does not move them.
  const lay = (o: { chars: number; charset: number; priv: number; select: number; parts: number }) => index([cid
    ? bytes(n(0), n(0), n(0), 12, 30, word(o.charset), 15, word(o.chars), 17, word(o.parts), 12, 36, word(o.select), 12, 37)
    : bytes(matrix, word(o.charset), 15, word(o.chars), 17, word(privates.length), word(o.priv), 18)]);
  const start = head.length + name.length + lay({ chars: 0, charset: 0, priv: 0, select: 0, parts: 0 }).length + strings.length + subrs.length;
  const at = { chars: start, charset: start + chars.length, priv: start + chars.length + charset.length, select: 0, parts: 0 };
  at.select = at.priv + privates.length + locals.length;
  at.parts = at.select + select.length;
  const cff = bytes(head, name, lay(at), strings, subrs, chars, charset, privates, locals, select, index([bytes(word(privates.length), word(at.priv), 18)]));
  const tables = readTables(blankFont()), maxp = Uint8Array.of(0, 0, 0x50, 0, 0, all.length), hhea = tables.get("hhea")!.slice(), hmtx = new Uint8Array(all.length * 4).fill(1);
  view(hhea).setUint16(34, all.length);
  for (const tag of ["glyf", "loca"]) tables.delete(tag);
  return writeFont(Uint8Array.of(0x4f, 0x54, 0x54, 0x4f), tables.set("CFF ", cff).set("maxp", maxp).set("hhea", hhea).set("hmtx", hmtx));
}
/** The first glyph after .notdef, as its corners in drawing order (TrueType runs them the other way), curves by their ends only. */
const drawn = (made: Made, gid = 1): Glyph => outline(readTables(cffToTrueType(otf(made))), gid)!;
const corners = (g: Glyph) => g.ends.map((end, i) => { const ring = g.points.slice(i ? g.ends[i - 1]! + 1 : 0, end + 1); return [ring[0]!, ...ring.slice(1).reverse()].filter((p) => p.on).map((p) => `${p.x},${p.y}`).join(" "); });
const SQUARE = [...nums(100, 0), 21, ...nums(100, 100, -100), 6, 14];

describe("PostScript outlines as TrueType ones", () => {
  it("bring a whole alphabet back from an OTF as it was, names and widths too", () => {
    const ttf = drawLetters(blankFont(), kitDrawings(KIT)), was = readTables(ttf), now = readTables(cffToTrueType(toOtf(ttf)));
    expect(advances(now)).toEqual(advances(was));
    expect(glyphNames(now)).toEqual(glyphNames(was));
    const box = (g: Glyph) => [Math.min(...g.points.map((p) => p.x)), Math.min(...g.points.map((p) => p.y)), Math.max(...g.points.map((p) => p.x)), Math.max(...g.points.map((p) => p.y))];
    const area = (g: Glyph) => g.ends.reduce((sum, end, i) => { const r = g.points.slice(i ? g.ends[i - 1]! + 1 : 0, end + 1); return sum + r.reduce((a, p, k) => a + (p.x * r[(k + 1) % r.length]!.y - r[(k + 1) % r.length]!.x * p.y) / 2, 0); }, 0);
    for (let g = 0; g < advances(was).length; g++) {
      const a = outline(was, g)!, b = outline(now, g)!;
      expect(b.ends.length, `glyph ${g}`).toBe(a.ends.length);
      if (!a.points.length) continue;
      box(b).forEach((v, i) => expect(Math.abs(v - box(a)[i]!), `glyph ${g}`).toBeLessThanOrEqual(1));
      expect(area(b) / area(a), `glyph ${g}`).toBeGreaterThan(0.9);
    }
  });

  it("follow a font that leans or narrows its letters by its matrix", () => {
    const real = (text: string) => [30, ...(text + (text.length % 2 ? "f" : "ff")).match(/../g)!.map((h) => parseInt(h.replaceAll(".", "a"), 16))];
    const by = (...m: string[]) => corners(drawn({ glyphs: [SQUARE], matrix: [...m.flatMap(real), 12, 7] }));
    expect(by(".001", "0", ".0002", ".001", "0", "0")).toEqual(["100,0 200,0 220,100 120,100"]);
    expect(by(".0005", "0", "0", ".001", "0", "0")).toEqual(["50,0 100,0 100,100 50,100"]);
    expect(by(".001", "0", "0", ".001", "0", "0")).toEqual(["100,0 200,0 200,100 100,100"]);
  });

  it("draw lines, with a width before the first command or without one", () => {
    expect(corners(drawn({ glyphs: [SQUARE] }))).toEqual(["100,0 200,0 200,100 100,100"]);
    expect(corners(drawn({ glyphs: [[...nums(-20), ...SQUARE]] }))).toEqual(["100,0 200,0 200,100 100,100"]);
    expect(corners(drawn({ glyphs: [[...nums(55, 10), 22, ...nums(50, 60, 0, 40), 5, 14]] }))).toEqual(["10,0 60,60 60,100"]);
    expect(corners(drawn({ glyphs: [[...nums(10), 4, ...nums(50, 60, -50), 7, 14]] }))).toEqual(["0,10 0,60 60,60 60,10"]);
  });

  it("skip hints and their masks, which would otherwise be read as commands", () => {
    // Nine hints take two bytes of mask; the second here is also the command that ends a glyph.
    const hints = Array.from({ length: 18 }, () => 10);
    expect(corners(drawn({ glyphs: [[...nums(...hints.slice(0, 8)), 18, ...nums(...hints.slice(8)), 19, 255, 14, ...SQUARE]] }))).toEqual(["100,0 200,0 200,100 100,100"]);
  });

  it("draw every kind of curve to where it ends", () => {
    const from0 = (...code: number[]) => corners(drawn({ glyphs: [[...nums(0), 22, ...code, 14]] })).map((c) => c.split(" ").at(-1));
    expect(from0(...nums(10, 0, 20, 30, 0, 40), 8)).toEqual(["30,70"]);
    expect(from0(...nums(10, 0, 20, 30, 0, 40, -50, 5), 24)).toEqual(["-20,75"]);
    expect(from0(...nums(60, 5, 10, 0, 20, 30, 0, 40), 25)).toEqual(["90,75"]);
    expect(from0(...nums(7, 10, 20, 30, 40), 26)).toEqual(["27,80"]);
    expect(from0(...nums(7, 10, 20, 30, 40), 27)).toEqual(["70,37"]);
    expect(from0(...nums(10, 20, 30, 40, 5), 31)).toEqual(["35,70"]);
    expect(from0(...nums(10, 20, 30, 40, 5), 30)).toEqual(["60,45"]);
    expect(from0(...nums(10, 20, 30, 40, 50, 20, 30, 10), 31)).toEqual(["60,150"]);
    // The four flexes: hflex, flex, hflex1, flex1.
    expect(from0(...nums(10, 20, 5, 30, 30, 20, 10), 12, 34)).toEqual(["120,0"]);
    expect(from0(...nums(10, 0, 20, 5, 30, 0, 30, 0, 20, -5, 10, 3, 50), 12, 35)).toEqual(["120,3"]);
    expect(from0(...nums(10, 1, 20, 5, 30, 30, 20, -4, 10), 12, 36)).toEqual(["120,0"]);
    expect(from0(...nums(10, 0, 20, 5, 30, 0, 30, 0, 20, -4, 10), 12, 37)).toEqual(["120,0"]);
  });

  it("run subroutines of the font and of its parts", () => {
    const side = [...nums(100, 100, -100), 6, 11], call = nums(-107);
    const glyph = [...nums(100, 0), 21];
    expect(corners(drawn({ glyphs: [[...glyph, ...call, 10, 14]], local: [side] }))).toEqual(["100,0 200,0 200,100 100,100"]);
    expect(corners(drawn({ glyphs: [[...glyph, ...call, 29, 14]], global: [side] }))).toEqual(["100,0 200,0 200,100 100,100"]);
    expect(corners(drawn({ glyphs: [[...glyph, ...call, 10, 14]], local: [side], cid: true }))).toEqual(["100,0 200,0 200,100 100,100"]);
    expect(() => drawn({ glyphs: [[...call, 10, 14]], local: [[...call, 10, 11]] })).toThrow("without end");
    expect(() => drawn({ glyphs: [[...call, 10, 14]] })).toThrow("subroutine is missing");
  });

  it("put an old accented letter together from its two parts", () => {
    // Name numbers 34 (A) and 125 (acute accent), codes 65 and 194 in the standard encoding.
    const both = drawn({ glyphs: [SQUARE, SQUARE, [...nums(30, 200, 65, 194), 14]], sids: [34, 125, 171] }, 3);
    expect(corners(both)).toEqual(["100,0 200,0 200,100 100,100", "130,200 230,200 230,300 130,300"]);
  });

  it("follow a font that says how large its units are", () => {
    // 0.002 to the em of 1: twice the usual thousandth.
    const twice = [[30, 0xa0, 0x02, 0xff], 139, 139, [30, 0xa0, 0x02, 0xff], 139, 139, 12, 7].flat();
    expect(corners(drawn({ glyphs: [SQUARE], matrix: twice }))).toEqual(["200,0 400,0 400,200 200,200"]);
  });

  it("open as any other font, and say so when they can't be read", async () => {
    const open = (b: Uint8Array) => readFontFile(b, async (x) => x), good = await open(toOtf(drawLetters(blankFont(), kitDrawings(KIT))));
    expect(good.ok && good.file.axes).toEqual([]);
    const cut = await open(otf({ glyphs: [[...nums(1), 9, 14]] }));
    expect(!cut.ok && cut.problem.kind).toBe("broken");
  });
});
