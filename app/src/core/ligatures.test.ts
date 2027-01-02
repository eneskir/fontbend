import { describe, expect, it } from "vitest";
import { blankFont } from "./blank";
import { charOfFile, composed, drawable, drawingsText, drawLetters, readDrawings, type Drawings } from "./draw";
import { catalogFiles, shaper } from "./fixtures";
import { lettersOf } from "./letters";
import { joins, keyText, readKey } from "./ligatures";
import { readShapes, shapesText } from "./shapes";
import { readTables } from "./sfnt";

const bar = (advance: number) => ({ d: `M0 0L0 700L${advance - 20} 700L${advance - 20} 0L0 0Z`, advance });
const width = (row: string) => row.split(" ").map((g) => Number(/@(-?[0-9]+)/.exec(g)![1]));

describe("letters that join", () => {
  it("show a redrawn f in fi unless I draw fi too", async () => {
    const font = catalogFiles.find(([name]) => name.startsWith("nunito."))![1];
    const f = bar(1200), plain = await shaper(drawLetters(font, { f }));
    expect(width(plain("fi", "en"))).toEqual([1200, ...width(plain("i", "en"))]);
    const custom = await shaper(drawLetters(font, { f, fi: bar(810) }));
    expect(width(custom("fi", "en"))).toEqual([810]);
  });

  it("are two to four characters", () => {
    expect(["fi", "ffi", "Th", "ffft", "f", "fffff", "f i", "", "f\u{E000}"].map(joins)).toEqual([true, true, true, true, false, false, false, false, false]);
    expect(["fi", "a", "\u{E000}", " "].map(drawable)).toEqual([true, true, true, false]);
    expect(["66-69", "e000", "66--69", "110000", "1-2-3-4-5"].map(readKey)).toEqual(["fi", "\u{E000}", "", "", ""]);
    expect(keyText("fi")).toBe("66-69");
  });

  it("name an SVG file", () => {
    expect(["f_i.svg", "f_f_i.svg", "a.svg", "_.svg", "fi.svg", "f_.svg"].map(charOfFile)).toEqual(["fi", "ffi", "a", "_", "", ""]);
    // As a Mac can write the names, each mark behind its letter.
    expect(["ş.svg", "Ç.svg", "ế.svg", "ş_i.svg"].map((name) => charOfFile(name.normalize("NFD")))).toEqual(["ş", "Ç", "ế", "şi"]);
    expect(["U+2126.svg", "\u2126.svg"].map(charOfFile)).toEqual(["\u2126", "\u2126"]);
  });

  it("are typed or pasted with each accent in its letter", () => {
    expect(["Şa", "aş", "ế", "i\u0307x"].map((text) => composed(text.normalize("NFD")))).toEqual(["Şa", "aş", "ế", "i\u0307x"]);
    expect(composed("a\ufe00\u2126")).toBe("a\ufe00\u2126");
  });

  it("stay in links and saved shapes", () => {
    const own: Drawings = { fi: bar(500), f: bar(300), ff: bar(600) };
    expect(drawingsText(own).split("|").map((p) => p.split(".")[0])).toEqual(["66", "66-66", "66-69"]);
    expect(readDrawings(drawingsText(own))).toEqual(own);
    const shapes = [{ ink: "add" as const, nodes: [{ x: 0, y: 0 }, { x: 0, y: 700 }, { x: 90, y: 700 }] }];
    expect(readShapes(shapesText({ fi: { shapes } })).get("fi")).toEqual(shapes);
  });

  it("take the place of their letters in the empty alphabet, the longest first", async () => {
    const font = drawLetters(blankFont(), { f: bar(300), i: bar(200), fi: bar(510), ff: bar(620), ffi: bar(830) }), shape = await shaper(font);
    expect(["fi", "ff", "ffi", "if", "fif"].map((w) => width(shape(w, "en")))).toEqual([[510], [620], [830], [200, 300], [510, 300]]);
  });

  it("join letters the font only has as drawings, and wait for one it lacks", async () => {
    const shape = await shaper(drawLetters(blankFont(), { "→": bar(700), "→f": bar(900), "f\u2603": bar(400) }));
    expect(width(shape("→f", "en"))).toEqual([900]);
  });

  it.each(catalogFiles.map(([name, font]) => [name.split(".")[0]!, font] as const))("show in %s, whatever it joins itself", async (_, font) => {
    const em = 1000, drawn = { fi: bar(777), ffi: bar(888), st: bar(666) }, shape = await shaper(drawLetters(font, drawn));
    const unit = (n: number) => Math.round((n * upem(font)) / em);
    for (const [word, w] of [["fi", 777], ["ffi", 888], ["st", 666]] as const) expect([word, width(shape(word, "en"))]).toEqual([word, [unit(w)]]);
    expect(lettersOf(drawLetters(font, drawn))("fi", {})!.advance).toBeCloseTo(777, 0);
  });

  it.each(catalogFiles.map(([name, font]) => [name.split(".")[0]!, font] as const))("leave every other word of %s as it was", async (_, font) => {
    const before = await shaper(font), after = await shaper(drawLetters(font, { "§¶": bar(500) }));
    for (const lang of ["en", "tr"]) for (const word of ["Office fjord 1/2 waffle", "İstanbul’da ığdır fıçı", "THE Quick (brown) -> fox != 0x10", "affable efforts, first 12:30", "Þingvellir L·L Ŀl"]) expect(after(word, lang)).toBe(before(word, lang));
  });
});

const upem = (font: Uint8Array) => { const h = readTables(font).get("head")!; return new DataView(h.buffer, h.byteOffset).getUint16(18); };
