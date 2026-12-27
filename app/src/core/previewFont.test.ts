import { describe, expect, it } from "vitest";
import { drawnTags } from "./axis";
import { parseCatalog } from "./catalog";
import { catalogFiles } from "./fixtures";
import { previewFont } from "./previewFont";
import { readTables, tagAt, view } from "./sfnt";
import data from "../catalog.json";

const fonts = parseCatalog(data).fonts;

/** Each axis of a font as "tag min..max". */
function fvarAxes(font: Uint8Array): string[] {
  const fvar = readTables(font).get("fvar")!, v = view(fvar);
  const first = v.getUint16(4), size = v.getUint16(10);
  return Array.from({ length: v.getUint16(8) }, (_, i) => {
    const at = first + i * size, fixed = (o: number) => Math.round((v.getInt32(at + o) / 65536) * 100) / 100;
    return `${tagAt(fvar, at)} ${fixed(4)}..${fixed(12)}`;
  });
}

describe("preview font", () => {
  // Instrument Sans: its own width (75 to 100) and weight (400 to 700), each stretched by half its span, and an added
  // Slant; small, so drawing takes a fraction of a second.
  const font = fonts.find((f) => f.id === "instrument-sans")!;
  const shipped = catalogFiles.find(([name]) => name.startsWith("instrument-sans."))![1];

  it("stretches the font's own axes and adds the Slant it lacks and the letter-dot axes, without Serifs and Softness until they are asked for", () => {
    expect(fvarAxes(previewFont(shipped, font.axes, font.category, []))).toEqual(["wdth 62.5..112.5", "wght 250..850", "DOTP 0..1", "DOTG -100..200", "DOTZ 50..200", "DOTS 0..100", "slnt -18..6"]);
  });

  it("draws Serifs and Softness at their own ends, before the rest stretch", () => {
    expect(fvarAxes(previewFont(shipped, font.axes, font.category, drawnTags(font.axes)))).toEqual(["wdth 62.5..112.5", "wght 250..850", "SERF -100..100", "SOFT 0..100", "YTUC 75..130", "YTLC 75..120", "YTAS 88..130", "YTDE 60..150", "DOTP 0..1", "DOTG -100..200", "DOTZ 50..200", "DOTS 0..100", "slnt -18..6"]);
  });
});
