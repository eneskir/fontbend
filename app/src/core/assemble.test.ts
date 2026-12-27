import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { assemble, donorFile, inPlace } from "./assemble";
import { blankFont, BLANK_SHA256 } from "./blank";
import { parseCatalog, type CatalogFont, type FontFile } from "./catalog";
import { glyphMap } from "./cmap";
import { setDrawing, setKern, setKit, setMix, setOneWidth, setPairing, setTweak, startEditing, type EditorState } from "./editor";
import { catalogFiles } from "./fixtures";
import { glyphPath } from "./glyphPath";
import { KITS } from "./kit";
import { openedFont, readFontFile } from "./open";
import { seedVariable } from "./seed";
import { advances } from "./otf";
import { readTables } from "./sfnt";
import { kernRows } from "./ufo";

const fonts = parseCatalog(data).fonts, font = (id: string) => fonts.find((f) => f.id === id)!;
const fileOf = (path: string) => catalogFiles.find(([name]) => path.endsWith(`/${name}`))![1];
const read = async (file: FontFile) => (file.path === "blank:" ? seedVariable(blankFont()) : fileOf(file.path));
const made = async (state: EditorState) => {
  const t = readTables(await assemble(state.font, inPlace(read, fonts))), map = glyphMap(t.get("cmap")!), wide = advances(t);
  return { path: (c: string) => glyphPath(t, map.get(c.codePointAt(0)!)!), advance: (c: string) => wide[map.get(c.codePointAt(0)!)!]!, has: (c: string) => map.has(c.codePointAt(0)!), t };
};
const BOX = { d: "M50 0L50 700L450 700L450 0Z", advance: 500 };

describe("a font put together without a page", () => {
  it("holds the donor's letter and the user's drawing beside the base font's own", async () => {
    const start = startEditing(font("fraunces")), plain = readTables(await read(start.font.files.upright)), map = glyphMap(plain.get("cmap")!);
    const f = await made(setDrawing(setMix(start, "g", "inter", fonts), "b", BOX));
    expect(f.path("a")).toBe(glyphPath(plain, map.get(97)!));
    expect(f.path("g")).not.toBe(glyphPath(plain, map.get(103)!));
    expect(f.path("b").match(/[MLQ]/g)).toEqual(["M", "L", "L", "L", "L"]);
  });

  it("makes an alphabet from its numbers, with pairs of its own and the user's on top", async () => {
    const file = blankFont(), opened = await readFontFile(file as Uint8Array<ArrayBuffer>, async (b) => b);
    if (!opened.ok) throw new Error("the blank alphabet did not open");
    const start = startEditing(openedFont(opened.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blank:", oflTemplate: "" }));
    const f = await made(setKern(setKit(start, KITS.narrow), "AV", -40));
    expect([..."AaĞğİı7&"].every((c) => f.has(c) && f.path(c))).toBe(true);
    expect(f.t.has("GPOS")).toBe(true);
    expect((await made(setKit(start, KITS.heavy))).advance("n")).not.toBe(f.advance("n"));

    // Two letters drawn by hand stand as they were drawn, or evenly where that is asked for.
    const tight = { d: "M0 0L0 700L80 700L80 0Z", advance: 80 }, drawn = setDrawing(setDrawing(setKit(start, KITS.narrow), "A", tight), "V", tight);
    const room = async (s: EditorState) => { const a = await made(s), gid = (c: string) => glyphMap(a.t.get("cmap")!).get(c.codePointAt(0)!)!; return kernRows(a.t.get("GPOS"), advances(a.t).length).get(gid("A"))?.[gid("V")] ?? 0; };
    expect([await room(drawn), await room(setPairing(drawn, { even: true })) > 0]).toEqual([0, true]);
  });

  it("gives a drawn alphabet's accented letters what their letter was given", async () => {
    const opened = await readFontFile(blankFont() as Uint8Array<ArrayBuffer>, async (b) => b);
    if (!opened.ok) throw new Error("the blank alphabet did not open");
    const start = setKit(startEditing(openedFont(opened.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blank:", oflTemplate: "" })), KITS.heavy), plain = { size: 100, width: 100, up: 0, left: 0, right: 0 };
    const before = await made(start), f = await made(setTweak(setTweak(start, "C", { ...plain, right: 40 }), "é", { ...plain, right: 60 }));
    expect([..."CÇĆEeé"].map((c) => f.advance(c) - before.advance(c))).toEqual([40, 40, 40, 0, 0, 60]);
    // One changed by itself keeps its own.
    const both = await made(setTweak(setTweak(start, "C", { ...plain, right: 40 }), "Ç", { ...plain, right: 10 }));
    expect([..."CÇĆ"].map((c) => both.advance(c) - before.advance(c))).toEqual([40, 10, 40]);
  });

  it("sets every letter in one width", async () => {
    const f = await made(setOneWidth(startEditing(font("inter")), true));
    expect(new Set([..."iWm.8"].map(f.advance)).size).toBe(1);
  });

  it("says which font it lacks when a letter comes from one that isn't there", async () => {
    const state = setMix(startEditing(font("inter")), "g", "fraunces", fonts);
    await expect(assemble(state.font, inPlace(read, fonts.filter((f) => f.id !== "fraunces")))).rejects.toThrow("fraunces");
  });
});

describe("the file letters come from", () => {
  const slanted = (f: CatalogFont) => f.files.italic;
  it("is a font's italic for an italic, where it has one", () => {
    const both = fonts.find(slanted)!, one = fonts.find((f) => !slanted(f))!;
    expect(donorFile(fonts, both.id, true).path).toBe(both.files.italic!.path);
    expect(donorFile(fonts, both.id).path).toBe(both.files.upright.path);
    expect(donorFile(fonts, one.id, true).path).toBe(one.files.upright.path);
  });
});
