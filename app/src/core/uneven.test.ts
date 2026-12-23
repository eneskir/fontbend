import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { evenPairs } from "./evenPairs";
import { catalogFiles, inter, shaper } from "./fixtures";
import { kernLetters, type Kerns } from "./kern";
import { lettersOf } from "./letters";
import { readTables, view } from "./sfnt";
import { outlineOf } from "./shapes";
import type { Outline } from "./svg";
import { ownWay, unevenPairs } from "./uneven";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const CHARS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,'-"], OFF = ["-liga", "-clig", "-calt"];

function lettersIn(font: Uint8Array): Record<string, Outline> {
  const look = lettersOf(font, false), map = glyphMap(readTables(font).get("cmap")!);
  return Object.fromEntries(CHARS.filter((c) => map.has(c.codePointAt(0)!)).map((c) => { const l = look(c, {})!; return [c, { d: outlineOf(l.ink), advance: Math.round(l.advance) }]; }));
}
/** The room a font gives a pair, as HarfBuzz lays it out. */
async function roomIn(font: Uint8Array) {
  const shape = await shaper(font), size = view(readTables(font).get("head")!).getUint16(18);
  const wide = (text: string, off: string[]) => shape(text, "en", off).split(" ").reduce((n, g) => n + Number(g.split("@")[1]!.split(",")[0]), 0);
  return (a: string, b: string) => Math.round(((wide(a + b, OFF) - wide(a + b, [...OFF, "-kern"])) * 1000) / size);
}
const find = async (font: Uint8Array) => { const own = ownWay(font); return unevenPairs(lettersIn(font), await roomIn(font), (a, b) => !own(a, b)); };

describe("pairs that stand out", () => {
  it("are the ones a font's maker left open, and are gone once they are put right", async () => {
    const seen = await find(inter), pairs = seen.map((f) => f.pair);
    expect(pairs).toEqual(expect.arrayContaining(["LW", "Lw", "LY"]));
    expect(seen.every((f) => f.why === "far" && f.move < 0)).toBe(true);
    const kerns: Kerns = Object.fromEntries(seen.map((f) => [f.pair, f.move])), after = await find(kernLetters(inter, kerns));
    expect(after.filter((f) => pairs.includes(f.pair))).toEqual([]);
    expect(after.length).toBeLessThan(4);
  });

  it("are found again when their room is taken away", async () => {
    const font = file("instrument-sans"), room = await roomIn(font), before = (await find(font)).map((f) => f.pair);
    expect(before).not.toContain("AV");
    const open = kernLetters(font, { AV: -room("A", "V"), To: -room("T", "o") }), found = await find(open);
    for (const pair of ["AV", "To"]) expect(Math.abs(found.find((f) => f.pair === pair)!.move - room(pair[0]!, pair[1]!))).toBeLessThan(45);
  });

  it("are none in a font that is even, however tight it was made", async () => {
    expect(await find(file("bricolage-grotesque"))).toEqual([]);
    const letters = lettersIn(inter), pairs = evenPairs(letters);
    expect(unevenPairs(letters, (a, b) => (pairs[a + b] ?? 0) - 40, () => false)).toEqual([]);
  });

  it("run into each other only where the font does not join them itself", async () => {
    const found = await find(file("literata")), hit = found.filter((f) => f.why === "touching").map((f) => f.pair);
    expect(hit).toContain("Qy");
    expect(hit).not.toContain("fb");
    expect(ownWay(file("literata"))("f", "b")).toBe(true);
    expect(found.filter((f) => f.why === "touching").every((f) => f.move > 0)).toBe(true);
  });

  it("are never a pair that is not written, such as a small letter before a capital", async () => {
    for (const id of ["inter", "nunito", "playfair"]) for (const { pair } of await find(file(id))) expect(pair).not.toMatch(/^\p{Ll}\p{Lu}$|^[.,]/u);
  });
});
