import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import initSubset from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { colourTables, layersOf, TEXT, withDrawings, type Layer } from "./colour";
import { drawEffect, EFFECT_IDS, effectText, inColours, readEffect, startingEffect, STARTING_COLOURS } from "./effects";
import { catalogFiles, checksumOk, inter } from "./fixtures";
import { glyphData, outline } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { advances, toOtf } from "./otf";
import { pictureSvg } from "./pictureSvg";
import { readTables, view } from "./sfnt";
import { loadShaper } from "./shaper";
import { toUfo } from "./ufo";
import { cutTo } from "./webparts";

const hb = await loadInstancer(await initSubset({}));
const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const fixed = (id: string) => hb.instance(file(id), { wght: 700 }, {}, [..."oedabgpqOQBRAC08ÖÇğ .,"].map((c) => c.codePointAt(0)!));
const coloured = (id: (typeof EFFECT_IDS)[number]) => inColours(startingEffect(id), STARTING_COLOURS[id]);

describe("letters in two colours", () => {
  it("are read back from the tables that hold them", () => {
    const letters = new Map<number, Layer[]>([[7, [{ gid: 20, colour: "e4572e" }, { gid: 21, colour: TEXT }]], [3, [{ gid: 22, colour: "0a0b0c" }, { gid: 23, colour: "e4572e" }]]]);
    const { colr, cpal } = colourTables(letters), read = layersOf(new Map([["COLR", colr], ["CPAL", cpal]]));
    expect([...read.keys()]).toEqual([3, 7]);
    expect(read.get(7)).toEqual(letters.get(7));
    expect(read.get(3)).toEqual(letters.get(3));
  });

  it("are named in a link with their colours, and nothing else is taken for one", () => {
    for (const id of EFFECT_IDS) expect(readEffect(effectText(coloured(id)))).toEqual(coloured(id));
    for (const bad of ["glitch.60.3.text", "glitch.60.3.text.red", "glitch.60.3.text.E4572E", "glitch.60.3.text.e4572e.text", "shadow.70.0"]) expect(readEffect(bad), bad).toBeNull();
  });

  it("need no gap at a side of another colour, and get it back in one", () => {
    const two = coloured("shadow");
    expect(two.values).toEqual([70, 0]);
    expect(inColours(two, null)).toEqual(startingEffect("shadow"));
    expect(inColours({ id: "shadow", values: [70, 30] }, STARTING_COLOURS.shadow).values).toEqual([70, 30]);
  });

  it.each(["inter", "fraunces", "caveat"])("%s: draws each effect as layers over the letter it has in one colour", (id) => {
    const font = fixed(id);
    for (const e of EFFECT_IDS) {
      const plain = drawEffect(font, startingEffect(e)), made = drawEffect(font, coloured(e)), t = readTables(made), was = readTables(plain), letters = layersOf(t);
      expect(checksumOk(made), e).toBe(true);
      const wide = advances(t), count = view(was.get("maxp")!).getUint16(4);
      expect(advances(t).slice(0, count), e).toEqual(advances(was));
      for (const [c, g] of glyphMap(t.get("cmap")!)) {
        if (!outline(was, g)?.points.length) { expect(letters.has(g), `${e} ${c}`).toBe(false); continue; }
        expect(glyphData(t, g), `${e} ${c}`).toEqual(glyphData(was, g));
        for (const l of letters.get(g)!) {
          expect(l.gid).toBeGreaterThanOrEqual(count);
          expect(wide[l.gid]).toBe(wide[g]);
          expect(outline(t, l.gid)!.points.length).toBeGreaterThan(2);
        }
      }
      const both = new Set([...letters.values()].flatMap((l) => l.map((x) => x.colour)));
      expect([...both].sort(), e).toEqual([...STARTING_COLOURS[e]].sort());
    }
  });

  it("stay coloured in an OTF, a UFO and an SVG picture", async () => {
    const effect = coloured("shadow"), made = drawEffect(fixed("inter"), effect), drawings = withDrawings(made);
    const doc = new TextDecoder().decode(readTables(drawings).get("SVG "));
    expect(doc.match(/<svg /g)).toHaveLength(layersOf(readTables(made)).size);
    expect(doc).toContain('fill="currentColor"');
    expect(doc).toContain('fill="#e4572e"');
    expect(checksumOk(drawings)).toBe(true);
    const otf = readTables(toOtf(drawings));
    expect(layersOf(otf)).toEqual(layersOf(readTables(made)));
    expect(otf.get("SVG ")).toEqual(readTables(drawings).get("SVG "));
    const lib = new TextDecoder().decode(toUfo(made, "A.ufo").find((f) => f.name.endsWith("lib.plist"))!.bytes);
    expect(lib).toContain("ufo2ft.colorLayers");
    const shape = await loadShaper(initShaper), svg = pictureSvg(shape, { width: 900, height: 300, trim: false, ground: null, ink: "#1D2125", text: { font: made, lang: "en", size: 100, lines: [{ text: "abo", x: 20, y: 200 }] }, name: null })!;
    expect(svg.match(/<g><path fill="#e4572e"[^>]*><path d=/g)).toHaveLength(3);
  });

  it("stay coloured in the parts a web page loads by language", () => {
    const made = drawEffect(fixed("inter"), coloured("inline")), codes = [..."eğ"].map((c) => c.codePointAt(0)!), part = readTables(cutTo(hb, made, codes)), map = glyphMap(part.get("cmap")!), letters = layersOf(part), was = layersOf(readTables(made)), old = glyphMap(readTables(made).get("cmap")!);
    for (const c of codes) {
      expect(letters.get(map.get(c)!)!.map((l) => l.colour)).toEqual(was.get(old.get(c)!)!.map((l) => l.colour));
      expect(letters.get(map.get(c)!)!.map((l) => outline(part, l.gid)!.points.length)).toEqual(was.get(old.get(c)!)!.map((l) => outline(readTables(made), l.gid)!.points.length));
    }
  });

  it("change nothing in a font of one colour", () => {
    expect(withDrawings(inter)).toBe(inter);
    expect(readTables(drawEffect(fixed("inter"), startingEffect("glitch"))).has("COLR")).toBe(false);
  });
});
