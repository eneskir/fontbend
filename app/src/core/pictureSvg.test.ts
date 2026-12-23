/// <reference types="vite/client" />
import { beforeAll, describe, expect, it } from "vitest";
import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import initSubset from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { drawEffect } from "./effects";
import { catalogFiles, inter, shaper } from "./fixtures";
import { loadInstancer, type Instancer } from "./harfbuzz";
import { pictureSvg, type Picture, type Setting } from "./pictureSvg";
import { loadShaper, scriptRuns, type Shaper } from "./shaper";
import { fitOutline } from "./svg";

let shape: Shaper, hb: Instancer;
beforeAll(async () => {
  shape = await loadShaper(initShaper);
  hb = await loadInstancer(await initSubset({}));
});
const text = (font: Uint8Array, line: string, more: Partial<Setting> = {}): Setting => ({ font, lang: "en", size: 100, lines: [{ text: line, x: 50, y: 200 }], ...more });
const picture = (of: Setting, more: Partial<Picture> = {}): Picture => ({ width: 1080, height: 1080, trim: false, ground: "#FFFFFF", ink: "#1D2125", text: of, name: null, ...more });
const paths = (svg: string) => svg.match(/<path /g)?.length ?? 0;

describe("setting a line", () => {
  it("places the letters as HarfBuzz's own wrapper does, in every catalog font", async () => {
    const line = "AVATAR To fjord ffi Yağız 1/2";
    for (const [name, file] of catalogFiles) {
      const font = hb.instance(file, {}), theirs = await shaper(font);
      let x = 0;
      const expected = theirs(line, "tr").split(" ").map((g) => { const [gid, at] = g.split("@"), [step, dx, dy] = at!.split(",").map(Number); const placed = { gid: Number(gid), x: x + dx!, y: dy! }; x += step!; return placed; });
      const [run] = shape(font, "tr", [line]);
      expect(run!.glyphs.map(({ at: _, ...placed }) => placed), name).toEqual(expected);
      expect(run!.width, name).toBe(x);
      // Each says which character it starts at, in the order of the line.
      const from = run!.glyphs.map((g) => g.at);
      expect(from, name).toEqual([...new Set(from)].sort((a, b) => a - b));
    }
  }, 60000);

  it("parts a line where the script changes, signs with the letters before them", () => {
    expect(scriptRuns("Aa 1, Жж Bb").map((r) => "Aa 1, Жж Bb".slice(r.start, r.end))).toEqual(["Aa 1, ", "Жж ", "Bb"]);
    expect(scriptRuns("12 ab")).toEqual([{ start: 0, end: 5 }]);
    expect(scriptRuns("")).toEqual([]);
  });
});

describe("the picture as an SVG", () => {
  it("draws each letter as a path of its own, on the ground, with nothing left as text", () => {
    const font = hb.instance(inter, { wght: 700 }), svg = pictureSvg(shape, picture(text(font, "Ab & c")))!;
    expect(paths(svg)).toBe(4);
    expect(svg).toContain('viewBox="0 0 1080 1080"');
    expect(svg).toContain('<rect id="background" x="0" y="0" width="1080" height="1080" fill="#FFFFFF"/>');
    expect(svg).toContain("<title>Ab &#38; c</title>");
    expect(svg).not.toContain("<text");
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("joins the strokes of a letter, holes kept", () => {
    const svg = pictureSvg(shape, picture(text(hb.instance(inter, {}), "tA")))!, d = [...svg.matchAll(/ d="([^"]*)"/g)].map((m) => m[1]!.match(/M/g)!.length);
    expect(d).toEqual([1, 2]);
  });

  it("cuts to the letters when asked, an effect's reach included", () => {
    const font = drawEffect(hb.instance(inter, { wght: 700 }), { id: "shadow", values: [100, 20] });
    const box = (f: Uint8Array) => pictureSvg(shape, picture(text(f, "H"), { trim: true, ground: null }))!.match(/viewBox="([^"]*)"/)![1]!.split(" ").map(Number);
    const plain = box(hb.instance(inter, { wght: 700 })), cast = box(font);
    expect(plain[3]).toBeCloseTo(72.7, 0);
    expect(cast[2]! - plain[2]!).toBeCloseTo(10, 0);
    expect(cast[3]! - plain[3]!).toBeCloseTo(10, 0);
  });

  it("is a drawing Fontbend itself reads back", () => {
    const back = fitOutline(pictureSvg(shape, picture(text(hb.instance(inter, {}), "O"), { ground: null }))!, 700)!;
    expect(back.outline.d.length).toBeGreaterThan(50);
  });

  it("narrows a name too long for its line, and leaves one its font cannot draw as text", () => {
    const font = hb.instance(inter, {}), name = (line: string, given: Uint8Array | null = font) => pictureSvg(shape, picture(text(font, "A"), { name: { ...text(font, line, { size: 30, widest: 200 }), font: given } }))!;
    const right = Math.max(...[...name("A very long name for a font").matchAll(/ d="M([\d.]+)/g)].map((m) => Number(m[1])));
    expect(right).toBeLessThanOrEqual(250);
    expect(right).toBeGreaterThan(230);
    expect(name("A <b>", null)).toContain(">A &#60;b&#62;</text>");
    expect(name("\u{1F600}")).toContain("<text");
  });

  it("makes nothing when the font lacks a letter", () => {
    expect(pictureSvg(shape, picture(text(hb.instance(inter, {}), "a\u{1F600}")))).toBeNull();
  });
});
