import { describe, expect, it, vi } from "vitest";
import { BLANK_SHA256, blankFont } from "../core/blank";
import { setDrawing, setSubset, startEditing } from "../core/editor";
import { openedFont, readFontFile } from "../core/open";
import { rectangle } from "../core/shapeEdit";
import { drawnOutline } from "../core/shapes";
import { allGlyphs, countMade, subsetLabel } from "./charcheck";

vi.mock("./faces", () => ({ glyphCount: (font: { glyphs: number }) => font.glyphs, sampleFamilies: () => "" }));
vi.mock("./drawn", () => ({ drawnSettings: () => "" }));

describe("the size of all glyphs", () => {
  it("is what the made file holds in an alphabet begun empty, where letters not drawn are left out", async () => {
    const opened = await readFontFile(blankFont() as Uint8Array<ArrayBuffer>, async (b) => b);
    if (!opened.ok) throw new Error(opened.problem.kind);
    const start = startEditing(openedFont(opened.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blank:", oflTemplate: "" }));
    const shapes = [rectangle("add", { x: 50, y: 0 }, { x: 150, y: 700 })], one = setDrawing(start, "l", { ...drawnOutline({ shapes, advance: 200 })!, shapes });
    expect(allGlyphs(one)).toBe(one.font.glyphs);
    // A file cut to fewer letters says nothing of all of them.
    countMade(setSubset(one, "basic"), 3);
    expect(allGlyphs(one)).toBe(one.font.glyphs);
    countMade(one, 13);
    expect(subsetLabel("all", allGlyphs(one))).toBe("All 13 glyphs");
    expect(allGlyphs(start)).toBe(start.font.glyphs);
  });
});
