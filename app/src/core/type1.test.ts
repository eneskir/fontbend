import { describe, expect, it } from "vitest";
import { readFontFile, type Opened } from "./open";
import { charsOfName } from "./psNames";
import { readTables } from "./sfnt";
import { isType1, readMetrics, readType1 } from "./type1";
import { makeZip } from "./zip";

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0)), joined = (...parts: readonly (string | Uint8Array | readonly number[])[]) => Uint8Array.from(parts.flatMap((p) => [...(typeof p === "string" ? bytes(p) : p)]));
const ciphered = (b: Uint8Array, key: number) => { let r = key; return b.map((v) => { const c = v ^ (r >> 8); r = ((c + r) * 52845 + 22719) & 0xffff; return c; }); };
const num = (v: number): number[] => (Math.abs(v) <= 107 ? [v + 139] : v > 0 && v <= 1131 ? [247 + ((v - 108) >> 8), (v - 108) & 255] : v < 0 && v >= -1131 ? [251 + ((-v - 108) >> 8), (-v - 108) & 255] : [255, (v >> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
/** A glyph's program from words: numbers, and the commands' names. */
const COMMANDS: Readonly<Record<string, readonly number[]>> = { hstem: [1], vmoveto: [4], rlineto: [5], hlineto: [6], vlineto: [7], rrcurveto: [8], closepath: [9], callsubr: [10], return: [11], hsbw: [13], endchar: [14], rmoveto: [21], hmoveto: [22], vhcurveto: [30], hvcurveto: [31], seac: [12, 6], div: [12, 12], callothersubr: [12, 16], pop: [12, 17], setcurrentpoint: [12, 33] };
const program = (text: string) => Uint8Array.from(text.split(" ").flatMap((w) => COMMANDS[w] ?? num(Number(w))));

// The four subroutines every Type 1 font starts with: a bend's end, its start, one of its places, and hints changed on the way.
const SUBRS = ["3 0 callothersubr pop pop setcurrentpoint return", "0 1 callothersubr return", "0 2 callothersubr return", "return"];
const GLYPHS: Readonly<Record<string, string>> = {
  ".notdef": "0 500 hsbw endchar",
  A: "20 640 hsbw 0 20 hstem 0 hmoveto 600 hlineto -300 700 rlineto closepath endchar",
  V: "10 620 hsbw 700 vmoveto 600 hlineto -300 -700 rlineto closepath endchar",
  a: "40 520 hsbw 220 vmoveto 120 100 100 120 vhcurveto 3 1 3 callothersubr pop callsubr 120 100 -100 -120 hvcurveto -440 hlineto closepath endchar",
  acute: "30 300 hsbw 560 vmoveto 80 hlineto 60 120 rlineto -90 hlineto closepath endchar",
  aacute: "40 520 hsbw 30 150 20 97 194 seac",
  // Its foot is bent by six units, and its height is written as a fraction.
  l: "60 300 hsbw 0 hmoveto 1 callsubr 90 0 rmoveto 2 callsubr -60 0 rmoveto 2 callsubr 30 6 rmoveto 2 callsubr 30 0 rmoveto 2 callsubr 30 0 rmoveto 2 callsubr 30 -6 rmoveto 2 callsubr 30 0 rmoveto 2 callsubr 50 240 0 0 callsubr 1400 2 div vlineto -180 hlineto closepath endchar",
  a17: "50 800 hsbw 100 vmoveto 700 hlineto 500 vlineto -700 hlineto closepath endchar",
};

function type1({ hex = false, blocks = true, matrix = "0.001 0 0 0.001 0 0", extra = "" } = {}): Uint8Array {
  const locked = (b: Uint8Array) => ciphered(joined([0, 0, 0, 0], b), 4330);
  const entry = (before: string, text: string, after: string) => { const p = locked(program(text)); return joined(`${before} ${p.length} RD `, p, ` ${after}\n`); };
  const head = `%!PS-AdobeFont-1.0: Test 001.002\n/FontInfo 9 dict dup begin\n/version (001.002) readonly def\n/Notice (Copyright \\(c\\) 1993 Someone \\251) readonly def\n/FullName (Old Face Bold Oblique) readonly def\n/FamilyName (Old Face) readonly def\n/Weight (Bold) readonly def\n/ItalicAngle -12 def\nend\n${extra}/FontMatrix [${matrix}] readonly def\n/Encoding 256 array\ndup 65 /A put\ndup 8#101 /V put\ndup 34 /a17 put\nreadonly def\n/FontBBox {-100 -240 1200 960} readonly def\ncurrentfile eexec\n`;
  const inside = joined("dup /Private 8 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/lenIV 4 def\n", `/Subrs ${SUBRS.length} array\n`, ...SUBRS.map((s, i) => entry(`dup ${i}`, s, "NP")), "ND\n", `2 index /CharStrings ${Object.keys(GLYPHS).length} dict dup begin\n`, ...Object.entries(GLYPHS).map(([n, p]) => entry(`/${n}`, p, "ND")), "end\nend\nmark currentfile closefile\n");
  const body = ciphered(joined([0, 0, 0, 0], inside), 55665), tail = `${"0".repeat(64)}\ncleartomark\n`;
  const block = (kind: number, b: Uint8Array | string) => joined([0x80, kind, b.length & 255, b.length >> 8, 0, 0], b);
  if (blocks) return joined(block(1, head), block(2, body), block(1, tail), [0x80, 3]);
  return joined(head, hex ? [...body].map((v, i) => v.toString(16).padStart(2, "0") + (i % 32 === 31 ? "\n" : "")).join("") : body, "\n", tail);
}

const AFM = "StartFontMetrics 4.1\nAscender 750\nDescender -250\nStartKernPairs 3\nKPX A V -80\nKPX V aacute -40\nKPX A missing -10\nEndKernPairs\nEndFontMetrics\n";
const opened = (o: Opened) => { if (!o.ok) throw new Error(JSON.stringify(o.problem)); return o.file; };
const noWoff = () => Promise.reject(new Error("no WOFF2 here"));

describe("an old Type 1 font", () => {
  it("reads the same letters from both kinds of file", () => {
    const pfb = readType1(type1()), pfa = readType1(type1({ hex: true, blocks: false })), raw = readType1(type1({ blocks: false }));
    expect(pfa.glyphs).toEqual(pfb.glyphs);
    expect(raw.glyphs).toEqual(pfb.glyphs);
    expect([pfb.family, pfb.style, pfb.weight, pfb.italicAngle, pfb.em, pfb.ascender, pfb.descender, pfb.version]).toEqual(["Old Face", "Bold Italic", 700, -12, 1000, 960, -240, "001.002"]);
    expect(pfb.names.get(0)).toBe("Copyright (c) 1993 Someone \u00a9");
  });

  it("draws lines, curves, shallow bends and accented letters", () => {
    const { glyphs } = readType1(type1()), glyph = (n: string) => glyphs.find((g) => g.name === n)!;
    expect(glyph("A")).toMatchObject({ chars: [65], width: 640, contours: [{ start: { x: 20, y: 0 }, segs: [{ to: { x: 620, y: 0 } }, { to: { x: 320, y: 700 } }] }] });
    expect(glyph("a").contours[0]!.segs.slice(0, 2)).toEqual([{ a: { x: 40, y: 340 }, b: { x: 140, y: 440 }, to: { x: 260, y: 440 } }, { a: { x: 380, y: 440 }, b: { x: 480, y: 340 }, to: { x: 480, y: 220 } }]);
    expect(glyph("l").contours).toEqual([{ start: { x: 60, y: 0 }, segs: [{ a: { x: 90, y: 0 }, b: { x: 120, y: 6 }, to: { x: 150, y: 6 } }, { a: { x: 180, y: 6 }, b: { x: 210, y: 0 }, to: { x: 240, y: 0 } }, { to: { x: 240, y: 700 } }, { to: { x: 60, y: 700 } }] }]);
    expect(glyph("aacute")).toMatchObject({ chars: [0xe1], parts: [{ base: "a", m: [1, 0, 0, 1, 0, 0] }, { base: "acute", m: [1, 0, 0, 1, 160, 20] }] });
  });

  it("puts a picture with a name of its own on the key it sat on", () => {
    expect(readType1(type1()).glyphs.find((g) => g.name === "a17")!.chars).toEqual([34]);
  });

  it("follows a font that is drawn slanted or on another scale", () => {
    const A = readType1(type1({ matrix: "0.0005 0 0.0001 0.0005 0 0" }));
    expect(A.em).toBe(2000);
    expect(A.glyphs.find((g) => g.name === "A")!.contours[0]!.segs[1]).toEqual({ to: { x: 460, y: 700 } });
  });

  it("takes the pairs from the file beside it, in both of its forms", () => {
    const pairs = [["A", "V", -80], ["V", "aacute", -40]];
    expect(readType1(type1(), readMetrics(bytes(AFM))).kerning.pairs).toEqual(pairs);
    const pfm = new Uint8Array(147 + 2 + 8), v = new DataView(pfm.buffer);
    v.setUint16(0, 0x100, true); v.setUint32(2, pfm.length, true); v.setUint32(131, 147, true); v.setUint16(147, 2, true);
    pfm.set([65, 86], 149); v.setInt16(151, -80, true); pfm.set([86, 0xe1], 153); v.setInt16(155, -40, true);
    expect(readType1(type1(), readMetrics(pfm)).kerning.pairs).toEqual(pairs);
    expect(readMetrics(bytes("something else")).pairs).toEqual([]);
    // Some programs write both ways a letter moves, and set the lines in.
    expect(readMetrics(bytes("StartFontMetrics 4.1\n  KP A V -80 0\n\tKPX V A -40\n")).pairs).toEqual([["A", "V", -80], ["V", "A", -40]]);
  });

  it("opens as a font that has a Weight slider, alone or with its pairs", async () => {
    const alone = opened(await readFontFile(type1(), noWoff));
    expect([alone.family, alone.license, alone.picked]).toEqual(["Old Face", "unknown", { name: "Bold Italic", of: 1, features: false, unpaired: true }]);
    const zip = await makeZip([{ name: "OLDF.AFM", bytes: bytes(AFM) }, { name: "oldf.pfb", bytes: type1() }], new Date(2000, 0, 1)), both = opened(await readFontFile(zip, noWoff));
    expect(both.picked).toEqual({ name: "oldf.pfb", of: 1, features: false, unpaired: false });
    expect(readTables(both.bytes).has("GPOS")).toBe(true);
    expect(readTables(alone.bytes).has("GPOS")).toBe(false);
  });

  it("refuses what it can't read, and says why", async () => {
    expect(() => readType1(type1().subarray(0, 900))).toThrow("cut short");
    expect(() => readType1(type1({ extra: "/WeightVector [0.5 0.5] def\n" }))).toThrow("multiple master");
    expect(isType1(bytes("%!PS-Adobe-3.0 EPSF-3.0\n and so on"))).toBe(false);
    expect((await readFontFile(type1().subarray(0, 900), noWoff)).ok).toBe(false);
  });
});

describe("a PostScript glyph's name", () => {
  it("tells its character", () => {
    const of = (names: string) => names.split(" ").map((n) => String.fromCodePoint(...charsOfName(n))).join("");
    expect(of("A quoteright quotesingle Aring ccaron Gcommaaccent scommaaccent Scedilla Idotaccent dotlessi germandbls Euro uni20BA u1F600")).toBe("A\u2019'\u00c5\u010d\u0122\u0219\u015e\u0130\u0131\u00df\u20ac\u20ba\u{1f600}");
    expect(of("afii10017 afii10023 afii10024 afii10049 afii10065 afii10071 afii10097 afii10055 alpha Omegatonos")).toBe("\u0410\u0401\u0416\u042f\u0430\u0451\u044f\u0406\u03b1\u038f");
    for (const own of ["a.sc", "a17", "f_f", "zacute.alt", "qacute", "constructor"]) expect(charsOfName(own)).toEqual([]);
  });
});
