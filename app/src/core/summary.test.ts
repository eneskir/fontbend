import { describe, expect, it } from "vitest";
import { useLang } from "../i18n";
import data from "../catalog.json";
import drawnBreaks from "../drawnBreaks.json";
import { parseCatalog, type CatalogFont } from "./catalog";
import { setAxis, setDrawing, setKern, setLeading, setMix, setTracking, setWordSpacing, startEditing } from "./editor";
import { fraunces, inter, recursive } from "./fixtures";
import { stretchFont } from "./stretch";
import { breakNotice, breakText, hasChanges, measuredLabels, settingsSummary, stemWidth, stepChange, valueList } from "./summary";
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

  it("names what one history step changed: a slider from where it was, one put back, a new font", () => {
    const a = moved(robotoFlex, { wght: 500 });
    expect(stepChange(a, setAxis(a, "wght", 700))).toBe("Weight 500 → 700");
    expect(stepChange(startEditing(robotoFlex), a)).toBe("Weight 400 → 500");
    expect(stepChange(a, startEditing(robotoFlex))).toBe("Weight: original");
    expect(stepChange(a, startEditing(interFont))).toBe("Font: Inter");
  });

  // Persona round 25.12: a letter drawn was listed as «Font: Bricolage Grotesque», as if the font had been chosen again.
  it("names the letter a history step drew, mixed in or spaced, not the font it is in", () => {
    const plain = startEditing(robotoFlex), shape = (x: number) => ({ d: `M0 0L${x} 0L${x} 700Z`, advance: 500 });
    const drawn = setDrawing(plain, "K", shape(100)), again = setDrawing(drawn, "K", shape(200));
    expect(stepChange(plain, drawn)).toBe("K: your drawing");
    expect(stepChange(drawn, again)).toBe("K: your drawing");
    expect(stepChange(again, plain)).toBe("K: original");
    expect(stepChange(drawn, startEditing(interFont))).toBe("Font: Inter");
    const one = setMix(plain, "a", "inter", fonts);
    expect(stepChange(plain, one)).not.toContain("Font:");
    expect(stepChange(one, setMix(one, "b", "inter", fonts))).not.toContain("original");
    const near = setKern(plain, "AV", -20);
    expect(stepChange(near, setKern(near, "AV", -30))).toBe("AV: -30");
    expect(stepChange(near, plain)).toBe("AV: original");
  });

  // Persona round 4, #5: "Overall 3% wider" while the Width slider said -25%.
  it("counts letters drawn by hand once there are two, but a history step still names its own", () => {
    const draw = (s: ReturnType<typeof startEditing>, letters: string) => [...letters].reduce((all, c) => setDrawing(all, c, { d: "M0 0L0 700L80 700L80 0Z", advance: 80 }), s);
    const start = startEditing(fonts.find((f) => f.id === "inter")!), one = draw(start, "f"), six = draw(start, "abcdef"), seven = draw(six, "g");
    expect(settingsSummary(one)).toBe("f: your drawing");
    expect(settingsSummary(six)).toBe("Drawn letters: 6");
    expect(settingsSummary(seven)).toBe("Drawn letters: 7");
    expect(stepChange(six, seven)).toBe("g: your drawing");
  });

  it("lists every moved slider as its card shows it, so the two never disagree", () => {
    expect(stepChange(startEditing(robotoFlex), moved(robotoFlex, { wght: 700, wdth: 75 }))).toBe("Weight 400 → 700, Width 100% → 75%");
  });

  // Persona round 4, #3: Serifs moved and the line of changes said nothing of it.
  it("names Serifs and Softness when they move", () => {
    expect(stepChange(startEditing(interFont), moved(interFont, { SERF: 60 }))).toBe("Serifs 0 → 60");
    expect(stepChange(startEditing(interFont), moved(interFont, { SOFT: 40, wght: 300 }))).toBe("Weight 400 → 300, Softness 0 → 40");
  });

  it("shows Slant leaning right as positive, as its slider does", () => {
    expect(stepChange(startEditing(robotoFlex), moved(robotoFlex, { slnt: -5 }))).toBe("Slant 0° → 5°");
    expect(valueList(robotoFlex, { slnt: -5, wdth: 75, YTUC: 700 })).toEqual(["Width 75%", "Slant 5°", "Uppercase height 700"]);
  });

  it("puts the big sliders first, then the font's own axes in the font's order", () => {
    expect(stepChange(startEditing(robotoFlex), moved(robotoFlex, { YTUC: 700, opsz: 20, wght: 700 }))).toBe("Weight 400 → 700, Optical size 14 → 20, Uppercase height 712 → 700");
  });

  it("names the dots, spacing and line height, which are not the font's axes, and says nothing when only the dots box moved", () => {
    const s = setLeading(setWordSpacing(setTracking(moved(interFont, { wght: 700, DOTG: 150, DOTZ: 160 }), 40), -60), 150, 121);
    expect(stepChange(startEditing(interFont), s)).toBe("Weight 400 → 700, Dot height 0 → 150, Dot size 100% → 160%, Letter spacing 0 → 40, Word spacing 0 → -60, Line height 150%");
    expect(hasChanges(startEditing(interFont))).toBe(false);
    expect(hasChanges(moved(interFont, { DOTP: 0 }))).toBe(false);
    expect(hasChanges(setTracking(startEditing(interFont), -20))).toBe(true);
    expect(hasChanges(setWordSpacing(startEditing(interFont), 20))).toBe(true);
  });

  it("says it in Turkish as the Turkish cards do: percent sign first", () => {
    useLang("tr");
    try {
      expect(stepChange(startEditing(robotoFlex), moved(robotoFlex, { wght: 700, wdth: 75 }))).toBe("Kalınlık 400 → 700, Genişlik %100 → %75");
    } finally { useLang("en"); }
  });
});

describe("settings summary", () => {
  const robotoFlex = fonts.find((f) => f.id === "roboto-flex")!;
  const interFont = fonts.find((f) => f.id === "inter")!;
  const moved = (font: CatalogFont, values: Record<string, number>) =>
    Object.entries(values).reduce((s, [tag, v]) => setAxis(s, tag, v), startEditing(font));

  // Persona round 4, #11: two Roboto Flex entries looked the same in My fonts.
  it("tells two entries of one font apart by where their sliders stand", () => {
    expect(settingsSummary(moved(robotoFlex, { wght: 700, wdth: 75 }))).toBe("Weight 700, Width 75%");
    expect(settingsSummary(moved(robotoFlex, { wght: 300, wdth: 120 }))).toBe("Weight 300, Width 120%");
  });

  it("names and orders the axes as the line above the sample does", () => {
    expect(settingsSummary(moved(interFont, { SOFT: 40, wght: 300 }))).toBe("Weight 300, Softness 40");
    expect(settingsSummary(moved(robotoFlex, { slnt: -5 }))).toBe("Slant 5°");
  });

  it("shows two axes and counts the rest", () => {
    expect(settingsSummary(moved(robotoFlex, { YTUC: 700, opsz: 20, wght: 700 }))).toBe("Weight 700, Optical size 20, +1");
    expect(settingsSummary(moved(robotoFlex, { YTUC: 700, opsz: 20, wght: 700, wdth: 75, slnt: -5 }))).toBe("Weight 700, Width 75%, +3");
  });

  it("is empty for a font as designed", () => {
    expect(settingsSummary(startEditing(robotoFlex))).toBe("");
  });

  it("says it in Turkish as the Turkish cards do", () => {
    useLang("tr");
    try {
      expect(settingsSummary(moved(robotoFlex, { wght: 700, wdth: 75 }))).toBe("Kalınlık 700, Genişlik %75");
    } finally { useLang("en"); }
  });
});

describe("break notice", () => {
  const all = parseCatalog(data, drawnBreaks).fonts;
  const at = (id: string, values: Record<string, number>) => {
    const font = all.find((f) => f.id === id)!;
    return Object.entries(values).reduce((s, [tag, v]) => setAxis(s, tag, v), startEditing(font));
  };
  const text = (id: string, values: Record<string, number>) => { const n = breakNotice(at(id, values)); return n && breakText(n); };

  it("names the letters that break, the first eight and how many more", () => {
    expect(text("roboto-flex", { XOPQ: -7 })).toBe("Letters break below 1: I K R i l x İ ı and 2 more.");
    expect(text("roboto-flex", { YOPQ: 2 })).toBe("Letters break below 4: Q.");
  });

  it("says when none of the letters it names breaks", () => {
    expect(text("literata", { SERF: -86 })).toBe("Some characters break below -85. A-\u2060Z and 0-9 hold.");
    expect(text("inter", { wght: 15 })).toBe("Some characters break below 20. A-\u2060Z and 0-9 hold.");
  });

  it("speaks of one axis at a time: once the first holds, the next one that breaks", () => {
    const both = at("roboto-flex", { XOPQ: -7, YOPQ: 2 });
    const first = breakNotice(both)!;
    const fixed = setAxis(both, first.tag, first.holds);
    const next = breakNotice(fixed)!;
    expect([first.tag, next.tag].sort()).toEqual(["XOPQ", "YOPQ"]);
    expect(breakNotice(setAxis(fixed, next.tag, next.holds))).toBeNull();
  });

  it("says nothing until a value passes its break point", () => {
    expect(breakNotice(at("roboto-flex", { XOPQ: 1 }))).toBeNull();
    expect(breakNotice(at("literata", { SERF: -85 }))).toBeNull();
  });

  it("names a value that holds for every axis side in the catalog: going there leaves no letter broken", () => {
    let sides = 0;
    for (const font of all) for (const axis of font.axes) for (const point of [axis.breaksBelow, axis.breaksAbove]) {
      if (point === undefined) continue;
      sides++;
      const past = point < axis.default ? point - 0.5 : point + 0.5;
      const notice = breakNotice(setAxis(startEditing(font), axis.tag, past))!;
      expect(notice.tag).toBe(axis.tag);
      expect(breakNotice(setAxis(startEditing(font), axis.tag, notice.holds))).toBeNull();
    }
    expect(sides).toBeGreaterThan(20);
  });

  it("says which way the letters break: below a value under the original, above one over it", () => {
    const seen = new Set<string>();
    for (const font of all) for (const axis of font.axes) for (const point of [axis.breaksBelow, axis.breaksAbove]) {
      if (point === undefined) continue;
      const below = point < axis.default;
      const notice = breakNotice(setAxis(startEditing(font), axis.tag, below ? point - 0.5 : point + 0.5))!;
      const said = breakText(notice);
      expect(said, `${font.id} ${axis.tag}`).toMatch(below ? / below / : / above /);
      seen.add(below ? "below" : "above");
    }
    expect([...seen].sort()).toEqual(["above", "below"]);
  });

  it("says it in Turkish", () => {
    useLang("tr");
    try {
      expect(text("roboto-flex", { XOPQ: -7 })).toBe("1 değerinin altında harfler bozuluyor: I K R i l x İ ı ve 2 harf daha.");
      expect(text("roboto-flex", { YOPQ: 2 })).toBe("4 değerinin altında harfler bozuluyor: Q.");
      expect(text("literata", { SERF: -86 })).toBe("-85 değerinin altında bazı karakterler bozuluyor. A-\u2060Z ve 0-9 sağlam.");
    } finally { useLang("en"); }
  });
});

describe("measured labels", () => {
  it("gives the line's length and the strokes the way the design does", () => {
    expect(measuredLabels(1.03, 1.6)).toEqual(["Line length +3%", "Strokes 1.6× thicker"]);
    expect(measuredLabels(0.95, 0.6)).toEqual(["Line length -5%", "Strokes 40% thinner"]);
  });

  it("leaves out a part too small to see", () => {
    expect(measuredLabels(1.004, 1.02)).toEqual([]);
    expect(measuredLabels(1.12, 1.02)).toEqual(["Line length +12%"]);
  });

  it("never calls strokes 100% thinner while they are drawn, nor names them before they are measured", () => {
    expect(measuredLabels(0.82, 0.003)).toEqual(["Line length -18%", "Strokes 99% thinner"]);
    expect(measuredLabels(0.9, null)).toEqual(["Line length -10%"]);
  });

  it("says it in Turkish as the Turkish design does: decimal comma, percent sign first", () => {
    useLang("tr");
    try {
      expect(measuredLabels(1.03, 1.6)).toEqual(["Satır uzunluğu +%3", "Çizgiler 1,6 kat kalın"]);
      expect(measuredLabels(1.004, 0.6)).toEqual(["Çizgiler %40 ince"]);
    } finally { useLang("en"); }
  });
});
