import { beforeAll, describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { parseCatalog, type CatalogFont } from "./catalog";
import { glyphMap } from "./cmap";
import { catalogFiles, crossings, drawn, places, shaper } from "./fixtures";
import { outline, type Glyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { KIT } from "./kit";
import { mixedFont } from "./mixing";
import { openedFont, readFontFile } from "./open";
import { seedVariable } from "./seed";
import { readTables, view } from "./sfnt";
import { thicken, weightAxis } from "./thicken";
import { variableGlyph } from "./variation";
import data from "../catalog.json";

const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
const IDS = ["inter", "literata", "jetbrains-mono"];
/** The catalog's fonts as fonts of one drawing, Regular, the same with a Weight axis, and that at four weights. */
const one = new Map<string, Uint8Array>(), made = new Map<string, Uint8Array>(), at = new Map<string, Map<string, Uint8Array>>();
beforeAll(async () => {
  const hb = await loadInstancer(await initWasm({}));
  for (const id of [...IDS, "science-gothic"]) {
    const axes = parseCatalog(data).fonts.find((f) => f.id === id)!.axes.filter((a) => !a.synthetic);
    one.set(id, seedVariable(hb.instance(file(id), Object.fromEntries(axes.map((a) => [a.tag, a.tag === "wght" ? 400 : a.default])), {}, null)));
    made.set(id, thicken(one.get(id)!));
    for (const w of [100, 400, 700, 900]) at.set(`${id} ${w}`, readTables(hb.instance(made.get(id)!, { wght: w }, {}, null)));
  }
}, 120000);

const letter = (id: string, c: string, wght: number) => { const t = at.get(`${id} ${wght}`)!; return outline(t, glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!)!; };
/** The ink on a level line, from one edge of the letter to the other, and the white between. */
function strokes(glyph: Glyph, y: number): { ink: number[]; white: number[] } {
  const ink: number[] = [], white: number[] = [];
  let winding = 0, from = 0;
  for (const [x, dir] of crossings(glyph, y)) {
    if (winding === 0 && ink.length) white.push(x - from);
    if (winding === 0) from = x;
    winding += dir;
    if (winding === 0) { ink.push(x - from); from = x; }
  }
  return { ink, white };
}
const reach = (g: Glyph) => [Math.min(...g.points.map((p) => p.y)), Math.max(...g.points.map((p) => p.y))] as const;
const heights = (id: string) => { const v = view(readTables(one.get(id)!).get("OS/2")!); return { x: v.getInt16(86), capital: v.getInt16(88), em: view(readTables(one.get(id)!).get("head")!).getUint16(18) }; };

describe("a Weight for a font drawn at one weight", () => {
  it("starts at the font's own weight, and a font with a Weight of its own gets none", () => {
    expect(weightAxis(one.get("inter")!)).toEqual({ tag: "wght", min: 100, default: 400, max: 900, synthetic: "drawn" });
    expect(weightAxis(file("inter"))).toBeNull();
  });

  it("draws the font as it was at its own weight", () => {
    for (const id of IDS) for (const { c, g } of drawn(one.get(id)!).filter(({ c }) => "HamburgefontivsÇğé&8".includes(c))) {
      // Compared by its ink, as a letter of overlapping strokes is joined into one shape.
      const { em } = heights(id), now = letter(id, c, 400), [low, high] = reach(g);
      for (let y = low + em / 97; y < high - em / 97; y += em / 31) {
        const [a, b] = [strokes(now, y).ink, strokes(g, y).ink];
        expect(a.length, `${id} ${c} at ${y}`).toBe(b.length);
        a.forEach((t, i) => expect(Math.abs(t - b[i]!), `${id} ${c} at ${y}`).toBeLessThan(em / 250));
      }
    }
  });

  it("thickens and thins the stems, evenly, and keeps the white between them", () => {
    for (const id of IDS) for (const c of "HnmuNIl") {
      const { x, capital } = heights(id), y = c === "N" ? capital / 2 : c === c.toUpperCase() ? capital * 0.3 : x * 0.35;
      const [thin, own, bold, black] = [100, 400, 700, 900].map((w) => strokes(letter(id, c, w), y)) as [ReturnType<typeof strokes>, ReturnType<typeof strokes>, ReturnType<typeof strokes>, ReturnType<typeof strokes>];
      for (const s of [thin, bold, black]) expect(s.ink.length, `${id} ${c}`).toBe(own.ink.length);
      own.ink.forEach((t, i) => {
        expect(thin.ink[i]!, `${id} ${c} thin`).toBeLessThan(t * 0.75);
        expect(bold.ink[i]!, `${id} ${c} bold`).toBeGreaterThan(t * 1.15);
        expect(black.ink[i]!, `${id} ${c} black`).toBeGreaterThan(bold.ink[i]!);
        expect(thin.ink[i]!, `${id} ${c} is not gone`).toBeGreaterThan(t * 0.2);
      });
      // Designers let the white beside N's slanted stroke close further: Inter's own Black keeps 0.29 of it, Literata's 0.09.
      own.white.forEach((g, i) => expect(black.white[i]!, `${id} ${c} white`).toBeGreaterThan(g * (c === "N" ? 0.2 : 0.4)));
    }
  });

  it("comes close to the Black its designers drew, upright and level", () => {
    for (const id of IDS) for (const c of "Hn") {
      const { x, capital } = heights(id), y = c === "H" ? capital * 0.3 : x * 0.35, own = variableGlyph(file(id), c.codePointAt(0)!)!({ ...places(file(id), 0)[0]!, wght: id === "jetbrains-mono" ? 800 : 900 });
      const [ours, theirs] = [strokes(letter(id, c, 900), y).ink[0]!, strokes(own, y).ink[0]!];
      expect(ours / theirs, `${id} ${c}: ${ours} beside ${theirs}`).toBeGreaterThan(0.8);
      expect(ours / theirs, `${id} ${c}: ${ours} beside ${theirs}`).toBeLessThan(1.25);
    }
    for (const id of IDS) {
      const bar = (w: number) => { const g = letter(id, "H", w), at = (Math.min(...g.points.map((p) => p.x)) + Math.max(...g.points.map((p) => p.x))) / 2; return strokes({ ends: g.ends, points: g.points.map((p) => ({ ...p, x: p.y, y: p.x })) }, at).ink; };
      expect(bar(900)).toHaveLength(1);
      expect(bar(900)[0]!, id).toBeGreaterThan(bar(400)[0]! * (id === "literata" ? 1.3 : 1.5));
      expect(bar(100)[0]!, id).toBeLessThan(bar(400)[0]! * 0.8);
    }
  });

  it("keeps every letter's height, and an accent off its letter", () => {
    for (const id of IDS) {
      const { em } = heights(id);
      for (const c of "HEoxgpdt8") {
        const [low, high] = reach(letter(id, c, 400));
        for (const w of [100, 900]) {
          const [a, b] = reach(letter(id, c, w));
          expect(Math.abs(a - low), `${id} ${c} ${w} foot`).toBeLessThan(em / 60);
          expect(Math.abs(b - high), `${id} ${c} ${w} top`).toBeLessThan(em / 60);
        }
      }
      // The white line between é's e and its accent stays open.
      const e = reach(letter(id, "e", 900))[1], marked = letter(id, "é", 900);
      const open = Array.from({ length: 60 }, (_, i) => e + (i * em) / 400).some((y) => y < reach(marked)[1] && crossings(marked, y + 0.5).length === 0);
      expect(open, `${id} é`).toBe(true);
    }
  });

  it("keeps a stem straight and its top flat where an arch leaves it", () => {
    for (const id of ["inter", "science-gothic"]) for (const w of [700, 900]) {
      const { x, em } = heights(id), h = letter(id, "h", w), top = reach(h)[1];
      // The stem's two edges above the arch, from just over it to just under the top.
      const edges = Array.from({ length: 9 }, (_, i) => x * 1.12 + ((top * 0.985 - x * 1.12) * i) / 8).map((y) => crossings(h, y + 0.3).map(([at]) => at));
      for (const e of edges) expect(e, `${id} h ${w}`).toHaveLength(2);
      for (const side of [0, 1]) { const at = edges.map((e) => e[side]!); expect(Math.max(...at) - Math.min(...at), `${id} h ${w}`).toBeLessThan(em / 200); }
      for (const c of "nmr") expect(reach(letter(id, c, w))[1], `${id} ${c} ${w}`).toBeLessThan(reach(letter(id, c, 400))[1] + em / 80);
    }
  });

  it("comes with an opened font that has none, and stays out of an alphabet made from numbers", async () => {
    const open = async (bytes: Uint8Array) => {
      const r = await readFontFile(bytes, async (b) => b);
      if (!r.ok) throw new Error(r.problem.kind);
      return openedFont(r.file, { sha256: "ab".repeat(32), fileName: "one.ttf", url: "blob:x", oflTemplate: "" });
    };
    const weights = (f: CatalogFont) => f.axes.filter((a) => a.tag === "wght").map((a) => [a.default, a.synthetic]);
    expect(weights(await open(one.get("inter")!))).toEqual([[400, "drawn"]]);
    expect(weights(await open(file("inter")))).toEqual([[400, undefined]]);
    // An alphabet's Weight is its own slider, so the opened font's drawn one is not offered beside it.
    expect(weights(mixedFont(await open(one.get("inter")!), {}, [], { kit: KIT, weights: false, tweaks: {}, drawings: {}, kerns: {}, pairing: { accents: false, even: false }, living: null, coding: null }))).toEqual([]);
  });

  it("gives a heavier letter more room, and none in a font of one width", async () => {
    const wide = async (id: string) => {
      const at = await Promise.all([100, 400, 900].map((wght) => shaper(made.get(id)!, { wght })));
      return (c: string) => at.map((say) => parseInt(say(c, "en").split("@")[1]!));
    };
    const [inter, mono] = [await wide("inter"), await wide("jetbrains-mono")];
    for (const c of "nmHo") {
      const [thin, own, black] = inter(c) as [number, number, number];
      expect(thin, c).toBeLessThan(own);
      expect(black, c).toBeGreaterThan(own * 1.03);
    }
    expect(new Set([..."nmHoiW."].flatMap(mono)).size).toBe(1);
  });
});
