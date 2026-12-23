import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { drawLetters } from "./draw";
import { catalogFiles, checksumOk, fraunces, inter, outlineGap, places, shaper } from "./fixtures";
import { outline } from "./glyf";
import { livingFont, livingText, readLiving, withLiving, type Living } from "./living";
import { mixLetters } from "./mix";
import { advanceOffset } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { variantKey } from "./variants";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const count = (font: Uint8Array) => view(readTables(font).get("maxp")!).getUint16(4);
const made = (font: Uint8Array, living: Living, donor: Uint8Array | null = null) => livingFont(font, living, count(font), donor);
const hand = (amount: number): Living => ({ kind: "hand", amount });

describe("letters that change as they repeat, in a link", () => {
  it("writes both kinds and reads them back", () => {
    for (const l of [hand(50), { kind: "font", from: "source-serif", every: 4 }] as const) expect(readLiving(livingText(l))).toEqual(l);
    expect(livingText({ kind: "font", from: "fraunces", every: 10 })).toBe("font.fraunces.10");
  });
  it("refuses what it does not write", () => {
    for (const bad of ["", "hand", "hand.5", "hand.101", "hand.5e1", "hand.50.1", "font.fraunces", "font.fraunces.1", "font.fraunces.11", "font.Fraunces.4", "font..4", "foot.50"]) expect(readLiving(bad)).toBeNull();
  });
});

describe("letters that change as they repeat", () => {
  const glyphs = (text: string) => text.split(" ").map((g) => Number(g.split("@")[0]));

  it("gives a letter another shape each time, through words and marks, and starts again after a gap", async () => {
    const font = made(inter, hand(50)), shape = await shaper(font), l = glyphMap(readTables(font).get("cmap")!).get(0x6c)!;
    const run = glyphs(shape("lllllll", "en"));
    expect(new Set(run.slice(0, 5)).size).toBe(5);
    expect(run[0]).toBe(l);
    expect(run.slice(5)).toEqual(run.slice(0, 2));
    expect(glyphs(shape("ll l", "en"))[3]).toBe(run[2]);
    expect(glyphs(shape("x\u0323l", "en")).at(-1)).toBe(run[1]);
    expect(glyphs(shape("ll   l", "en"))[5]).toBe(l);
    expect(new Set(glyphs(shape("lllll", "en", ["-calt"]))).size).toBe(1);
  });

  it("puts a shape where its letter would stand: pairs, marks and widths at any slider value", async () => {
    // Shantell Sans has more places for marks than one table can name.
    for (const font of [inter, fraunces, file("caveat"), file("literata"), file("shantell-sans")]) {
      // The made font has its widths in gvar alone, which some fonts write unlike their HVAR.
      const still = withLiving(font, hand(0), count(font)), tables = readTables(font);
      tables.delete("HVAR");
      const plain = writeFont(font, tables);
      expect(checksumOk(still)).toBe(true);
      for (const at of places(font, 1)) {
        const spots = async (f: Uint8Array) => (await shaper(f, at))("AVATAR To. Yo, x\u0301e\u0302 LTý 1741 Đà ạl", "en").split(" ").flatMap((g) => g.split("@")[1]!.split(",").map(Number));
        expect(await spots(still)).toEqual(await spots(plain));
      }
    }
  });

  it("draws every shape as its letter is, turned and sized by hand no further than asked", () => {
    const still = readTables(withLiving(inter, hand(0), count(inter))), moved = readTables(withLiving(inter, hand(100), count(inter))), first = count(inter);
    let seen = 0;
    for (let g = first; g < first + 400; g++) {
      const s = outline(still, g), m = outline(moved, g);
      if (!s?.points.length || !m) continue;
      const wide = (o: typeof s) => { const xs = o.points.map((p) => p.x), ys = o.points.map((p) => p.y); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] as const; };
      const [w, h] = wide(s), [w2, h2] = wide(m);
      expect(Math.abs(w2 - w)).toBeLessThan(0.1 * w + 0.2 * h);
      expect(Math.abs(h2 - h)).toBeLessThan(0.1 * h + 0.1 * w + 1);
      expect(outlineGap(s, m)).toBeGreaterThan(1);
      seen++;
    }
    expect(seen).toBeGreaterThan(300);
  });

  it("goes through the shapes the user drew for a letter, too", async () => {
    const bar = { d: "M0 0L0 700L600 700L600 0L0 0Z", advance: 640 }, font = livingFont(drawLetters(inter, { [variantKey("a", 1)]: bar }), hand(50), count(inter), null), shape = await shaper(font), t = readTables(font);
    const flat = (g: number) => outline(t, g)!.points.length === 4;
    expect(glyphs(shape("aaaaa", "en")).map(flat)).toEqual([false, true, false, true, false]);
    expect(glyphs(shape("bbbbb", "en")).some(flat)).toBe(false);
  });

  it("leaves marks alone, which have no width to change", async () => {
    const font = made(inter, hand(100)), before = await shaper(inter), after = await shaper(font);
    for (const mark of ["\u0301", "\u0483", "\u0487"]) expect(glyphs(after(`${mark}${mark}`, "ru"))).toEqual(glyphs(before(`${mark}${mark}`, "ru")));
  });

  it("keeps every advance in a font of one width", () => {
    const mono = file("jetbrains-mono"), font = made(mono, hand(100)), t = readTables(font), a = glyphMap(t.get("cmap")!).get(0x61)!;
    const widths = Array.from({ length: count(font) - count(mono) }, (_, i) => view(t.get("hmtx")!).getUint16(advanceOffset(t.get("hhea")!, count(mono) + i)));
    expect(new Set(widths)).toEqual(new Set([view(t.get("hmtx")!).getUint16(advanceOffset(t.get("hhea")!, a))]));
  });

  it("takes one letter in every few from the other font", async () => {
    const font = made(inter, { kind: "font", from: "fraunces", every: 3 }, fraunces), shape = await shaper(font), t = readTables(font);
    const run = glyphs(shape("aaaaaa", "en")), taken = readTables(mixLetters(inter, [{ bytes: fraunces, chars: "a" }])), a = glyphMap(t.get("cmap")!).get(0x61)!;
    const like = (g: number, tables: Map<string, Uint8Array>) => outlineGap(outline(t, g)!, outline(tables, a)!);
    expect(run.map((g) => (like(g, taken) < 1 ? "other" : like(g, readTables(inter)) < 1 ? "own" : "?")).join(" ")).toBe("own own other own own other");
  });
});
