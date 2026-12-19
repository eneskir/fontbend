import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { fileStem, madeNames } from "./download";
import { resetAxes, selectFont, setAxis, setItalic, setMix, startEditing } from "./editor";
import { familyMember } from "./family";
import { italicFont, uprightFont } from "./italic";
import { linkText, openLink } from "./link";

const fonts = parseCatalog(catalog).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;

describe("a font's own italic", () => {
  it("is the italic file as a font of its own, for the fonts that ship one", () => {
    const fraunces = font("fraunces"), italic = italicFont(fraunces)!;
    expect(italic.id).toBe("fraunces-italic");
    expect(italic.files.upright).toBe(fraunces.files.italic);
    expect(italic.firstLook).toBeUndefined();
    expect(uprightFont(italic)).toBe(fraunces);
    expect(italicFont(italic)).toBe(italic);
    expect(italicFont(font("roboto-flex"))).toBeNull();
  });

  it("is switched on and off with the settings, keeps the mixed letters, and resets with the rest", () => {
    const start = setMix(setAxis(startEditing(font("fraunces")), "wght", 700), "a", "inter", fonts);
    const on = setItalic(start, true);
    expect(on.settings.italic).toBe(true);
    expect(on.font.mixed?.base.id).toBe("fraunces-italic");
    expect(on.settings.axes).toEqual(start.settings.axes);
    expect(setItalic(on, false).font.mixed?.base.id).toBe("fraunces");
    expect(resetAxes(on).font.id).toBe("fraunces");
    expect(resetAxes(on).settings.italic).toBe(false);
    expect(setItalic(startEditing(font("roboto-flex")), true).settings.italic).toBe(false);
    expect(selectFont(on, font("fraunces"))).toBe(on);
  });

  it("travels in the link", () => {
    const on = setItalic(startEditing(font("literata")), true);
    const text = linkText(on);
    expect(text).toContain("it=1");
    const { state } = openLink(fonts, text);
    expect(state.font.id).toBe("literata-italic");
    expect(state.settings.italic).toBe(true);
  });

  it("names its file apart from the upright one", () => {
    const upright = font("fraunces"), italic = italicFont(upright)!;
    const a = madeNames(upright, "", upright.axes, { wght: 700 }), b = madeNames(italic, "", italic.axes, { wght: 700 });
    expect(b.style).toBe("Italic");
    expect(fileStem(a)).not.toBe(fileStem(b));
  });

  it("draws a family's leaning members from the italic file, without the added slant", () => {
    const upright = font("newsreader");
    const m = familyMember(upright, { wght: 700, slnt: -12 });
    expect(m.font.id).toBe("newsreader-italic");
    expect(m.settings).toEqual({ wght: 700 });
    expect(familyMember(upright, { wght: 700 }).font).toBe(upright);
  });
});
