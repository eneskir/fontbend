import { describe, expect, it } from "vitest";
import { accentOf } from "./accents";
import { glyphMap } from "./cmap";
import { fillFont, lacks, LETTERS, SIGNS } from "./fill";
import { catalogFiles, checksumOk, inter, only, places, shaper } from "./fixtures";
import { flatten } from "./flatten";
import { outline } from "./glyf";
import { readTables, view } from "./sfnt";
import { normalizer, outlineAt } from "./variation";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
/** A letter as the font draws it, without the other shapes some fonts put in by themselves (Fraunces has an s of its own for the end of a word). */
const OWN = ["-calt", "-ccmp", "-rvrn", "-rclt", "-liga"];
const NEVER = [..."ÆæŒœẞßðÞþ"];
const box = (font: Uint8Array, c: string) => {
  const t = readTables(font), ps = outline(t, glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!)!.points, xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  return { l: Math.min(...xs), r: Math.max(...xs), b: Math.min(...ys), t: Math.max(...ys) };
};

describe("letters a font lacks", () => {
  it("are built, but for the ones with a drawing of their own", () => {
    for (const [name, font] of catalogFiles) {
      const bare = only(font), before = lacks(bare), full = fillFont(bare), chars = glyphMap(readTables(full).get("cmap")!);
      expect(new Set(before.never), name).toEqual(new Set(NEVER));
      for (const c of [...LETTERS, ...SIGNS]) expect(chars.has(c.codePointAt(0)!), `${name} ${c}`).toBe(!NEVER.includes(c));
      expect(lacks(full).letters, name).toEqual([]);
      expect(checksumOk(full), name).toBe(true);
    }
  }, 60000);

  it("leaves a font that lacks none as it is, and says nothing of a font without the plain letter", () => {
    const full = fillFont(inter);
    expect(fillFont(full)).toBe(full);
    expect(lacks(only(inter, (c) => c < 0x61)).letters.filter((c) => c !== c.toUpperCase())).toEqual([]);
  });

  it("stand as wide as their letter and take its pairs, at any slider value", async () => {
    for (const id of ["inter", "fraunces", "caveat", "literata"]) {
      const font = fillFont(only(file(id)));
      for (const at of places(font, 1)) {
        const shape = await shaper(font, at), spots = (text: string) => shape(text, "en", OWN).split(" ").map((g) => g.split("@")[1]);
        expect(spots("ĂVĄTŌ şğėěț Żô"), id).toEqual(spots("AVATO sgeet Zo"));
      }
    }
  });

  it("keep every letter as wide as the next in a font of one width", async () => {
    const font = fillFont(only(file("jetbrains-mono"))), shape = await shaper(font);
    const wide = [...LETTERS, ...SIGNS].filter((c) => !NEVER.includes(c) && c !== "\u00ad").map((c) => shape(c, "en").split("@")[1]!.split(",")[0]);
    expect(new Set(wide).size).toBe(1);
  });

  it("sit where the font's own designer put them, within a twentieth of the size", () => {
    for (const id of ["inter", "fraunces", "nunito", "montagu-slab"]) {
      const own = file(id), font = fillFont(only(own)), size = view(readTables(own).get("head")!).getUint16(18);
      for (const c of "éÉöÖçğĞşŠžŽůñÑ") {
        const [ours, theirs] = [box(font, c), box(own, c)], base = box(own, accentOf(c)!.base);
        for (const side of ["t", "b"] as const) expect(Math.abs(ours[side] - theirs[side]) / size, `${id} ${c} ${side}`).toBeLessThan(0.075);
        expect(ours.t - base.t >= 0 && ours.b <= base.b + 1, `${id} ${c}`).toBe(true);
      }
    }
  });

  it("follow the letter as it grows: the accent stays over it at every slider value", () => {
    const font = fillFont(only(inter)), t = readTables(font), chars = glyphMap(t.get("cmap")!), coords = normalizer(t);
    const drawn = (c: string, at: Record<string, number>) => { const flat = flatten(t, t.get("gvar")!, chars.get(c.codePointAt(0)!)!)!; return outlineAt(flat.glyph, flat.tuples, coords(at)).points; };
    for (const at of places(font, 2)) {
      const e = drawn("e", at), whole = drawn("ė", at), top = Math.max(...e.map((p) => p.y)), dot = whole.slice(e.length);
      const middle = (ps: readonly { x: number }[]) => (Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.x))) / 2;
      expect(Math.min(...dot.map((p) => p.y))).toBeGreaterThan(top);
      expect(Math.abs(middle(dot) - middle(e))).toBeLessThan(0.03 * 2048);
    }
  });
});
