import { describe, expect, it } from "vitest";
import { canFix, examine } from "./doctor";
import { evenFont } from "./evenPairs";
import { fillFont } from "./fill";
import { catalogFiles, inter, only } from "./fixtures";
import { hasPairs } from "./kern";
import { readTables, view, writeFont } from "./sfnt";
import { applySpacing } from "./spacing";

const changed = (font: Uint8Array, change: (tables: Map<string, Uint8Array>) => void) => {
  const tables = new Map([...readTables(font)].map(([tag, t]) => [tag, t.slice()]));
  change(tables);
  return writeFont(font, tables);
};
const kinds = (font: Uint8Array) => examine(font).map((f) => f.kind).join();

describe("the font check", () => {
  it("finds nothing wrong with a font that is well made", () => {
    expect(examine(inter)).toEqual([]);
  });

  it("names the letters a font lacks and the languages that need them, and none once they are built", () => {
    const bare = only(inter, (c) => c < 0x7f || (c >= 0xa0 && c < 0x100)), [found] = examine(bare);
    expect(found?.kind === "letters" && [found.languages, found.missing.includes("ğ"), found.never]).toEqual([["Czech", "French", "German", "Polish", "Turkish"], true, ["Œ", "œ", "ẞ"]]);
    const after = examine(fillFont(bare));
    expect(after.map((f) => canFix(f))).toEqual([false]);
  });

  it("finds pairs without spacing, and none once they are evened out", () => {
    const bare = changed(inter, (t) => { t.delete("GPOS"); t.delete("kern"); });
    expect(kinds(bare)).toBe("pairs");
    expect(kinds(evenFont(bare))).toBe("");
  });

  it("finds no pairs to even out where a font has figures and no letters", () => {
    expect(kinds(changed(only(inter, (c) => c === 0x20 || (c >= 0x30 && c < 0x3a)), (t) => { t.delete("GPOS"); t.delete("kern"); }))).not.toContain("pairs");
  });

  it("finds text off the middle of a line and lines that differ by system, and neither once they are evened", () => {
    const low = changed(inter, (t) => { const h = view(t.get("hhea")!); h.setInt16(4, h.getInt16(4) + 400); view(t.get("OS/2")!).setUint16(62, view(t.get("OS/2")!).getUint16(62) & ~0x80); });
    expect(examine(low)).toEqual([{ kind: "lines", off: 10, mac: 141, windows: expect.any(Number) as number }]);
    expect(kinds(changed(low, (t) => applySpacing(t, 0, null, true)))).toBe("");
  });

  it("tells of a font no document may carry, which is the maker's to change", () => {
    const [found] = examine(changed(inter, (t) => view(t.get("OS/2")!).setUint16(8, 2)));
    expect(found).toEqual({ kind: "embed" });
    expect(canFix(found!)).toBe(false);
  });

  it("asks nothing of a font of symbols about languages", () => {
    const found = examine(only(inter, (c) => c === 0x20 || (c >= 0x2190 && c < 0x2200)));
    expect(found.flatMap((f) => (f.kind === "letters" ? f.languages : []))).toEqual([]);
  });

  it("reads every catalog font", () => {
    for (const [name, font] of catalogFiles) {
      const said = examine(font).map((f) => f.kind);
      expect(said, name).not.toContain("embed");
      // Letters on tiles stand as far apart in every pair, so evening them out finds none to move.
      if (said.includes("pairs")) expect(hasPairs(evenFont(font)), name).toBe(false);
    }
  });
});
