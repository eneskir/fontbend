/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { withSynthetic } from "./axis";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { glyphMap } from "./cmap";
import { catalogFile } from "./fixtures";
import { glyphData, outline } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { advances } from "./otf";
import type { AxisSetting, Look } from "./settings";
import { readTables, view } from "./sfnt";
import data from "../catalog.json";

const hb = await loadInstancer(await initWasm({})), catalog = parseCatalog(data).fonts;
const file = (id: string) => catalogFile(catalog.find((f) => f.id === id)!.files.upright.path);
const make = (id: string, settings: Record<string, AxisSetting>, look: Partial<Look> = {}) => {
  const font = catalog.find((f) => f.id === id)!;
  return fontMaker(hb, { original: file(id), category: font.category, axes: withSynthetic(font.axes, true) })(settings, { family: "Told", style: "Regular" }, "all", look).bytes;
};
const top = (tables: Map<string, Uint8Array>, c: string) => Math.max(...outline(tables, glyphMap(tables.get("cmap")!).get(c.codePointAt(0)!)!)!.points.map((p) => p.y));

describe("what a made font says about itself", () => {
  const t = readTables(make("roboto-flex", { YTUC: 735, YTLC: 540, YTAS: 810, YTDE: -250, slnt: -8 }, { tracking: 45 }));
  const os2 = view(t.get("OS/2")!), head = view(t.get("head")!), widths = advances(t);

  it("has the heights of its own H and x, and room for its tallest and deepest letter", () => {
    expect([os2.getInt16(88), os2.getInt16(86)]).toEqual([Math.round(top(t, "H")), Math.round(top(t, "x"))]);
    expect(os2.getUint16(74)).toBeGreaterThanOrEqual(head.getInt16(42));
    expect(os2.getUint16(76)).toBeGreaterThanOrEqual(-head.getInt16(38));
  });

  it("has the average of its widths, after its letter spacing", () => {
    const wide = widths.filter((w) => w > 0);
    expect(os2.getInt16(2)).toBe(Math.round(wide.reduce((a, b) => a + b, 0) / wide.length));
  });

  it("has a cursor as slanted as its letters", () => {
    const hhea = view(t.get("hhea")!);
    expect((Math.atan(hhea.getInt16(20) / hhea.getInt16(18)) * 180) / Math.PI).toBeCloseTo(8, 0);
  });

  it("has no letter that borrows a width other than its own", () => {
    const wrong = widths.flatMap((w, g) => {
      const d = glyphData(t, g);
      if (!d || d.length < 14 || view(d).getInt16(0) >= 0) return [];
      return view(d).getUint16(10) & 0x200 && widths[view(d).getUint16(12)] !== w ? [g] : [];
    });
    expect(wrong).toEqual([]);
  });

  it("has the weight that was chosen, not the one its strokes were balanced to", () => {
    expect(view(readTables(make("inter", { wght: 620, wdth: 88 })).get("OS/2")!).getUint16(4)).toBe(620);
  });

  it("leaves room for its letters at both ends of a Weight kept as a slider", () => {
    const font = make("martian-mono", { wght: [100, 800], YTUC: 125, YTDE: 137 }), room = view(readTables(font).get("OS/2")!);
    for (const wght of [100, 800]) {
      const at = view(readTables(hb.instance(font, { wght })).get("head")!);
      expect([room.getUint16(74) >= at.getInt16(42), room.getUint16(76) >= -at.getInt16(38)]).toEqual([true, true]);
    }
  });
});
