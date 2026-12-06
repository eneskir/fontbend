import { describe, expect, it } from "vitest";
import { useLang } from "../i18n";
import data from "../catalog.json";
import { parseCatalog, type CatalogFont } from "./catalog";
import { setAxis, startEditing } from "./editor";
import { fraunces, inter, recursive } from "./fixtures";
import { stretchFont } from "./stretch";
import { changeList, measuredLabels, stemWidth } from "./summary";
import { variableGlyph } from "./variation";

const H = 0x48;
const fonts = parseCatalog(data).fonts;
const stem = (font: Uint8Array, values: Record<string, number>) => stemWidth(variableGlyph(font, H)!(values))!;

describe("stem of H", () => {
  // Expected widths: fontTools instancer at the same location, scanned the same way (a quarter up the glyph).
  it("follows the font's variations as fontTools instances them", () => {
    expect(stem(fraunces, { opsz: 144, WONK: 1 })).toBeCloseTo(428, 0);
    expect(stem(fraunces, { wght: 100 })).toBeCloseTo(80, 0);
    expect(stem(fraunces, { wght: 500, opsz: 72, SOFT: 50 })).toBeCloseTo(258.47, 0);
    expect(stem(inter, { wght: 700, opsz: 32 })).toBeCloseTo(307.43, 0);
    expect(stem(recursive, { wght: 1000, CASL: 1, MONO: 1 })).toBeCloseTo(225, 0);
  });

  it("goes on past the range in the stretched font, on the line from the default through the end", () => {
    // fontTools: default + 1.1875 × (wght 100 − default), the line at wght -50, opsz 144.
    expect(Math.abs(stem(stretchFont(fraunces).bytes, { wght: -50, opsz: 144 }) - 11.38)).toBeLessThan(1.5);
  });
});

describe("what changed", () => {
  const robotoFlex = fonts.find((f) => f.id === "roboto-flex")!;
  const interFont = fonts.find((f) => f.id === "inter")!;
  const moved = (font: CatalogFont, values: Record<string, number>) =>
    Object.entries(values).reduce((s, [tag, v]) => setAxis(s, tag, v), startEditing(font));

  // Persona round 4, #5: "Overall 3% wider" while the Width slider said -25%.
  it("lists every moved slider as its card shows it, so the two never disagree", () => {
    expect(changeList(moved(robotoFlex, { wght: 700, wdth: 75 }))).toBe("Weight 400 → 700, Width 100% → 75%.");
  });

  // Persona round 4, #3: Serifs moved and the sentence said nothing of it.
  it("names Serifs and Softness when they move", () => {
    expect(changeList(moved(interFont, { SERF: 60 }))).toBe("Serifs 0 → 60.");
    expect(changeList(moved(interFont, { SOFT: 40, wght: 300 }))).toBe("Weight 400 → 300, Softness 0 → 40.");
  });

  it("shows Slant leaning right as positive, as its slider does", () => {
    expect(changeList(moved(robotoFlex, { slnt: -5 }))).toBe("Slant 0° → 5°.");
  });

  it("puts the big sliders first, then the font's own axes in the font's order", () => {
    expect(changeList(moved(robotoFlex, { YTUC: 700, opsz: 20, wght: 700 }))).toBe("Weight 400 → 700, Optical size 14 → 20, YTUC 712 → 700.");
  });

  it("says it in Turkish as the Turkish cards do: percent sign first", () => {
    useLang("tr");
    try {
      expect(changeList(moved(robotoFlex, { wght: 700, wdth: 75 }))).toBe("Kalınlık 400 → 700, Genişlik %100 → %75.");
    } finally { useLang("en"); }
  });
});

describe("measured labels", () => {
  it("gives the line's length and the strokes the way the design does", () => {
    expect(measuredLabels(1.03, 1.6)).toEqual(["Line +3%", "Strokes 1.6×"]);
    expect(measuredLabels(0.95, 0.6)).toEqual(["Line -5%", "Strokes -40%"]);
  });

  it("leaves out a part too small to see", () => {
    expect(measuredLabels(1.004, 1.02)).toEqual([]);
    expect(measuredLabels(1.12, 1.02)).toEqual(["Line +12%"]);
  });

  it("never calls strokes 100% thinner while they are drawn, nor names them before they are measured", () => {
    expect(measuredLabels(0.82, 0.003)).toEqual(["Line -18%", "Strokes -99%"]);
    expect(measuredLabels(0.9, null)).toEqual(["Line -10%"]);
  });

  it("says it in Turkish as the Turkish design does: decimal comma, percent sign first", () => {
    useLang("tr");
    try {
      expect(measuredLabels(1.03, 1.6)).toEqual(["Satır +%3", "Çizgi 1,6 kat"]);
      expect(measuredLabels(1.004, 0.6)).toEqual(["Çizgi -%40"]);
    } finally { useLang("en"); }
  });
});
