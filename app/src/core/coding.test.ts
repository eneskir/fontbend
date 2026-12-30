import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { codingChars, codingFont, codingOffers, codingText, readCoding, type Coding } from "./coding";
import { drawLetters } from "./draw";
import { catalogFiles, checksumOk, inter, only, places, recursive, shaper } from "./fixtures";
import { outline } from "./glyf";
import { advanceOffset } from "./newaxes";
import { readTables, view } from "./sfnt";
import { SIGNS } from "./signs";
import { TERMINAL_CODES } from "./terminal";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const jetbrains = file("jetbrains-mono"), ALL = SIGNS.map((s) => s.text);
const joins = (...signs: string[]): Coding => ({ signs, zero: null, terminal: false });
const mapOf = (font: Uint8Array) => glyphMap(readTables(font).get("cmap")!);
/** The box around a glyph's ink. */
const box = (font: Uint8Array, gid: number) => {
  const { points } = outline(readTables(font), gid)!, xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { l: Math.min(...xs), r: Math.max(...xs), b: Math.min(...ys), t: Math.max(...ys) };
};
const spots = (run: string) => run.split(" ").map((g) => { const [gid, at] = g.split("@"); return { gid: Number(gid), at: at!.split(",").map(Number) }; });

describe("the signs of code in a link", () => {
  it("writes them and reads them back", () => {
    for (const c of [joins(...ALL), joins("->", "!="), joins(), { signs: null, zero: "dot", terminal: true }, { signs: ["=>"], zero: "slash", terminal: false }] as const) expect(readCoding(codingText(c))).toEqual(c);
    expect(codingText({ signs: ["->"], zero: "slash", terminal: true })).toBe("1.slash.term");
    expect(codingText({ signs: null, zero: null, terminal: true })).toBe("-.term");
  });
  it("refuses what it does not write", () => {
    for (const bad of ["", "-", "x", "01", "-.dash", "-.term.slash", "1.", "ffffffffffffffff", "1.slash.term.term"]) expect(readCoding(bad)).toBeNull();
  });
});

describe("what a font can be given for code", () => {
  it("offers it to fonts of one width, and to one an axis makes so", () => {
    for (const id of ["recursive", "martian-mono", "jetbrains-mono", "sono"]) expect(codingOffers(file(id))).not.toBeNull();
    for (const id of ["inter", "fraunces", "caveat"]) expect(codingOffers(file(id))).toBeNull();
  });
  it("counts the terminal's drawings the font lacks", () => {
    const { lacks } = codingOffers(jetbrains)!, has = mapOf(jetbrains);
    expect(lacks).toBe(TERMINAL_CODES.filter((c) => !has.has(c)).length);
    expect(codingOffers(codingFont(jetbrains, { signs: null, zero: null, terminal: true }))!.lacks).toBe(0);
  });
});

describe("signs that join", () => {
  it("joins two colons without a hyphen", async () => {
    const font = only(file("evenly-mono"), (c) => "iW:".includes(String.fromCodePoint(c)));
    const shape = await shaper(codingFont(font, joins("::")));
    expect(spots(shape("::", "en")).map((g) => g.gid)).not.toContain(mapOf(font).get(58));
  });

  it("keeps my ab when I replace !! with an arrow", async () => {
    const bar = { d: "M0 0L0 700L100 700L100 0Z", advance: 600 };
    const font = drawLetters(file("evenly-mono"), { ab: bar, "!!": bar });
    const shape = await shaper(codingFont(font, joins("->")));
    expect(spots(shape("ab", "en"))).toHaveLength(1);
    expect(spots(shape("!!", "en"))).toHaveLength(2);
  });

  it("joins each into one drawing over blanks, at any slider value, every character as wide as it was", async () => {
    for (const font of [recursive, jetbrains]) {
      const made = codingFont(font, joins(...ALL)), count = view(readTables(font).get("maxp")!).getUint16(4);
      expect(checksumOk(made)).toBe(true);
      for (const at of places(font, 1)) {
        const before = await shaper(font, at), after = await shaper(made, at);
        for (const text of ALL) {
          const run = spots(after(`a${text} b`, "en", ["-kern"])), was = spots(before(`a${text} b`, "en", ["-kern", "-calt", "-liga", "-clig"]));
          expect(run.slice(1, 1 + text.length).every((g) => g.gid >= count), text).toBe(true);
          expect(run.map((g) => g.at), text).toEqual(was.map((g) => g.at));
        }
      }
    }
  });

  it("joins only the picked ones, in place of those the font joins by itself", async () => {
    const own = await shaper(jetbrains), made = await shaper(codingFont(jetbrains, joins("->"))), plain = (t: string) => own(t, "en", ["-calt"]);
    expect(own("a != b", "en")).not.toBe(plain("a != b"));
    expect(made("a != b", "en")).toBe(plain("a != b"));
    expect(made("a -> b", "en")).not.toBe(plain("a -> b"));
    expect((await shaper(codingFont(jetbrains, joins())))("a -> b != c", "en")).toBe(plain("a -> b != c"));
  });

  it("leaves a sign that is not picked as typed, also where a picked one is part of it", async () => {
    const made = await shaper(codingFont(jetbrains, joins("<=", "->", "!="))), plain = await shaper(jetbrains), typed = (t: string) => plain(t, "en", ["-calt"]);
    for (const text of ["a <=> b", "a --> b", "a !== b", "a <-> b"]) expect(made(text, "en"), text).toBe(typed(text));
    expect(made("a <= b", "en")).not.toBe(typed("a <= b"));
  });

  it("leaves a longer row of one character as typed, and takes the longest sign that fits", async () => {
    const made = await shaper(codingFont(jetbrains, joins(...ALL))), plain = await shaper(jetbrains), typed = (t: string) => plain(t, "en", ["-calt"]);
    for (const row of ["-----", "=====", "/////", "....."]) expect(made(row, "en"), row).toBe(typed(row));
    const last = (t: string) => spots(made(t, "en")).at(-1)!.gid;
    expect(last("===")).not.toBe(last("=="));
    expect(last("-->")).not.toBe(last("->"));
  });

  it("draws an arrow in one piece, its ends where the hyphen starts and the sign ends", () => {
    const font = codingFont(recursive, joins("->")), wide = view(readTables(font).get("hmtx")!).getUint16(advanceOffset(readTables(font).get("hhea")!, mapOf(font).get(0x2d)!));
    const arrow = box(font, view(readTables(font).get("maxp")!).getUint16(4) - 1), hyphen = box(recursive, mapOf(recursive).get(0x2d)!), more = box(recursive, mapOf(recursive).get(0x3e)!);
    expect(arrow.l).toBeCloseTo(hyphen.l - wide, -2);
    expect(arrow.r).toBeCloseTo(more.r, -2);
  });
});

describe("a zero told from an O", () => {
  // The one-drawing zero a font without the mark has: its two outer outlines alone.
  it("puts a slash or a dot inside, and leaves a zero that has one", () => {
    const zero = (font: Uint8Array) => outline(readTables(font), mapOf(font).get(0x30)!)!;
    for (const mark of ["slash", "dot"] as const) {
      const made = codingFont(inter, { signs: null, zero: mark, terminal: false }), was = box(inter, mapOf(inter).get(0x30)!);
      expect(zero(made).ends).toHaveLength(zero(inter).ends.length + 1);
      expect(box(made, mapOf(made).get(0x30)!)).toEqual(was);
      expect(codingFont(made, { signs: null, zero: mark, terminal: false })).toBe(made);
    }
  });
});

describe("the lines and marks of a terminal", () => {
  const lone = only(jetbrains, (c) => c < 0x7f), made = codingFont(lone, { signs: null, zero: null, terminal: true });

  it("fills the terminal cell with only i, W and a colon left", () => {
    const font = only(file("evenly-mono"), (c) => "iW:".includes(String.fromCodePoint(c)));
    const filled = codingFont(font, { signs: null, zero: null, terminal: true });
    expect(codingOffers(filled)?.lacks).toBe(0);
    expect(box(filled, mapOf(filled).get(0x2588)!)).toMatchObject({ l: 0, r: 600 });
  });

  it("gives every one as wide as the letters", () => {
    const map = mapOf(made), tables = readTables(made), wide = (g: number) => view(tables.get("hmtx")!).getUint16(advanceOffset(tables.get("hhea")!, g));
    expect(codingChars({ signs: null, zero: null, terminal: true })).toHaveLength(TERMINAL_CODES.length);
    expect(TERMINAL_CODES.filter((c) => !map.has(c))).toEqual([]);
    expect(new Set(TERMINAL_CODES.map((c) => wide(map.get(c)!)))).toEqual(new Set([wide(map.get(0x61)!)]));
    expect(codingChars(joins("->"))).toBe("");
  });

  it("joins lines from cell to cell and row to row, and fills the cell with a full block", () => {
    const map = mapOf(made), tables = readTables(made), hhea = view(tables.get("hhea")!), wide = view(tables.get("hmtx")!).getUint16(advanceOffset(tables.get("hhea")!, map.get(0x61)!)), at = (c: string) => box(made, map.get(c.codePointAt(0)!)!);
    const top = hhea.getInt16(4) + hhea.getInt16(8) / 2, foot = hhea.getInt16(6) - hhea.getInt16(8) / 2;
    expect(at("─").l).toBeLessThanOrEqual(0); expect(at("─").r).toBeGreaterThanOrEqual(wide);
    expect(at("│").b).toBeLessThanOrEqual(foot); expect(at("│").t).toBeGreaterThanOrEqual(top);
    for (const [c, sides] of [["┌", "rb"], ["┘", "lt"], ["├", "rbt"], ["┼", "lrbt"], ["╭", "rb"], ["╬", "lrbt"]] as const) {
      const b = at(c);
      expect([b.l <= 0, b.r >= wide, b.b <= foot, b.t >= top], c).toEqual(["l", "r", "b", "t"].map((s) => sides.includes(s)));
    }
    expect(at("█")).toEqual({ l: Math.min(0, at("█").l), r: Math.max(wide, at("█").r), b: Math.min(foot, at("█").b), t: Math.max(top, at("█").t) });
    // The half block and the light line across meet the middle that the corners bend at.
    expect(at("┌").t).toBeCloseTo(at("─").t, 0);
  });

  it("keeps the drawings a font has, and says which blocks it covers", () => {
    const whole = codingFont(jetbrains, { signs: null, zero: null, terminal: true }), had = mapOf(jetbrains);
    for (const c of TERMINAL_CODES) if (had.has(c)) expect(mapOf(whole).get(c)).toBe(had.get(c));
    const os2 = view(readTables(made).get("OS/2")!);
    expect(os2.getUint32(46) & (1 << 11)).not.toBe(0);
    expect(os2.getUint32(50) & (1 << 18)).not.toBe(0);
  });
});
