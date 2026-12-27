/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { blankFont } from "./blank";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { madeNames } from "./download";
import { catalogFiles, checksumOk, places, shaper } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { mixLetters } from "./mix";
import { oneWidth } from "./oneWidth";
import { keepOptions, letterOptions } from "./options";
import { decodeSettings, encodeSettings, type FontSettings } from "./settings";
import { readTables, view, writeFont } from "./sfnt";
import { applySpacing, capTop, fontLeading, inColumns, TRACKING, WORD_SPACING } from "./spacing";
import data from "../catalog.json";

const TEXT = "Hamburgefonstiv 0123 x\u0301 ÇŞİ";
const hb = await loadInstancer(await initWasm({}));
const inter = parseCatalog(data).fonts.find((f) => f.id === "inter")!;
const original = catalogFiles.find(([n]) => n.startsWith("inter."))![1];
const make = fontMaker(hb, { original, category: inter.category, axes: inter.axes });
const names = { family: "Test Fontbend", style: "Regular" as const };
const upm = view(readTables(original).get("head")!).getUint16(18);
const advances = async (font: Uint8Array) => (await shaper(font))(TEXT, "en").split(" ").map((g) => Number(g.split("@")[1]!.split(",")[0]));

describe("letter spacing", () => {
  const plain = make({}, names).bytes;

  it("adds the same space after every letter but marks, as CSS letter-spacing does", async () => {
    const spaced = make({}, names, "all", { tracking: 50 }).bytes;
    const add = Math.round(0.05 * upm);
    const before = await advances(plain), after = await advances(spaced);
    expect(after).toEqual(before.map((a) => (a === 0 ? 0 : a + add)));
    // The combining acute stays on its letter.
    expect(before.filter((a) => a === 0).length).toBeGreaterThan(0);
    expect(checksumOk(spaced)).toBe(true);
  });

  it("never gives a letter a negative advance", async () => {
    const tight = make({}, names, "all", { tracking: -100 }).bytes;
    expect((await advances(tight)).every((a) => a >= 0)).toBe(true);
  });

  it("keeps a variable download variable, its advances moved by the same amount", async () => {
    const spaced = make({ wght: [400, 700] }, names, "all", { tracking: 50 }).bytes;
    expect(readTables(spaced).has("fvar")).toBe(true);
    const base = make({ wght: [400, 700] }, names).bytes;
    expect(await advances(spaced)).toEqual((await advances(base)).map((a) => (a === 0 ? 0 : a + Math.round(0.05 * upm))));
    expect(checksumOk(spaced)).toBe(true);
  });
});

describe("word spacing", () => {
  const { fonts } = parseCatalog(data);
  const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
  const emOf = (font: Uint8Array) => view(readTables(font).get("head")!).getUint16(18);
  const makerOf = (id: string, original = file(id)) => { const { category, axes } = fonts.find((f) => f.id === id)!; return fontMaker(hb, { original, category, axes }); };
  /** The font's own file, every slider in it, with its spacing written in; `options` made the default first, as the maker does. */
  const spaced = (font: Uint8Array, tracking: number, words: number, options: readonly string[] = []) => {
    const tables = new Map(readTables(font)), gsub = options.length && keepOptions(tables.get("GSUB")!, options);
    if (gsub) tables.set("GSUB", gsub);
    applySpacing(tables, tracking, null, false, words);
    return writeFont(font, tables);
  };
  /** The advances of a text's glyphs, the font standing `at` a place on its sliders. */
  const rooms = async (font: Uint8Array, text: string, at = {}) => (await shaper(font, at))(text, "en").split(" ").map((g) => Number(g.split("@")[1]!.split(",")[0]));
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  const SPACES = "n n\u{A0}n";

  it("widens the space and the one that keeps two words together, and nothing else, in a variable download too", async () => {
    const line = `${TEXT}\u{A0}x`, add = Math.round(0.12 * upm);
    for (const settings of [{}, { wght: [400, 700] as [number, number] }]) {
      const before = await rooms(make(settings, names).bytes, line);
      for (const by of [add, -add]) {
        const made = make(settings, names, "all", { wordSpacing: Math.sign(by) * 120 }).bytes, after = await rooms(made, line);
        expect(after.map((a, i) => a - before[i]!).filter((d) => d !== 0)).toEqual([...line].filter((c) => c === " " || c === "\u{A0}").map(() => by));
        expect(checksumOk(made)).toBe(true);
      }
    }
  });

  it("takes out the whole-pixel widths of an old font, which would win over the new ones", () => {
    for (const [tracking, words] of [[20, 0], [0, 20]] as const) {
      const tables = new Map(readTables(original)).set("hdmx", new Uint8Array(8));
      applySpacing(tables, tracking, null, false, words);
      expect(tables.has("hdmx")).toBe(false);
    }
  });

  it("leaves the font as it was at 0", () => {
    for (const settings of [{}, { wght: [400, 700] as [number, number] }]) expect(same(make(settings, names, "all", { wordSpacing: 0 }).bytes, make(settings, names).bytes)).toBe(true);
  });

  it("adds to what letter spacing gives in every font of the list, wherever its sliders stand and with every letter option on", async () => {
    for (const { id } of fonts) {
      const font = file(id), options = letterOptions(font).map((o) => o.tag), add = Math.round(0.2 * emOf(font));
      if (id === "sono" || inColumns(readTables(font))) continue;
      for (const on of [[], options]) {
        const plain = spaced(font, 30, 0, on), made = spaced(font, 30, 200, on);
        // Recursive's space takes less on the way to letters of one width, as told below.
        for (const at of id === "recursive" ? [{}] : places(font, 1)) {
          const before = await rooms(plain, SPACES, at), after = await rooms(made, SPACES, at);
          expect(after.map((a, i) => a - before[i]!), `${id} ${on.length} ${JSON.stringify(at)}`).toEqual([0, add, 0, add, 0]);
        }
      }
    }
  }, 60_000);

  it("never gives a space less than no room, at any place the sliders reach", async () => {
    // Roboto Flex's space is 244 thousandths of an em wide as it comes, and 52 at the narrowest of its places.
    const font = file("roboto-flex"), corners = [8, 144].flatMap((opsz) => [100, 1000].flatMap((wght) => [25, 151].map((wdth) => ({ opsz, wght, wdth }))));
    const least = async (made: Uint8Array) => Math.min(...(await Promise.all([{}, ...corners].map((at) => rooms(made, " ", at)))).flat());
    expect(await least(font)).toBeGreaterThan(0);
    expect(await least(spaced(font, 0, WORD_SPACING.min))).toBe(0);
    // Inter's is 184 at its narrowest, where the least of both spacings would take 250.
    expect(await rooms(make({ opsz: 32 }, names, "all", { tracking: TRACKING.min, wordSpacing: WORD_SPACING.min }).bytes, " ")).toEqual([0]);
  });

  it("leaves the space as wide as every letter in a font for code, one cut to a few characters too", () => {
    const look = { wordSpacing: 200 }, code = makerOf("jetbrains-mono"), cell = oneWidth(file("nunito")), alike = makerOf("nunito", cell);
    expect([file("jetbrains-mono"), file("martian-mono"), cell, file("nunito"), blankFont()].map((f) => inColumns(readTables(f)))).toEqual([true, true, true, false, false]);
    expect(same(code({}, names, "all", look).bytes, code({}, names).bytes)).toBe(true);
    expect(same(code({}, names, "text", look, "no").bytes, code({}, names, "text", {}, "no").bytes)).toBe(true);
    expect(same(alike({}, names, "all", look).bytes, alike({}, names).bytes)).toBe(true);
  }, 60_000);

  it("goes away as an axis brings the letters to one width, pinned or kept as a slider", async () => {
    for (const id of ["recursive", "sono"]) {
      const font = file(id), pin = makerOf(id), made = spaced(font, 0, 200), add = 0.2 * emOf(font);
      expect(checksumOk(made)).toBe(true);
      for (const [MONO, share] of [[0, 1], [0.5, 0.5], [1, 0]] as const) {
        const before = await rooms(font, SPACES, { MONO }), want = before.map((a, i) => (i % 2 ? a + add * share : a));
        for (const after of [await rooms(made, SPACES, { MONO }), await rooms(pin({ MONO }, names, "all", { wordSpacing: 200 }).bytes, SPACES)])
          expect(after.every((a, i) => Math.abs(a - want[i]!) <= 1), `${id} at ${MONO}: ${after} for ${want}`).toBe(true);
      }
      expect(new Set(await rooms(made, "iW m", { MONO: 1 })).size, id).toBe(1);
    }
  }, 60_000);
});

describe("letters taken into a font of one width", () => {
  const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
  const rooms = async (font: Uint8Array, at: Record<string, number>) => new Set((await shaper(font, at))("aiHná", "en").split(" ").map((g) => Number(g.split("@")[1]!.split(",")[0])));
  it("are as wide as the rest wherever its sliders stand", async () => {
    for (const [id, places] of [["martian-mono", [{}, { wdth: 75 }, { wdth: 112.5, wght: 800 }]], ["recursive", [{ MONO: 1 }, { MONO: 1, wght: 900 }]], ["sono", [{ MONO: 1 }, { MONO: 1, wght: 800 }]]] as const) {
      const mixed = mixLetters(file(id), [{ bytes: original, chars: "aiH" }]);
      for (const at of places) {
        const wide = [...await rooms(mixed, at)];
        expect(Math.max(...wide) - Math.min(...wide), `${id} ${JSON.stringify(at)}: ${wide.join(" ")}`).toBeLessThanOrEqual(1);
      }
    }
    expect((await rooms(mixLetters(file("recursive"), [{ bytes: original, chars: "aiH" }]), {})).size).toBeGreaterThan(2);
  });
});

describe("line height", () => {
  it("puts the same capitals at the same height whether or not the font keeps its H", () => {
    const at = (chars: string) => { const h = view(readTables(make({ YTUC: 120 }, names, "text", { leading: 125, level: true }, chars).bytes).get("hhea")!); return h.getInt16(4) + h.getInt16(6); };
    expect(Math.abs(at("AV") - at("AVH"))).toBeLessThanOrEqual(1);
  });

  it("puts capitals in the middle of the line, as tall on Windows as on a Mac, in a font that had neither", () => {
    const tables = new Map(readTables(original)), hhea = tables.get("hhea")!.slice(), os2 = tables.get("OS/2")!.slice();
    view(hhea).setInt16(4, upm); view(hhea).setInt16(6, -Math.round(upm * 0.1));
    view(os2).setUint16(0, 3); view(os2).setUint16(62, view(os2).getUint16(62) & ~0x80); view(os2).setUint16(74, upm * 2);
    applySpacing(tables.set("hhea", hhea).set("OS/2", os2), 0, null, true);
    const h = view(tables.get("hhea")!), o = view(tables.get("OS/2")!);
    expect(h.getInt16(4) - h.getInt16(6)).toBe(upm + Math.round(upm * 0.1));
    expect(Math.abs(h.getInt16(4) + h.getInt16(6) - capTop(tables)!)).toBeLessThanOrEqual(1);
    expect([o.getInt16(68), o.getInt16(70), o.getUint16(0), o.getUint16(62) & 0x80]).toEqual([h.getInt16(4), h.getInt16(6), 4, 0x80]);
  });

  it("gives every platform the same line, the change split above and below", () => {
    const own = fontLeading(readTables(original))!;
    const tall = readTables(make({}, names, "all", { leading: 150 }).bytes);
    const h = view(tall.get("hhea")!), o = view(tall.get("OS/2")!);
    const line = h.getInt16(4) - h.getInt16(6);
    expect(line).toBe(Math.round(1.5 * upm));
    expect(h.getInt16(8)).toBe(0);
    expect([o.getInt16(68), o.getInt16(70), o.getInt16(72)]).toEqual([h.getInt16(4), h.getInt16(6), 0]);
    expect(o.getUint16(74)).toBeGreaterThanOrEqual(h.getInt16(4));
    expect(o.getUint16(76)).toBeGreaterThanOrEqual(-h.getInt16(6));
    expect(o.getUint16(62) & 0x80).toBe(0x80);
    // Split evenly: the ascender grows by about half of what the line gained.
    const was = view(readTables(original).get("hhea")!);
    const gained = line - (was.getInt16(4) - was.getInt16(6) + was.getInt16(8));
    expect(Math.abs(h.getInt16(4) - was.getInt16(4) - (gained + was.getInt16(8)) / 2)).toBeLessThanOrEqual(1);
    expect(own).toBeGreaterThan(80);
  });
});

describe("spacing in links and names", () => {
  const base: FontSettings = { schemaVersion: 1, source: { kind: "catalog", id: "inter" }, axes: {}, options: [], tracking: 20, wordSpacing: -30, leading: 140, mix: {}, italic: false, kit: null, tweaks: {}, drawings: {}, homes: {}, kerns: {}, pairing: { accents: true, even: false }, living: null, coding: null, fill: false, figures: false, oneWidth: false, scripts: {}, level: false, effect: null, subset: "all", subsetText: "", formats: ["ttf"] };

  it("round-trips through a link", () => {
    expect(encodeSettings(base)).toBe("v=1&f=inter&trk=20&wsp=-30&lh=140&sub=all&out=ttf");
    expect(decodeSettings(encodeSettings(base))).toEqual({ ok: true, settings: base });
    expect(decodeSettings("v=1&f=inter&sub=all&out=ttf")).toMatchObject({ ok: true, settings: { tracking: 0, wordSpacing: 0, leading: null } });
  });

  it("refuses values it would not write", () => {
    for (const bad of ["trk=0", "trk=301", "trk=1.5", "wsp=0", "wsp=-151", "wsp=451", "wsp=2.5", "wsp=", "lh=79", "lh=1.4", "lh="]) {
      expect(decodeSettings(`v=1&f=inter&${bad}&sub=all&out=ttf`).ok).toBe(false);
    }
  });

  it("lists them after the axes in the font's name", () => {
    expect(madeNames(inter, "", inter.axes, { wght: 700 }, { tracking: 20, wordSpacing: -30, leading: 140 }).code).toBe("wght700 trk20 wsp-30 lh140");
  });
});
