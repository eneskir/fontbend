import { describe, expect, it } from "vitest";
import { drawable, charName, drawingsText, drawLetters, readDrawings } from "./draw";
import { catalogFiles, shaper } from "./fixtures";
import { joins } from "./ligatures";
import { keepOptions, letterOptions } from "./options";
import { readTables, view, writeFont } from "./sfnt";
import { SHAPES_MAX, variantKey, variantOf } from "./variants";

const bar = (advance: number) => ({ d: `M0 0L0 700L${advance - 20} 700L${advance - 20} 0L0 0Z`, advance });
const width = (row: string) => row.split(" ").map((g) => Number(/@(-?[0-9]+)/.exec(g)![1]));

describe("a letter's other shapes", () => {
  it("are named after their letter and set", () => {
    const first = variantKey("a", 1);
    expect(variantOf(first)).toEqual({ char: "a", set: 1 });
    expect([first, variantKey("a", SHAPES_MAX), "a", "fi", variantKey("a", SHAPES_MAX + 1), variantKey(" ", 1)].map((k) => variantOf(k) !== null)).toEqual([true, true, false, false, false, false]);
    expect([joins(first), drawable(first), charName(first)]).toEqual([false, true, "a (1)"]);
    const own = { a: bar(400), [first]: bar(500) };
    expect(readDrawings(drawingsText(own))).toEqual(own);
  });

  it.each(catalogFiles.map(([name, font]) => [name.split(".")[0]!, font] as const))("make sets in %s beside its own, and take the letter's place where one is on", async (_, font) => {
    const has = letterOptions(font).map((o) => o.tag), made = drawLetters(font, { [variantKey("a", 1)]: bar(777), [variantKey("g", 1)]: bar(666), [variantKey("a", 2)]: bar(555) });
    const sets = letterOptions(made).filter((o) => !has.includes(o.tag)), em = view(readTables(font).get("head")!).getUint16(18), unit = (n: number) => Math.round((n * em) / 1000);
    expect(sets.map((o) => o.chars.filter((c) => c < 128).map((c) => String.fromCodePoint(c)).join(""))).toEqual(["ag", "a"]);
    // Off, nothing changes; on, as the download keeps it on, the other shape shows.
    const before = await shaper(font), off = await shaper(made), tables = new Map(readTables(made));
    for (const word of ["agate", "Office 12"]) expect(off(word, "en")).toBe(before(word, "en"));
    const kept = keepOptions(tables.get("GSUB")!, [sets[0]!.tag]);
    expect(kept).not.toBeNull();
    tables.set("GSUB", kept!);
    const on = await shaper(writeFont(made, tables));
    expect([width(on("a", "en")), width(on("g", "en"))]).toEqual([[unit(777)], [unit(666)]]);
  });

  it("all have a switch in a font with many sets of its own", () => {
    const font = catalogFiles.find(([n]) => n.startsWith("recursive."))![1], has = letterOptions(font).length;
    const made = drawLetters(font, Object.fromEntries(Array.from({ length: SHAPES_MAX }, (_, i) => [variantKey("a", i + 1), bar(400 + i * 10)])));
    expect(letterOptions(made).length - has).toBe(SHAPES_MAX);
  });
});
