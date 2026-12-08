import { describe, expect, it } from "vitest";
import { parseCatalog } from "./catalog";
import data from "../catalog.json";
import drawnBreaks from "../drawnBreaks.json";

const first = data.fonts[0]!;
const withFont = (change: Record<string, unknown>) => ({ ...data, fonts: [{ ...first, ...change }] });

describe("catalog.json", () => {
  it("passes every rule", () => {
    expect(parseCatalog(data).fonts).toHaveLength(20);
  });

  it("refuses a font with a Reserved Font Name", () => {
    const rfn = withFont({ licenseCopyright: `${first.licenseCopyright}, with Reserved Font Name "Roboto".` });
    expect(() => parseCatalog(rfn)).toThrow(/Reserved Font Name/);
  });

  it("says which fonts carry a trademark line", () => {
    const fonts = parseCatalog(data).fonts;
    expect(fonts.find((f) => f.id === "roboto-flex")!.trademark).toBe(true);
    expect(fonts.find((f) => f.id === "caveat")!.trademark).toBe(false);
    expect(() => parseCatalog(withFont({ trademark: undefined }))).toThrow(/trademark/);
  });

  it("refuses missing Turkish letters, a license other than OFL, a bad axis and a reused id", () => {
    expect(() => parseCatalog(withFont({ missingTurkish: ["ı"] }))).toThrow(/Turkish/);
    expect(() => parseCatalog(withFont({ licenseDescription: "Apache License, Version 2.0" }))).toThrow(/OFL/);
    expect(() => parseCatalog(withFont({ axes: [{ tag: "wght", min: 700, default: 400, max: 900 }] }))).toThrow(/axis/);
    expect(() => parseCatalog({ ...data, fonts: [first, first] })).toThrow(/twice/);
    expect(() => parseCatalog(withFont({ firstLook: undefined }))).toThrow(/first look/);
    expect(() => parseCatalog(withFont({ firstLook: { path: first.firstLook.path, text: "" } }))).toThrow(/first look/);
  });

  it("keeps the measured break points, and refuses one inside the font's own range or past the slider's reach", () => {
    const fraunces = parseCatalog(data).fonts.find((f) => f.id === "fraunces")!.axes.find((a) => a.tag === "wght")!;
    expect([fraunces.breaksBelow, fraunces.breaksAbove]).toEqual([-66.18, 1247.08]);
    const wght = (extra: Record<string, unknown>) => withFont({ axes: [{ tag: "wght", min: 100, default: 400, max: 1000, ...extra }] });
    expect(() => parseCatalog(wght({ breaksBelow: 300 }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ breaksAbove: 1400 }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ breaksAbove: "1200" }))).toThrow(/axis/);
  });

  it("names where each letter breaks, the first of them at the axis's break point", () => {
    const yopq = parseCatalog(data).fonts.find((f) => f.id === "roboto-flex")!.axes.find((a) => a.tag === "YOPQ")!;
    expect(yopq.letters?.below?.Q).toBe(yopq.breaksBelow);
    expect(yopq.breaksBelow).toBeCloseTo(3.45, 1);
    expect(Object.keys(yopq.letters!.below!)).toEqual(expect.arrayContaining(["A", "Q", "x"]));
    for (const font of parseCatalog(data).fonts) for (const axis of font.axes) {
      for (const v of Object.values(axis.letters?.below ?? {})) expect(v).toBeLessThanOrEqual(axis.breaksBelow!);
      for (const v of Object.values(axis.letters?.above ?? {})) expect(v).toBeGreaterThanOrEqual(axis.breaksAbove!);
    }
  });

  it("refuses letter break points on a side that doesn't break, before its break point, past the reach, or for a letter it doesn't name", () => {
    const wght = (letters: unknown) => withFont({ axes: [{ tag: "wght", min: 100, default: 400, max: 1000, breaksBelow: 50, letters }] });
    expect(parseCatalog(wght({ below: { a: 50, Ş: -20 } })).fonts[0]!.axes[0]!.letters).toEqual({ below: { a: 50, Ş: -20 } });
    expect(() => parseCatalog(wght({ above: { a: 1200 } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ below: { a: 60 } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ below: { a: -500 } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ below: { χ: 0 } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ below: { ab: 0 } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ below: { a: "0" } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ beside: { a: 0 } }))).toThrow(/axis/);
    expect(() => parseCatalog(wght({ below: {} }))).toThrow(/axis/);
  });

  it("puts Serifs and Softness break points on their axes, inside their range, and refuses others", () => {
    const serifs = (breaks: unknown) => parseCatalog(data, breaks).fonts.find((f) => f.id === "literata")!.axes.find((a) => a.tag === "SERF")!;
    expect(serifs(drawnBreaks).breaksBelow).toBe(-85.29);
    expect(serifs({ literata: { SERF: { breaksBelow: -40, breaksAbove: 70 } } })).toMatchObject({ breaksBelow: -40, breaksAbove: 70 });
    expect(() => serifs({ literata: { SERF: { breaksBelow: -120 } } })).toThrow(/break points SERF/);
    expect(() => serifs({ literata: { SERF: { breaksAbove: -10 } } })).toThrow(/break points SERF/);
    expect(serifs({ literata: { SERF: { breaksBelow: -40, letters: { below: { a: -60 } } } } }).letters).toEqual({ below: { a: -60 } });
    expect(() => serifs({ literata: { SERF: { breaksBelow: -40, letters: { below: { a: -30 } } } } })).toThrow(/break points SERF/);
    expect(() => serifs({ literata: { SERF: { breaksBelow: -40, letters: { below: { a: -120 } } } } })).toThrow(/break points SERF/);
    // Literata has Weight of its own: Fontbend doesn't draw it.
    expect(() => serifs({ literata: { wght: { breaksBelow: 300 } } })).toThrow(/doesn't draw: wght/);
    expect(() => serifs({ "no-such-font": { SERF: { breaksBelow: -50 } } })).toThrow(/no catalog font no-such-font/);
  });
});
