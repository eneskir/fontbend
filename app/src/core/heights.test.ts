import { describe, expect, it } from "vitest";
import { drawnTags, HEIGHT_AXES, withSynthetic } from "./axis";
import { catalogFile, crossings, inter, shaper } from "./fixtures";
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import type { Glyph } from "./glyf";
import { drawAxes } from "./previewFont";
import { heights } from "./heights";
import { readTables, view, writeFont } from "./sfnt";
import { normalizer, outlineAt } from "./variation";

const tables = readTables(drawAxes(inter, HEIGHT_AXES.map((a) => a.tag), null)), gvar = tables.get("gvar")!, map = glyphMap(tables.get("cmap")!), norm = normalizer(tables);
const at = (c: string, values: Record<string, number> = {}): Glyph => {
  const f = flatten(tables, gvar, map.get(c.codePointAt(0)!)!)!;
  return outlineAt(f.glyph, f.tuples, norm({ wght: 400, ...values }));
};
const box = (g: Glyph) => ({ foot: Math.min(...g.points.map((p) => p.y)), top: Math.max(...g.points.map((p) => p.y)) });
const top = (c: string, values?: Record<string, number>) => box(at(c, values)).top, foot = (c: string, values?: Record<string, number>) => box(at(c, values)).foot;
const near = (a: number, b: number) => expect(Math.abs(a - b), `${a} and ${b}`).toBeLessThanOrEqual(2);

describe("heights", () => {
  it("moves what each axis names, and leaves the rest and the baseline", () => {
    for (const wght of [100, 400, 900]) {
      near(top("H", { wght, YTUC: 130 }), top("H", { wght }) * 1.3);
      near(top("x", { wght, YTLC: 75 }), top("x", { wght }) * 0.75);
      near(top("d", { wght, YTAS: 130 }), top("d", { wght }) * 1.3);
      near(foot("p", { wght, YTDE: 150 }), foot("p", { wght }) * 1.5);
      for (const [axis, still] of [["YTUC", "xdp3"], ["YTLC", "H3"], ["YTAS", "Hxp3"], ["YTDE", "Hxd3"]] as const)
        for (const c of still) expect(at(c, { wght, [axis]: HEIGHT_AXES.find((a) => a.tag === axis)!.max }), `${c} on ${axis}`).toEqual(at(c, { wght }));
      near(top("d", { wght, YTLC: 120 }), top("d", { wght }));
      near(foot("p", { wght, YTLC: 120 }), foot("p", { wght }));
      expect(foot("H", { wght, YTUC: 75 })).toBe(foot("H", { wght }));
    }
  });

  it("keeps the thickness of level strokes", () => {
    /** The bars of a letter at its middle, foot to top. */
    const bars = (c: string, values?: Record<string, number>) => {
      const g = at(c, values), xs = g.points.map((p) => p.x), turned = { ...g, points: g.points.map((p) => ({ ...p, x: p.y, y: p.x })) };
      const edges = crossings(turned, (Math.min(...xs) + Math.max(...xs)) / 2 + 0.3).map(([y]) => y);
      return edges.flatMap((y, i) => (i % 2 ? [y - edges[i - 1]!] : []));
    };
    for (const wght of [100, 400]) for (const [axis, letters] of [["YTUC", "EHBO"], ["YTLC", "eoa"]] as const) for (const c of letters) for (const end of [75, 120]) {
      const was = bars(c, { wght }), now = bars(c, { wght, [axis]: end });
      expect(now.length, c).toBe(was.length);
      now.forEach((n, i) => expect(Math.abs(n - was[i]!), `${c} at ${wght}, ${axis} ${end}`).toBeLessThanOrEqual(was[i]! * 0.06 + 2));
    }
  });

  it("lets accents ride on their letters", () => {
    for (const [c, base, axis, end] of [["É", "E", "YTUC", 130], ["İ", "I", "YTUC", 75], ["Ğ", "G", "YTUC", 75], ["é", "e", "YTLC", 120], ["i", "ı", "YTLC", 75], ["ğ", "g", "YTLC", 120], ["ĺ", "l", "YTAS", 130]] as const)
      near(top(c, { [axis]: end }) - top(c), top(base, { [axis]: end }) - top(base));
    // Another axis never takes an accent off its letter.
    for (const c of "iéğ") expect(at(c, { YTUC: 130 })).toEqual(at(c));
  });

  it("lets separate accents ride too, at every weight", async () => {
    const font = writeFont(inter, tables), acute = String.fromCodePoint(0x301), dot = String.fromCodePoint(0x323);
    const y = async (text: string, at: Record<string, number>) => Number((await shaper(font, at))(text, "en").split(",").at(-1));
    for (const wght of [100, 400, 900]) for (const end of ["min", "max"] as const) {
      for (const [c, mark, axis] of [["H", acute, "YTUC"], ["x", acute, "YTLC"], ["q", acute, "YTLC"], ["p", dot, "YTDE"], ["H", dot, "YTUC"]] as const) {
        const to = { [axis]: HEIGHT_AXES.find((a) => a.tag === axis)![end] }, edge = mark === dot ? foot : top;
        near(await y(c + mark, { wght, ...to }) - await y(c + mark, { wght }), edge(c, { wght, ...to }) - edge(c, { wght }));
      }
      expect(await y("x" + acute, { wght, YTUC: 130 })).toBe(await y("x" + acute, { wght }));
    }
  });

  it("lets an accent ride on a joined letter, and counts its axes once", async () => {
    const font = heights(catalogFile("catalog/big-shoulders/big-shoulders.4b4b24aa.ttf"), ["YTUC", "YTAS", "YTLC"], []), made = readTables(font);
    const gdef = view(made.get("GDEF")!), store = gdef.getUint32(14);
    expect(gdef.getUint16(store + gdef.getUint32(store + 2))).toBe(view(made.get("fvar")!).getUint16(8));
    const y = async (YTAS: number) => Number((await shaper(font, { YTAS }))("fl" + String.fromCodePoint(0x302), "en").split(",").at(-1));
    expect(await y(130) - await y(100)).toBeGreaterThan(100);
  });

  it("is drawn apart from Serifs and Softness", () => {
    const axes = withSynthetic([{ tag: "wght", min: 100, default: 400, max: 900 }], false), heights = HEIGHT_AXES.map((a) => a.tag);
    expect(drawnTags(axes, {})).toEqual([]);
    expect(drawnTags(axes, { wght: 700, YTUC: 100 })).toEqual([]);
    expect(drawnTags(axes, { YTLC: 110 })).toEqual(heights);
    expect(drawnTags(axes, { SOFT: 10 })).toEqual(["SERF", "SOFT"]);
    expect(drawnTags(axes, { SOFT: 10, YTDE: 60 })).toEqual(["SERF", "SOFT", ...heights]);
    expect(drawnTags(axes)).toEqual(["SERF", "SOFT", ...heights]);
  });

  it("leaves the heights a font has", () => {
    expect(drawnTags(withSynthetic([{ tag: "YTUC", min: 528, default: 712, max: 760 }], false), { YTUC: 600 })).toEqual([]);
  });
});
