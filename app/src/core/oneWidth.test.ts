import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { codingOffers } from "./coding";
import { catalogFiles, checksumOk, places, shaper } from "./fixtures";
import { outline } from "./glyf";
import { oneWidth } from "./oneWidth";
import { readTables, view } from "./sfnt";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
/** The room of each glyph in a shaped line. */
const rooms = (run: string) => run.split(" ").map((g) => Number(/@(-?[\d.]+)/.exec(g)![1]));
const TEXT = "if (value !== null) return Ma\u{11F}aza[i]; // \u{130}\u{131}\u{E9} \u{2026} \u{2014} \u{BD}% fi ffl";

describe("letters of one width", () => {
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

  it("gives feet to a sans i, l, I and 1, and none to letters that have them", () => {
    const more = (id: string, c: string) => { const font = file(id), g = glyphMap(readTables(font).get("cmap")!).get(c.codePointAt(0)!)!; return outline(readTables(made(id)), g)!.ends.length - outline(readTables(font), g)!.ends.length; };
    const kept = new Map<string, Uint8Array>(), made = (id: string) => { if (!kept.has(id)) kept.set(id, oneWidth(file(id))); return kept.get(id)!; };
    expect([..."iI"].map((c) => more("nunito", c))).toEqual([2, 2]);
    expect([..."lI1n"].map((c) => more("montagu-slab", c))).toEqual([0, 0, 0, 0]);
  });

  it("says so to apps", () => {
    const now = readTables(oneWidth(file("nunito")));
    expect(view(now.get("post")!).getUint32(12)).toBe(1);
    expect(now.get("OS/2")![35]).toBe(9);
    expect(now.has("GPOS")).toBe(false);
  });
});
