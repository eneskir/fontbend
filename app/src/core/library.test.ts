/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import drawnBreaks from "../drawnBreaks.json";
import libraryData from "../library.json";
import { parseCatalog } from "./catalog";
import { selectFont, setAxis, setMix, startEditing } from "./editor";
import { libraryLetters, parseLibrary } from "./library";
import { linkFonts, linkText, openLink } from "./link";
import { reach } from "./axis";

const catalog = parseCatalog(data, drawnBreaks), ids = catalog.fonts.map((f) => f.id);
const library = parseLibrary(libraryData, ids), byId = (id: string) => library.find((f) => f.id === id)!;
const entry = libraryData.fonts.find((f) => f.id === "work-sans")!;
const withEntry = (change: object) => ({ schemaVersion: 1, fonts: [{ ...entry, ...change }] });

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
