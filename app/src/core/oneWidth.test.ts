import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { codingOffers } from "./coding";
import { catalogFiles, checksumOk, places, shaper } from "./fixtures";
import { outline } from "./glyf";
import { addLookup, readGsub, writeGsub } from "./gsub";
import { writeGlyphs } from "./newaxes";
import { oneWidth, oneWidthOffer } from "./oneWidth";
import { readTables, view, writeFont } from "./sfnt";
import { inkAt } from "./stem";
import { encodeSimple } from "./transform";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
/** The room of each glyph in a shaped line. */
const rooms = (run: string) => run.split(" ").map((g) => Number(/@(-?[\d.]+)/.exec(g)![1]));
const TEXT = "if (value !== null) return Ma\u{11F}aza[i]; // \u{130}\u{131}\u{E9} \u{2026} \u{2014} \u{BD}% fi ffl";

describe("letters of one width", () => {
  it("is offered where letters differ in width and have a stem to measure", () => {
    expect(["nunito", "caveat", "jetbrains-mono"].map((id) => oneWidthOffer(file(id)))).toEqual([true, true, false]);
    // An l put together from dots: none of them stands where a stem is looked for.
    const font = file("nunito"), tables = new Map(readTables(font)), l = glyphMap(tables.get("cmap")!).get(0x6c)!;
    const dot = (x: number, y: number) => [[x, y], [x + 40, y], [x + 40, y + 40], [x, y + 40]].map(([px, py]) => ({ x: px!, y: py!, on: true }));
    const dots = [...dot(60, 0), ...dot(60, 80)];
    writeGlyphs(new Map(tables), tables, new Map([[l, { data: encodeSimple({ points: dots, ends: [3, 7] }, false), lsb: 60 }]]));
    const made = writeFont(font, tables);
    expect(oneWidthOffer(made)).toBe(false);
    expect(oneWidth(made)).toBe(made);
  });

  // A sans, a serif with four axes, a hand, and one with a Width axis of its own.
  it.each(["nunito", "caveat", "montagu-slab", "big-shoulders", "instrument-sans"])("%s: every letter takes the same room at every place", async (id) => {
    const font = file(id), made = oneWidth(font), wide = new Map<string, number>();
    expect(checksumOk(made)).toBe(true);
    expect(codingOffers(made)).not.toBeNull();
    for (const at of places(font, 1)) {
      const got = rooms((await shaper(made, at))(TEXT, "tr"));
      expect(got.length, "no letters joined").toBe([...TEXT].length);
      expect(Math.max(...got) - Math.min(...got), JSON.stringify(at)).toBe(0);
      wide.set(String(at.wdth ?? ""), got[0]!);
    }
    // A Bold stands in a Regular's columns.
    if (!wide.has("") || wide.size > 1) return;
    const [first, ...rest] = await Promise.all(places(font, 1).map(async (at) => rooms((await shaper(made, at))("n", "en"))[0]!));
    for (const w of rest) expect(w).toBe(first);
  }, 60_000);

  it("keeps letters inside their cell, as tall as they were", () => {
    const font = file("nunito"), old = readTables(font), now = readTables(oneWidth(font)), map = glyphMap(old.get("cmap")!), cell = view(now.get("OS/2")!).getInt16(2);
    for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@%&") {
      const g = map.get(c.codePointAt(0)!)!, a = outline(old, g)!.points, b = outline(now, g)!.points, ys = (of: typeof a) => [Math.min(...of.map((p) => p.y)), Math.max(...of.map((p) => p.y))];
      expect(Math.min(...b.map((p) => p.x)), c).toBeGreaterThanOrEqual(0);
      expect(Math.max(...b.map((p) => p.x)), c).toBeLessThanOrEqual(cell);
      expect(ys(b).map((y, i) => Math.abs(y - ys(a)[i]!) <= 1), c).toEqual([true, true]);
    }
  });

  it("keeps stems as thick as they were, those that get feet too", () => {
    for (const id of ["nunito", "fraunces"]) {
      const font = file(id), old = readTables(font), now = readTables(oneWidth(font)), map = glyphMap(old.get("cmap")!), at = view(old.get("OS/2")!).getInt16(86) / 2;
      const stem = (tables: typeof old, c: string) => { const [a, b] = inkAt(outline(tables, map.get(c.codePointAt(0)!)!)!, at).at(-1)!; return b - a; };
      for (const c of "ilI1nhu") expect(Math.abs(stem(now, c) / stem(old, c) - 1), `${id} ${c}`).toBeLessThan(0.08);
    }
  });

  it("gives feet to a sans i, l, I and 1, and none to letters that have them", () => {
    const more = (id: string, c: string) => { const font = file(id), g = glyphMap(readTables(font).get("cmap")!).get(c.codePointAt(0)!)!; return outline(readTables(made(id)), g)!.ends.length - outline(readTables(font), g)!.ends.length; };
    const kept = new Map<string, Uint8Array>(), made = (id: string) => { if (!kept.has(id)) kept.set(id, oneWidth(file(id))); return kept.get(id)!; };
    expect([..."iI"].map((c) => more("nunito", c))).toEqual([2, 2]);
    expect([..."lI1n"].map((c) => more("montagu-slab", c))).toEqual([0, 0, 0, 0]);
  });

  it("keeps an accented letter whole where the font splits it into its letter and its accent", async () => {
    const font = file("nunito"), tables = readTables(font), map = glyphMap(tables.get("cmap")!), gid = (c: string) => map.get(c.codePointAt(0)!)!;
    // A multiple substitution of one glyph: its coverage, then the letter and the accent.
    const words = [1, 14, 1, 8, 2, gid("c"), gid("\u{327}"), 1, 1, gid("\u{E7}")], split = new Uint8Array(words.length * 2);
    words.forEach((w, i) => view(split).setUint16(i * 2, w));
    const splits = writeFont(font, new Map(tables).set("GSUB", writeGsub(addLookup(readGsub(tables.get("GSUB")!), "ccmp", { type: 2, flag: 0, markSet: null, data: [split] }))));
    expect(rooms((await shaper(splits))("\u{E7}", "en"))).toHaveLength(2);
    const got = rooms((await shaper(oneWidth(splits)))("\u{E7}n", "en"));
    expect(got).toHaveLength(2);
    expect(got[0]).toBe(got[1]);
  });

  it("says so to apps", () => {
    const now = readTables(oneWidth(file("nunito")));
    expect(view(now.get("post")!).getUint32(12)).toBe(1);
    expect(now.get("OS/2")![35]).toBe(9);
    expect(now.has("GPOS")).toBe(false);
  });
});
