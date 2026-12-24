/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { madeNames } from "./download";
import { catalogFiles, checksumOk, shaper } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { decodeSettings, encodeSettings, type FontSettings } from "./settings";
import { readTables, view } from "./sfnt";
import { applySpacing, capTop, fontLeading } from "./spacing";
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

describe("line height", () => {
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
  const base: FontSettings = { schemaVersion: 1, source: { kind: "catalog", id: "inter" }, axes: {}, options: [], tracking: 20, leading: 140, mix: {}, italic: false, kit: null, tweaks: {}, drawings: {}, homes: {}, kerns: {}, pairing: { accents: true, even: false }, living: null, coding: null, fill: false, figures: false, oneWidth: false, scripts: {}, level: false, effect: null, subset: "all", subsetText: "", formats: ["ttf"] };

  it("round-trips through a link", () => {
    expect(encodeSettings(base)).toBe("v=1&f=inter&trk=20&lh=140&sub=all&out=ttf");
    expect(decodeSettings(encodeSettings(base))).toEqual({ ok: true, settings: base });
    expect(decodeSettings("v=1&f=inter&sub=all&out=ttf")).toMatchObject({ ok: true, settings: { tracking: 0, leading: null } });
  });

  it("refuses values it would not write", () => {
    for (const bad of ["trk=0", "trk=301", "trk=1.5", "lh=79", "lh=1.4", "lh="]) {
      expect(decodeSettings(`v=1&f=inter&${bad}&sub=all&out=ttf`).ok).toBe(false);
    }
  });

  it("lists them after the axes in the font's name", () => {
    expect(madeNames(inter, "", inter.axes, { wght: 700 }, { tracking: 20, leading: 140 }).code).toBe("wght700 trk20 lh140");
  });
});
