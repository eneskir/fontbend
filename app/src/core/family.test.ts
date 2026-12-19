import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { fileStem, madeNames } from "./download";
import type { Axis } from "./axis";
import { familyOffers, familySettings, keptVariable, variableOffers } from "./family";

const fonts = parseCatalog(catalog).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;
const stems = (id: string, settings: Parameters<typeof familySettings>[1], choice: Parameters<typeof familySettings>[2]) =>
  familySettings(font(id).axes, settings, choice).map((s) => fileStem(madeNames(font(id), "Firstname", font(id).axes, s)));

describe("keptVariable", () => {
  it("keeps a chosen own axis as its whole range and leaves Fontbend's added axes at their values", () => {
    const axes = [
      { tag: "wght", min: 100, max: 900, default: 400 },
      { tag: "SERF", min: -100, max: 100, default: 0, synthetic: "drawn" },
    ] as unknown as Axis[];
    expect(variableOffers(axes).map((a) => a.tag)).toEqual(["wght"]);
    expect(keptVariable(axes, { wght: 700, SERF: 40 }, new Set(["wght", "SERF"]))).toEqual({ wght: [100, 900], SERF: 40 });
    const same = { wght: 700 };
    expect(keptVariable(axes, same, new Set())).toBe(same);
  });
});

describe("family download", () => {
  it("adds Thin, Regular, Bold and Black after the font as made, each named by its weight", () => {
    expect(stems("inter", { wght: 550 }, { weights: true, italics: false })).toEqual([
      "Firstname-wght550", "Firstname-wght100", "Firstname-Regular", "Firstname-wght700", "Firstname-wght900",
    ]);
  });

  it("keeps the font's other settings on every member", () => {
    const all = familySettings(font("fraunces").axes, { opsz: 72, SOFT: 50 }, { weights: true, italics: false });
    // Fraunces' file is Black by default, so the font as made is the Black.
    expect(all.map((s) => s.wght)).toEqual([undefined, 100, 400, 700]);
    expect(all.every((s) => s.opsz === 72 && s.SOFT === 50)).toBe(true);
  });

  it("holds each weight inside the font's own range, and a weight already there goes", () => {
    // Nunito's Weight runs 200 to 1000 from 200: Thin becomes 200, its default, which is the font as made.
    expect(familySettings(font("nunito").axes, {}, { weights: true, italics: false }).map((s) => s.wght)).toEqual([undefined, 400, 700, 900]);
  });

  it("makes each weight upright and leaning, the leaning ones grouped as Italic", () => {
    const inter = font("inter");
    const all = familySettings(inter.axes, {}, { weights: true, italics: true });
    expect(all).toHaveLength(8);
    const named = all.map((s) => madeNames(inter, "", inter.axes, s));
    // The font as made is the upright Regular, so Thin and its italic come next, then the italic Regular.
    expect(named.map((n) => n.style)).toEqual(["Regular", "Regular", "Italic", "Italic", "Regular", "Italic", "Regular", "Italic"]);
    expect(new Set(named.map(fileStem)).size).toBe(8);
  });

  it("leans as far as the font's own Slant goes, or as the user already leans", () => {
    expect(familySettings(font("recursive").axes, {}, { weights: false, italics: true }).map((s) => s.slnt)).toEqual([undefined, -15]);
    expect(familySettings(font("inter").axes, { slnt: -6 }, { weights: false, italics: true }).map((s) => s.slnt)).toEqual([-6, 0]);
  });

  it("offers weights only for one Weight value, and asking for nothing keeps the one font", () => {
    expect(familyOffers(font("inter").axes, { wght: [300, 700] }).weights).toBe(false);
    expect(familyOffers(font("inter").axes, {}).weights).toBe(true);
    expect(familySettings(font("inter").axes, { wght: [300, 700] }, { weights: true, italics: false })).toEqual([{ wght: [300, 700] }]);
    expect(familySettings(font("inter").axes, { wght: 640 }, { weights: false, italics: false })).toEqual([{ wght: 640 }]);
  });
});
