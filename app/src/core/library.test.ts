/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import drawnBreaks from "../drawnBreaks.json";
import libraryData from "../library.json";
import ownFonts from "../own.json";
import ownCells from "../ownCells.json";
import { parseCatalog } from "./catalog";
import { selectFont, setAxis, setMix, startEditing } from "./editor";
import { libraryLetters, parseLibrary, withOwnFonts } from "./library";
import { linkFonts, linkText, openLink } from "./link";
import { reach } from "./axis";
import { catalogFile, catalogSize } from "./fixtures";
import { glyphData } from "./glyf";
import { readNames } from "./names";
import { readTables, view } from "./sfnt";

const catalog = parseCatalog(data, drawnBreaks), ids = catalog.fonts.map((f) => f.id);
const library = parseLibrary(libraryData, ids), byId = (id: string) => library.find((f) => f.id === id)!;
const entry = libraryData.fonts.find((f) => f.id === "work-sans")!;
const withEntry = (change: object) => ({ schemaVersion: 1, fonts: [{ ...entry, ...change }] });

describe("Fontbend's own fonts", () => {
  const whole = withOwnFonts(catalog, ownFonts), own = whole.fonts.filter((f) => f.own);

  it("come after the catalog's, each with a weight to move, a first look and a cell", () => {
    expect(whole.fonts.slice(0, catalog.fonts.length)).toEqual(catalog.fonts);
    expect(own.map((f) => f.id)).toEqual(ownFonts.fonts.map((f) => f.id));
    expect(own.length).toBeGreaterThan(10);
    for (const f of own) {
      expect(f.axes.find((a) => a.tag === "wght"), f.id).toMatchObject({ tag: "wght" });
      expect(f.axes[0]!.max - f.axes[0]!.min, f.id).toBeGreaterThanOrEqual(100);
      expect([..."AaĞğİış019?&"].filter((c) => !f.firstLook!.text.includes(c)), f.id).toEqual([]);
    }
    // Each has its cell's letters in one place: the first few on the list, the others in the file that comes later.
    expect(own.filter((f) => !f.cell).map((f) => f.id)).toEqual(Object.keys(ownCells));
    for (const path of [...own.flatMap((f) => (f.cell ? [f.cell.path] : [])), ...Object.values(ownCells).map((c) => c[1])]) expect(path).toMatch(/^M/);
  });

  it("are the files the site holds, under their own names and the OFL", () => {
    for (const f of own) {
      const file = catalogFile(f.files.upright.path);
      const names = Object.fromEntries(readNames(readTables(file).get("name")!).map((r) => [r.id, r.text]));
      expect(catalogSize(f.files.upright.path), f.id).toBe(f.files.upright.bytes);
      expect([names[0], names[1], names[6]], f.id).toEqual([f.copyright, f.family, `${f.family.replaceAll(" ", "")}-Regular`]);
      expect(names[13], f.id).toContain("SIL Open Font License, Version 1.1");
    }
  });

  // Browsers refuse the whole font otherwise; the list itself draws from the first look and would not show it.
  it("say that a letter's shapes overlap at its first point alone", () => {
    for (const f of own) {
      const tables = readTables(catalogFile(f.files.upright.path)), wrong: number[] = [];
      for (let g = 0; g < view(tables.get("maxp")!).getUint16(4); g++) {
        const data = glyphData(tables, g);
        if (!data?.length || view(data).getInt16(0) <= 0) continue;
        const v = view(data), contours = v.getInt16(0), points = v.getUint16(8 + contours * 2) + 1;
        let at = 10 + contours * 2;
        at += 2 + v.getUint16(at);
        for (let n = 0; n < points; n++) {
          const flag = data[at++]!;
          if (n && flag & 0x40) wrong.push(g);
          if (flag & 8) n += data[at++]!;
        }
      }
      expect(wrong, f.id).toEqual([]);
    }
  });

  it("are told from the library's", () => {
    expect(() => parseLibrary(ownFonts)).toThrow("bad files");
    expect(() => parseLibrary(libraryData, [], true)).toThrow("only Fontbend's own fonts have a first look");
    expect(parseLibrary(libraryData, whole.fonts.map((f) => f.id)).some((f) => f.own)).toBe(false);
  });
});

describe("the library", () => {
  it("holds hundreds of fonts, each with a weight to move and an outline for its cell", () => {
    expect(library.length).toBeGreaterThan(400);
    for (const f of library) {
      expect(f.axes.some((a) => a.tag === "wght"), f.id).toBe(true);
      expect(f.cell!.path.startsWith("M"), f.id).toBe(true);
      expect(f.axes.every((a) => reach(a).min <= a.min && reach(a).max >= a.max), f.id).toBe(true);
    }
  });

  it("comes from the same commit of google/fonts as the catalog, and repeats none of its fonts", () => {
    expect(libraryData.source.commit).toBe(data.source.commit);
    const sources = new Set(data.fonts.map((f) => f.files.upright.source));
    expect(libraryData.fonts.filter((f) => sources.has(f.files[0]![0] as string))).toEqual([]);
  });

  it("names a font's files by its id and SHA-256, the italic apart", () => {
    const [upright, italic] = entry.files.map((f) => (f[2] as string).slice(0, 8));
    expect(byId("work-sans").files).toMatchObject({ upright: { path: `catalog/work-sans/work-sans.${upright}.ttf` }, italic: { path: `catalog/work-sans/work-sans-italic.${italic}.ttf` } });
  });

  it("draws the weight of a font that has none from the weight it is named as", () => {
    const single = libraryData.fonts.find((f) => "weight" in f)!;
    expect(byId(single.id).axes.find((a) => a.tag === "wght")).toMatchObject({ min: 100, max: 900, default: (single as { weight?: number }).weight, synthetic: "drawn" });
  });

  it("refuses a font that breaks a rule, and says why", () => {
    expect(() => parseLibrary(withEntry({}), ids)).not.toThrow();
    expect(() => parseLibrary(withEntry({ id: "inter" }), ids)).toThrow("inter: id used twice");
    expect(() => parseLibrary(withEntry({ copyright: "Copyright 2020 A, with Reserved Font Name B" }))).toThrow("Reserved Font Name");
    expect(() => parseLibrary(withEntry({ files: [["apache/x/X.ttf", 1, Array(8).fill("00000000").join("-")]] }))).toThrow("bad files");
    expect(() => parseLibrary(withEntry({ axes: [["wght", 400, 100, 900]] }))).toThrow("bad axis");
    expect(() => parseLibrary(withEntry({ category: "other" }))).toThrow("unknown category");
    expect(() => parseLibrary({ schemaVersion: 2, fonts: [] })).toThrow("schemaVersion");
  });

  it("says where each font's letters lie in the one file of them", () => {
    const files = import.meta.glob<string>("../../public/catalog/letters.*.bin", { query: "?url&inline", import: "default", eager: true });
    const [[path, inline]] = Object.entries(files) as [[string, string]], letters = libraryLetters(libraryData);
    expect(Object.keys(files)).toHaveLength(1);
    expect(path.endsWith(letters.path)).toBe(true);
    const bytes = atob(inline.slice(inline.indexOf(",") + 1));
    expect(letters.bytes).toBe(bytes.length);
    expect(letters.of.length).toBeGreaterThan(300);
    for (const { id, from } of letters.of) expect(bytes.slice(from, from + 4), id).toBe("wOF2");
    expect(letters.of.filter(({ id }) => byId(id).script)).toEqual([]);
    expect(() => libraryLetters({ fonts: [] })).toThrow("no file of letters");
    expect(() => libraryLetters({ letters: letters.path, fonts: [{ ...entry, letters: 0 }] })).toThrow("work-sans: bad letters");
  });

  it("opens from a link as a catalog font does", () => {
    const fonts = [...catalog.fonts, ...library], font = byId("work-sans"), inter = catalog.fonts.find((f) => f.id === "inter")!;
    const link = linkText(setAxis(startEditing(font), "wght", 650));
    expect(linkFonts(link)).toEqual(["work-sans"]);
    expect(openLink(fonts, link).state.font).toBe(font);
    expect(openLink(catalog.fonts, link).opened).toMatchObject({ kind: "damaged" });
    const mixed = setMix(selectFont(startEditing(font), inter), "a", "work-sans", fonts);
    expect(linkFonts(linkText(mixed)).sort()).toEqual(["inter", "work-sans"]);
    expect(linkFonts("v=9&nonsense")).toEqual([]);
  });
});
