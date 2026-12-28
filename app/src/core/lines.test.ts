import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { glyphMap } from "./cmap";
import { checksumOk, fraunces, inter, only, shaper } from "./fixtures";
import { outline, segments } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { lineFont, lineSvg, toLines } from "./lines";
import { advances } from "./otf";
import { readTables } from "./sfnt";

const hb = await loadInstancer(await initWasm({}));
const still = hb.instance(only(fraunces), { wght: 100, opsz: 9, SOFT: 0, WONK: 0 }), font = lineFont(still), tables = readTables(font), map = glyphMap(tables.get("cmap")!);

describe("a font of single lines", () => {
  it("keeps the letters, their widths and their spacing", async () => {
    expect(checksumOk(font)).toBe(true);
    expect(advances(tables)).toEqual(advances(readTables(still)));
    const [before, after] = [await shaper(still), await shaper(font)];
    for (const word of ["AVATAR", "Typography", "fi ff To."]) expect(await after(word, "en")).toBe(await before(word, "en"));
  });

  it("runs every line to its end and back on itself", () => {
    for (const c of "AOag8&") for (const contour of segments(outline(tables, map.get(c.codePointAt(0)!)!)!)) {
      expect(contour.length % 2).toBe(0);
      const half = contour.length / 2;
      contour.slice(0, half).forEach((s, i) => {
        const back = contour[contour.length - 1 - i]!;
        expect([back.x1, back.y1, back.cx, back.cy, back.x0, back.y0]).toEqual([s.x0, s.y0, s.cx, s.cy, s.x1, s.y1]);
      });
    }
  });

  it("is an SVG font too, whose lines are drawn once", () => {
    const svg = lineSvg(font), l = /<glyph unicode="&#x6c;" horiz-adv-x="(\d+)" d="([^"]+)"/.exec(svg)!;
    expect(Number(l[1])).toBe(advances(tables)[map.get(0x6c)!]);
    expect(l[2]).not.toMatch(/[Zz]/);
    expect(svg.match(/<glyph /g)).toHaveLength([...map.keys()].filter((c) => c >= 0x20 && c !== 0x7f).length);
    expect(svg).toContain("units-per-em=\"2000\"");
  });

  it("draws a word for the page and names its files", () => {
    const { files, sample } = toLines(still, "TestLine-Regular", "Ag");
    expect(files.map((f) => f.name)).toEqual(["TestLine-Regular.ttf", "TestLine-Regular.svg"]);
    expect(sample.box[2]).toBe(advances(tables)[map.get(0x41)!]! + advances(tables)[map.get(0x67)!]!);
    expect(sample.d).toMatch(/^M/);
  });

  it("brings a pair as close in the SVG and in the picture as in the font", () => {
    const wide = advances(tables), [a, v] = [0x41, 0x56].map((c) => wide[map.get(c)!]!) as [number, number];
    const k = Number(/<hkern u1="U[+]41" u2="[^"]*U[+]56[^"]*" k="(-?[0-9]+)"/.exec(lineSvg(font))![1]);
    expect(k).toBeGreaterThan(0);
    expect(toLines(still, "Test", "AV").sample.box[2]).toBe(a + v - k);
  });

  it("refuses a font that still has sliders", () => {
    expect(() => lineFont(inter)).toThrow("sliders");
  });
});
