/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { glyphMap } from "./cmap";
import { glyphData, parseGlyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import data from "../catalog.json";
import { DOT_AXES } from "./axis";
import { letterDots } from "./dots";
import { flatten } from "./flatten";
import { catalogFiles } from "./fixtures";
import type { Glyph } from "./glyf";
import { drawAxes, previewParts } from "./previewFont";
import { readTables, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { readSource } from "./transform";
import { normalizer, outlineAt, variableGlyph, type Tuple } from "./variation";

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

/** How far the dot (the contour starting highest, or the one around it where the dot is hollow) stays above the rest of the letter under it; negative when it sinks in. */
function dotGap(g: Glyph): number {
  const contours = g.ends.map((end, k) => g.points.slice(k ? g.ends[k - 1]! + 1 : 0, end + 1));
  const low = (c: Glyph["points"]) => Math.min(...c.map((p) => p.y));
  const high = (c: Glyph["points"]) => Math.max(...c.map((p) => p.y));
  const highest = contours.reduce((a, b) => (low(b) > low(a) ? b : a));
  const dot = contours.find((c) => c !== highest && low(c) < low(highest) && high(c) > high(highest)) ?? highest;
  const left = Math.min(...dot.map((p) => p.x)), right = Math.max(...dot.map((p) => p.x));
  const under = contours.filter((c) => low(c) < low(dot)).flat().filter((p) => p.x >= left && p.x <= right);
  return under.length ? low(dot) - Math.max(...under.map((p) => p.y)) : Infinity;
}

/** The gap between the contours from `from` on (the mark) and the letter under them; negative when they meet. */
function markGap(g: Glyph, from: number): number {
  const contours = g.ends.map((end, k) => g.points.slice(k ? g.ends[k - 1]! + 1 : 0, end + 1));
  const mark = contours.slice(from).flat(), base = contours.slice(0, from).flat();
  const left = Math.min(...mark.map((p) => p.x)), right = Math.max(...mark.map((p) => p.x));
  const under = base.filter((p) => p.x >= left && p.x <= right);
  return under.length ? Math.min(...mark.map((p) => p.y)) - Math.max(...under.map((p) => p.y)) : Infinity;
}

/** The flattened letter of the stretched font at these axis values, as the font draws it. */
const atPlain = (font: Uint8Array, flat: { glyph: Glyph; tuples: Tuple[] }, values: Record<string, number>) =>
  outlineAt(flat.glyph, flat.tuples, normalizer(readTables(font))(values)).points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));

/** Seeded points of the design space: every axis at an end or the default, mixed at random. */
function corners(axes: Record<string, [number, number]>, count: number): Record<string, number>[] {
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  return Array.from({ length: count }, () => Object.fromEntries(Object.entries(axes).filter(([t]) => !DOT_AXES.some((a) => a.tag === t)).map(([t, [lo, hi]]) => {
    const r = next();
    return [t, r < 0.4 ? lo : r < 0.8 ? hi : (lo + hi) / 2];
  })));
}

const robotoFile = catalogFiles.find(([f]) => f.startsWith("roboto-flex."))![1];
const SAVED = { wght: 578, wdth: 66, opsz: 121, GRAD: -300, XOPQ: 141, YOPQ: 101, XTRA: 629, YTUC: 784, YTLC: 598, YTAS: 906, YTDE: -46, YTFI: 781 };
const HEAVY = { wght: 1000, YTLC: 570, opsz: 144 };

describe("letter dots", () => {
  const plain = stretched(robotoFile), kept = letterDots(plain)!;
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
    const font = stretched(file), out = letterDots(font) ?? font;
    const g = variableGlyph(out, 0x69), b = variableGlyph(font, 0x69);
    if (!g || !b) return; // an i drawn of parts: its dot is a mark (plan 07, phase 1b)
    for (const at of corners(ranges(out), 300)) {
      expect(dotGap(g({ ...at, DOTP: 1 })), JSON.stringify(at)).toBeGreaterThan(0);
      expect(g({ ...at, DOTP: 0 }).points, JSON.stringify(at)).toEqual(b(at).points);
    }
  });

  // Measured 19.12: in 21 of the 29 catalog files some Turkish letter's mark meets its letter past the font's own range.
  it.each(catalogFiles)("%s keeps the marks of the Turkish letters clear, and draws them as before with the box off", (_, file) => {
    const font = stretched(file), out = letterDots(font);
    if (!out) return;
    const t = readTables(font), map = glyphMap(t.get("cmap")!), axes = ranges(out);
    for (const c of "öüğİÖÜĞâîûÂÎÛ") {
      const made = variableGlyph(out, c.codePointAt(0)!);
      const gid = map.get(c.codePointAt(0)!)!;
      // Only a letter drawn of parts is kept clear (one drawn whole is left as it is); one left a composite has a mark that never comes near.
      const source = readSource(glyphData(t, gid));
      if (!made || source.kind !== "composite") continue;
      const flat = flatten(t, t.get("gvar")!, gid)!;
      // The mark is every contour after the base letter's.
      const base = readSource(glyphData(t, source.parts[0]!.gid));
      const markFrom = base.kind === "simple" ? base.glyph.ends.length : flatten(t, t.get("gvar")!, source.parts[0]!.gid)!.glyph.ends.length;
      for (const at of corners(axes, 150)) {
        expect(markGap(made({ ...at, DOTP: 1 }), markFrom), `${c} ${JSON.stringify(at)}`).toBeGreaterThan(0);
        // Within a unit: the font sums the lift and its companion in another order than the plain outline.
        const off = made({ ...at, DOTP: 0 }).points, plain = atPlain(font, flat, at);
        expect(off.every((p, n) => Math.abs(p.x - plain[n]!.x) <= 1 && Math.abs(p.y - plain[n]!.y) <= 1), `${c} ${JSON.stringify(at)}`).toBe(true);
      }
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

describe("dot gap and size", () => {
  const interFile = catalogFiles.find(([f]) => f.startsWith("inter."))![1];
  const plain = stretched(interFile), dotted = letterDots(plain)!;
  const upm = view(readTables(plain).get("head")!).getUint16(18);
  const i = variableGlyph(dotted, 0x69)!, before = variableGlyph(plain, 0x69)!;
  /** The dot (the contour starting highest) and the rest of the letter. */
  const parts = (g: Glyph) => {
    const contours = g.ends.map((end, k) => g.points.slice(k ? g.ends[k - 1]! + 1 : 0, end + 1));
    const low = (c: Glyph["points"]) => Math.min(...c.map((p) => p.y));
    const dot = contours.reduce((a, b) => (low(b) > low(a) ? b : a));
    const box = { left: Math.min(...dot.map((p) => p.x)), right: Math.max(...dot.map((p) => p.x)), bottom: low(dot), top: Math.max(...dot.map((p) => p.y)) };
    return { box, rest: contours.filter((c) => c !== dot).flat() };
  };
  const at = { wght: 700 };

  it("moves the dot alone, by thousandths of an em, the same on the way", () => {
    const base = parts(i(at)), up = parts(i({ ...at, DOTG: 200 })), half = parts(i({ ...at, DOTG: 100 })), down = parts(i({ ...at, DOTG: -100 }));
    expect(up.box.bottom - base.box.bottom).toBeCloseTo(0.2 * upm, -0.5);
    expect(half.box.bottom - base.box.bottom).toBeCloseTo(0.1 * upm, -0.5);
    expect(down.box.bottom - base.box.bottom).toBeCloseTo(-0.1 * upm, -0.5);
    expect(up.rest).toEqual(base.rest);
    expect(up.box.right - up.box.left).toBe(base.box.right - base.box.left);
  });

  // A variation adds the same deltas at every weight: the dot grows by its default size, so at
  // the default it doubles at 200 and halves at 50, and elsewhere grows or shrinks by that much.
  it("sizes the dot from the middle of its bottom, so the gap holds", () => {
    const width = (b: ReturnType<typeof parts>["box"]) => b.right - b.left, middle = (b: ReturnType<typeof parts>["box"]) => (b.left + b.right) / 2;
    const plainDot = width(parts(i({})).box);
    expect(width(parts(i({ DOTZ: 200 })).box) / plainDot).toBeCloseTo(2, 1);
    expect(width(parts(i({ DOTZ: 50 })).box) / plainDot).toBeCloseTo(0.5, 1);
    const base = parts(i(at)), big = parts(i({ ...at, DOTZ: 200 })), small = parts(i({ ...at, DOTZ: 50 }));
    expect(Math.abs(width(big.box) - width(base.box) - plainDot)).toBeLessThanOrEqual(2);
    expect(Math.abs(width(base.box) - width(small.box) - plainDot / 2)).toBeLessThanOrEqual(2);
    for (const p of [big, small]) {
      expect(Math.abs(p.box.bottom - base.box.bottom)).toBeLessThanOrEqual(1);
      expect(Math.abs(middle(p.box) - middle(base.box))).toBeLessThanOrEqual(1);
      expect(p.rest).toEqual(base.rest);
    }
  });

  it("pushes the dot out to its box, so a round dot turns square and keeps its place", () => {
    for (const size of [100, 200, 50]) squareAt(size);
  });

  /** At a dot size, the square dot fills the round dot's box at that size. */
  const squareAt = (size: number) => {
    const base = parts(i({ DOTZ: size })), square = parts(i({ DOTS: 100, DOTZ: size })), dot = i({ DOTS: 100, DOTZ: size });
    for (const k of ["left", "right", "bottom", "top"] as const) expect(Math.abs(square.box[k] - base.box[k]), `${k} at ${size}`).toBeLessThanOrEqual(1);
    const ends = dot.ends, starts = ends.map((_, k) => (k ? ends[k - 1]! + 1 : 0));
    const k = ends.findIndex((e, n) => dot.points.slice(starts[n], e + 1).every((p) => p.y >= square.box.bottom));
    const onBox = dot.points.slice(starts[k], ends[k]! + 1).every((p) => [p.x - square.box.left, square.box.right - p.x, p.y - square.box.bottom, square.box.top - p.y].some((d) => Math.abs(d) <= 1));
    expect(onBox).toBe(true);
    // Sharp corners: the outline through every point covers the whole box, where a rounded square would not.
    const ring = dot.points.slice(starts[k], ends[k]! + 1);
    const area = Math.abs(ring.reduce((n, p, j) => { const q = ring[(j + 1) % ring.length]!; return n + p.x * q.y - q.x * p.y; }, 0)) / 2;
    expect(area / ((square.box.right - square.box.left) * (square.box.top - square.box.bottom)), `area at ${size}`).toBeGreaterThan(0.97);
    expect(square.rest).toEqual(base.rest);
  };

  it("leaves every outline as drawn at the defaults, Inter's i drawn of parts made one outline", () => {
    for (const c of "lo") {
      const a = variableGlyph(dotted, c.charCodeAt(0))!, b = variableGlyph(plain, c.charCodeAt(0))!;
      for (const w of [{}, at]) expect(a(w).points, c).toEqual(b(w).points);
    }
    // Inter's i and j are a dotless letter and a dot accent; their one outline matches the parts at every weight.
    expect(before).toBeNull();
    const t = readTables(plain), map = glyphMap(t.get("cmap")!);
    for (const c of "ij") {
      const flat = flatten(t, t.get("gvar")!, map.get(c.charCodeAt(0))!)!;
      const made = variableGlyph(dotted, c.charCodeAt(0))!;
      expect(made({}).points.map((p) => [p.x, p.y]), c).toEqual(flat.glyph.points.map((p) => [p.x, p.y]));
    }
  });

  // The dots of ö, ä, ü, ė and their capitals move with the sliders too, each dot about its own middle.
  it("moves and sizes the dots of ö, ä, ü, ė and their capitals, the letter under them as drawn", () => {
    const t = readTables(dotted), map = glyphMap(t.get("cmap")!), norm = normalizer(t);
    const plainT = readTables(plain), plainMap = glyphMap(plainT.get("cmap")!);
    for (const c of "öäüėÖÜĖ") {
      const flat = flatten(t, t.get("gvar")!, map.get(c.charCodeAt(0))!)!;
      const base = flatten(plainT, plainT.get("gvar")!, plainMap.get(c.charCodeAt(0))!)!;
      const markFrom = base.glyph.ends.length - (c.normalize("NFD").endsWith("\u0308") ? 2 : 1);
      const shape = (values: Record<string, number>) => outlineAt(flat.glyph, flat.tuples, norm(values));
      const dots = (g: Glyph) => g.ends.slice(markFrom).map((end, k) => {
        const ps = g.points.slice(g.ends[markFrom + k - 1]! + 1, end + 1);
        const left = Math.min(...ps.map((p) => p.x)), right = Math.max(...ps.map((p) => p.x));
        return { bottom: Math.min(...ps.map((p) => p.y)), width: right - left, left, right };
      });
      const body = (g: Glyph) => g.points.slice(0, g.ends[markFrom - 1]! + 1);
      const rest = shape(at), up = shape({ ...at, DOTG: 200 }), big = shape({ DOTZ: 200 }), still = shape({});
      dots(up).forEach((d, k) => expect(d.bottom - dots(rest)[k]!.bottom, `${c} up`).toBeCloseTo(0.2 * upm, -0.5));
      dots(big).forEach((d, k) => expect(d.width / dots(still)[k]!.width, `${c} size`).toBeCloseTo(2, 1));
      expect(body(up), c).toEqual(body(rest));
      // The two dots of a dieresis grow away from each other: the gap between them holds.
      const gapOf = (g: Glyph) => { const [a, b] = dots(g).sort((x, y) => x.left - y.left); return b ? b.left - a!.right : 0; };
      expect(Math.abs(gapOf(big) - gapOf(still)), `${c} gap`).toBeLessThanOrEqual(2);
    }
  });

  it("downloads the dot where the preview draws it, and as before when the dot axes rest", async () => {
    const inter = parseCatalog(data).fonts.find((f) => f.id === "inter")!;
    const make = fontMaker(await loadInstancer(await initWasm({})), { original: interFile, category: inter.category, axes: inter.axes });
    const names = { family: "Test Fontbend", style: "Regular" as const };
    const iOf = (font: Uint8Array) => {
      const t = readTables(font);
      return parseGlyph(glyphData(t, glyphMap(t.get("cmap")!).get(0x69)!)!)!;
    };
    const moved = parts(iOf(make({ ...at, DOTG: 150, DOTZ: 150 }, names).bytes)), want = parts(i({ ...at, DOTG: 150, DOTZ: 150 }));
    expect(Math.abs(moved.box.bottom - want.box.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(moved.box.right - moved.box.left - (want.box.right - want.box.left))).toBeLessThanOrEqual(2);
    // Resting dot axes keep the shipped file's own variations (HVAR) in a download inside the range.
    expect(readTables(make(at, names).bytes).has("fvar")).toBe(false);
    expect(make(at, names).bytes).toEqual(make({ ...at, DOTG: 0, DOTZ: 100 }, names).bytes);
  });
});
