/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { madeNames } from "./download";
import { loadInstancer } from "./harfbuzz";
import data from "../catalog.json";
import { catalogFiles, shaper } from "./fixtures";
import { keepOptions, letterOptions } from "./options";
import { readTables, writeFont } from "./sfnt";

const LINES = [
  "Sphinx of black quartz, judge my vow. The five boxing wizards jump quickly; fluffy affix office!",
  "Pijamalı hasta yağız şoföre çabucak güvendi. İstanbul’da ılık bir öğle, ÇĞİÖŞÜ çğıöşü",
  "0123456789 10:30 #1 (a) [b] {c} “q” ‘s’ – … @ & % € $ £ fi fl ff ffi ffl ft st Th",
  "Съешь же ещё этих мягких французских булок, да выпей чаю. Åçðßłøžő ÆŒæœ",
];
const file = (prefix: string) => catalogFiles.find(([n]) => n.startsWith(`${prefix}.`))![1];

describe("letterOptions", () => {
  it("lists a font's options with the names it gives them and the letters they change", () => {
    const inter = letterOptions(file("inter"));
    expect(inter.find((o) => o.tag === "cv11")).toMatchObject({ name: "Single-story a" });
    expect(inter.find((o) => o.tag === "cv11")!.chars).toContain(0x61);
    expect(inter.find((o) => o.tag === "zero")!.chars).toContain(0x30);
    expect(letterOptions(file("recursive")).find((o) => o.tag === "ss02")).toMatchObject({ name: "Single-story ‘g’" });
    // A set without a name still lists its letters.
    expect(letterOptions(file("fraunces")).find((o) => o.tag === "ss01")).toMatchObject({ name: null });
    expect(letterOptions(file("roboto-flex"))).toEqual([]);
  });
});

describe("keepOptions", () => {
  it.each(catalogFiles.filter(([, f]) => letterOptions(f).length))("%s draws each option by default as the feature draws it", async (_, font) => {
    const before = await shaper(font);
    const options = letterOptions(font).map((o) => o.tag);
    // Each alone, and all together.
    for (const chosen of [...options.map((o) => [o]), options]) {
      const tables = new Map(readTables(font));
      tables.set("GSUB", keepOptions(tables.get("GSUB")!, chosen)!);
      const after = await shaper(writeFont(font, tables));
      for (const lang of ["en", "tr"]) for (const line of LINES) {
        expect(after(line, lang, []), `${chosen.join()} ${lang}`).toBe(before(line, lang, chosen));
      }
    }
  });

  it("leaves a font without the options alone", () => {
    const tables = readTables(file("roboto-flex"));
    expect(keepOptions(tables.get("GSUB")!, ["ss01"])).toBeNull();
  });
});

describe("a downloaded font with letter options", () => {
  it("draws them by default and names them", async () => {
    const inter = parseCatalog(data).fonts.find((f) => f.id === "inter")!;
    const make = fontMaker(await loadInstancer(await initWasm({})), { original: file("inter"), category: inter.category, axes: inter.axes });
    const names = madeNames(inter, "", inter.axes, { wght: 700 }, { options: ["cv11", "ss03"] });
    expect(names.code).toBe("wght700 cv11 ss03");
    const plain = await shaper(make({ wght: 700 }, names).bytes), kept = await shaper(make({ wght: 700 }, names, "all", { options: ["cv11", "ss03"] }).bytes);
    for (const line of LINES) expect(kept(line, "en", [])).toBe(plain(line, "en", ["cv11", "ss03"]));
    expect(kept("a", "en", [])).not.toBe(plain("a", "en", []));
  });
});
