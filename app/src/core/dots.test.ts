/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { glyphMap } from "./cmap";
import { glyphData, parseGlyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import data from "../catalog.json";
import { DOTP } from "./axis";
import { protectDots } from "./dots";
import { catalogFiles } from "./fixtures";
import type { Glyph } from "./glyf";
import { drawAxes, previewParts } from "./previewFont";
import { readTables, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { variableGlyph } from "./variation";

/** The font the page draws with before Width and Slant are mapped: stretched past its ends. */
const stretched = (file: Uint8Array) => stretchFont(drawAxes(file, [], null)).bytes;

/** Each axis's reach (the stretched font's own range), by tag. */
function ranges(font: Uint8Array): Record<string, [number, number]> {
  const fvar = readTables(font).get("fvar")!, v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  return Object.fromEntries(Array.from({ length: v.getUint16(8) }, (_, k) => {
    const r = at + k * size;
    return [String.fromCharCode(...fvar.subarray(r, r + 4)), [v.getInt32(r + 4) / 65536, v.getInt32(r + 12) / 65536]];
  }));
}

/** How far the dot (the contour starting highest) stays above the rest of the letter under it; negative when it sinks in. */
function dotGap(g: Glyph): number {
  const contours = g.ends.map((end, k) => g.points.slice(k ? g.ends[k - 1]! + 1 : 0, end + 1));
  const low = (c: Glyph["points"]) => Math.min(...c.map((p) => p.y));
  const dot = contours.reduce((a, b) => (low(b) > low(a) ? b : a));
  const left = Math.min(...dot.map((p) => p.x)), right = Math.max(...dot.map((p) => p.x));
  const under = contours.filter((c) => c !== dot).flat().filter((p) => p.x >= left && p.x <= right);
  return under.length ? low(dot) - Math.max(...under.map((p) => p.y)) : Infinity;
}

/** Seeded points of the design space: every axis at an end or the default, mixed at random. */
function corners(axes: Record<string, [number, number]>, count: number): Record<string, number>[] {
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  return Array.from({ length: count }, () => Object.fromEntries(Object.entries(axes).filter(([t]) => t !== DOTP.tag).map(([t, [lo, hi]]) => {
    const r = next();
    return [t, r < 0.4 ? lo : r < 0.8 ? hi : (lo + hi) / 2];
  })));
}

const robotoFile = catalogFiles.find(([f]) => f.startsWith("roboto-flex."))![1];
const SAVED = { wght: 578, wdth: 66, opsz: 121, GRAD: -300, XOPQ: 141, YOPQ: 101, XTRA: 629, YTUC: 784, YTLC: 598, YTAS: 906, YTDE: -46, YTFI: 781 };
const HEAVY = { wght: 1000, YTLC: 570, opsz: 144 };

describe("letter dots", () => {
  const plain = stretched(robotoFile), kept = protectDots(plain)!;
  const i = variableGlyph(kept, 0x69)!, before = variableGlyph(plain, 0x69)!;
  const axes = ranges(kept);

  it("keeps Roboto Flex's i dot clear where the font sinks it into the stem", () => {
    expect(dotGap(before(HEAVY))).toBeLessThan(0);
    expect(dotGap(i({ ...HEAVY, DOTP: 1 }))).toBeGreaterThan(0);
    expect(dotGap(i(SAVED))).toBeGreaterThan(0);
    for (const at of corners(axes, 3000)) expect(dotGap(i({ ...at, DOTP: 1 })), JSON.stringify(at)).toBeGreaterThan(0);
  });

  it("draws the font as it is with the box off, and its default as drawn either way", () => {
    for (const at of [{}, HEAVY, SAVED, ...corners(axes, 200)]) {
      expect(i({ ...at, DOTP: 0 }).points, JSON.stringify(at)).toEqual(before(at).points);
    }
    expect(i({}).points).toEqual(before({}).points);
  });

  it("leaves the j and every glyph but the dotted ones alone at the box's default", () => {
    const j = variableGlyph(kept, 0x6a)!, jBefore = variableGlyph(plain, 0x6a)!;
    expect(dotGap(j({ ...HEAVY, DOTP: 1 }))).toBeGreaterThan(0);
    for (const c of "abgklo") {
      const a = variableGlyph(kept, c.charCodeAt(0))!, b = variableGlyph(plain, c.charCodeAt(0))!;
      for (const at of [HEAVY, SAVED]) expect(a(at).points, c).toEqual(b(at).points);
    }
    expect(jBefore).not.toBeNull();
  });

  // Measured 19.12: past their own range most catalog fonts bring a dot within half its default gap.
  it.each(catalogFiles.filter(([f]) => !f.startsWith("roboto-flex.")))("%s keeps its dots clear and is as drawn with the box off", (_, file) => {
    const font = stretched(file), out = protectDots(font) ?? font;
    const g = variableGlyph(out, 0x69), b = variableGlyph(font, 0x69);
    if (!g || !b) return; // an i drawn of parts: its dot is a mark (plan 07, phase 1b)
    for (const at of corners(ranges(out), 300)) {
      expect(dotGap(g({ ...at, DOTP: 1 })), JSON.stringify(at)).toBeGreaterThan(0);
      expect(g({ ...at, DOTP: 0 }).points, JSON.stringify(at)).toEqual(b(at).points);
    }
  });

  it("downloads Roboto Flex with the dot clear, and as drawn with the box off", async () => {
    const roboto = parseCatalog(data).fonts.find((f) => f.id === "roboto-flex")!;
    const make = fontMaker(await loadInstancer(await initWasm({})), { original: robotoFile, category: roboto.category, axes: roboto.axes });
    const names = { family: "Test Fontbend", style: "Regular" as const };
    const iOf = (font: Uint8Array) => {
      const t = readTables(font);
      return parseGlyph(glyphData(t, glyphMap(t.get("cmap")!).get(0x69)!)!)!;
    };
    expect(dotGap(iOf(make(HEAVY, names).bytes))).toBeGreaterThan(0);
    expect(dotGap(iOf(make({ ...HEAVY, DOTP: 0 }, names).bytes))).toBeLessThan(0);
    expect(dotGap(iOf(make(SAVED, names).bytes))).toBeGreaterThan(0);
    // Given the preview's font with its dots kept clear, the download makes the same file from it.
    const { dotted } = previewParts(robotoFile, roboto.axes, roboto.category, false);
    const given = fontMaker(await loadInstancer(await initWasm({})), { original: robotoFile, category: roboto.category, axes: roboto.axes, dotted: { plain: dotted } });
    for (const at of [HEAVY, SAVED, {}]) expect(given(at, names).bytes).toEqual(make(at, names).bytes);
  });
});
