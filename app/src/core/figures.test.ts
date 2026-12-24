import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { evenFigures, figureOffer } from "./figures";
import { catalogFiles, checksumOk, places, shaper } from "./fixtures";
import { outline } from "./glyf";
import { addLookup, readGsub, writeGsub, writeSingles } from "./gsub";
import { readTables, writeFont } from "./sfnt";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const offers = catalogFiles.map(([name, bytes]) => ({ name, bytes, offer: figureOffer(bytes) })), made = offers.filter((o) => o.offer === "made");
/** Each glyph's id and room in a shaped line. */
const line = (run: string) => run.split(" ").map((g) => { const m = /^(\d+)@(-?[\d.]+)/.exec(g)!; return { gid: Number(m[1]), wide: Number(m[2]) }; });
const total = (run: string) => line(run).reduce((n, g) => n + g.wide, 0);

describe("figures of one width", () => {
  it("offers them where a font has none", () => {
    expect(made.length).toBeGreaterThan(0);
    expect(figureOffer(file("jetbrains-mono"))).toBeNull();
    expect(figureOffer(file("inter"))).toBe("tnum");
  });
  it.each(made.map((o) => [o.name, o.bytes] as const))("%s: prices line up at every place, pair spacing and all", async (_, bytes) => {
    const even = evenFigures(bytes);
    expect(checksumOk(even)).toBe(true);
    expect(figureOffer(even)).toBeNull();
    for (const at of places(bytes, 1)) {
      const shape = await shaper(even, at), before = await shaper(bytes, at);
      const wides = [..."0123456789"].map((d) => total(shape(d, "en")));
      expect(new Set(wides).size, JSON.stringify(at)).toBe(1);
      const prices = ["1.171,17 €", "4.074,70 €", "7.777,77 €", "1.111,11 €"].map((p) => total(shape(p, "tr")));
      expect(new Set(prices).size, `${JSON.stringify(at)} ${prices}`).toBe(1);
      // Letters stay as they were, their pairs too.
      for (const word of ["AVATAR To.", "½ ① x²"]) expect(shape(word, "en")).toBe(before(word, "en"));
    }
  }, 60_000);
  it("evens another drawing of a figure too, where the font puts it in by itself", async () => {
    const { bytes } = made[0]!, tables = readTables(bytes), map = glyphMap(tables.get("cmap")!), gid = (c: string) => map.get(c.codePointAt(0)!)!;
    const swapped = writeFont(bytes, new Map(tables).set("GSUB", writeGsub(addLookup(readGsub(tables.get("GSUB")!), "calt", { type: 1, flag: 0, markSet: null, data: [writeSingles([[gid("1"), gid("l")]])] }))));
    const before = await shaper(swapped), after = await shaper(evenFigures(swapped));
    expect(line(before("1", "en"))[0]!.gid).toBe(gid("l"));
    expect(new Set([..."0123456789"].map((d) => total(before(d, "en")))).size).toBeGreaterThan(1);
    expect(new Set([..."0123456789"].map((d) => total(after(d, "en")))).size).toBe(1);
  });
  it("only moves the drawings, and leaves what is made of figures alone", () => {
    for (const { name, bytes } of made) {
      const old = readTables(bytes), now = readTables(evenFigures(bytes)), map = glyphMap(old.get("cmap")!), figures = new Set([..."0123456789"].map((c) => map.get(c.codePointAt(0)!)!));
      for (const [c, g] of map) {
        const a = outline(old, g)?.points ?? [], b = outline(now, g)?.points ?? [], by = figures.has(g) && a.length ? b[0]!.x - a[0]!.x : 0;
        expect(b.length, `${name} ${c}`).toBe(a.length);
        b.forEach((p, i) => { if (Math.abs(p.x - a[i]!.x - by) > 1 || p.y !== a[i]!.y) throw new Error(`${name} U+${c.toString(16)} point ${i}: ${p.x},${p.y} from ${a[i]!.x},${a[i]!.y}`); });
      }
    }
  });
});
