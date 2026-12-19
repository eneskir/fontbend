import { describe, expect, it } from "vitest";
import { parseCatalog } from "./catalog";
import { axisValue, drawnMoved, movesDrawn, resetAxes, selectFont, setAxis, setFormat, setSubset, setSubsetText, sizeFor, startEditing, variationSettings, withoutDrawn } from "./editor";
import { decodeSettings, encodeSettings } from "./settings";
import data from "../catalog.json";

const fonts = parseCatalog(data).fonts;
const fraunces = fonts.find((f) => f.id === "fraunces")!;
const inter = fonts.find((f) => f.id === "inter")!;

describe("editor state", () => {
  // Fraunces's own default instance is Black at 9 pt: the original is what the file says.
  it("starts at the font's defaults with nothing changed", () => {
    const s = startEditing(fraunces);
    expect(s.settings.axes).toEqual({});
    expect(axisValue(s, "wght")).toBe(900);
    expect(s.settings.source).toEqual({ kind: "catalog", id: "fraunces" });
  });

  it("records a changed axis and drops it again at the default", () => {
    const heavy = setAxis(startEditing(fraunces), "wght", 640);
    expect(heavy.settings.axes).toEqual({ wght: 640 });
    expect(axisValue(heavy, "wght")).toBe(640);
    expect(setAxis(heavy, "wght", 900).settings.axes).toEqual({});
  });

  it("lets a value go past the font's own range, up to the reach", () => {
    expect(setAxis(startEditing(fraunces), "wght", 1200).settings.axes).toEqual({ wght: 1200 });
    expect(setAxis(startEditing(fraunces), "wght", 5000).settings.axes).toEqual({ wght: 1300 });
    expect(setAxis(startEditing(fraunces), "wght", -5000).settings.axes).toEqual({ wght: -300 });
    expect(setAxis(startEditing(fraunces), "SOFT", -10).settings.axes).toEqual({ SOFT: -10 });
  });

  it("ignores an axis the font does not have", () => {
    const s = startEditing(inter);
    expect(setAxis(s, "WONK", 1)).toBe(s);
  });

  it("does not change the state it was given", () => {
    const s = startEditing(fraunces);
    setAxis(s, "wght", 640);
    expect(s.settings.axes).toEqual({});
  });

  it("starts the new font from its defaults and name, and keeps text and size", () => {
    const s = { ...setAxis(startEditing(fraunces), "wght", 640), text: "Merhaba", size: 48, name: "Big Sign" };
    const next = selectFont(s, inter);
    expect(next.settings.axes).toEqual({});
    expect(next.name).toBeNull();
    expect(next.settings.source).toEqual({ kind: "catalog", id: "inter" });
    expect([next.text, next.size]).toEqual(["Merhaba", 48]);
    expect(selectFont(s, fraunces)).toBe(s);
  });

  it("puts back only the Serifs and Softness Fontbend adds, for the close-up's original", () => {
    const s = setAxis(setAxis(setAxis(startEditing(inter), "wght", 640), "SERF", 60), "SOFT", 80);
    expect(Object.keys(withoutDrawn(s).settings.axes)).toEqual(["wght"]);
    expect(movesDrawn(withoutDrawn(s))).toBe(false);
    expect(withoutDrawn(setAxis(startEditing(inter), "wght", 640)).settings.axes).toEqual({ wght: 640 });
  });

  it("opens the sample at 96 px, at 48 px in a short window, and keeps a size the user picked", () => {
    expect(startEditing(fraunces).size).toBeNull();
    expect(sizeFor(null, false)).toBe(96);
    expect(sizeFor(null, true)).toBe(48);
    expect(sizeFor(96, true)).toBe(96);
    expect(sizeFor(24, false)).toBe(24);
  });

  it("turns download formats on and off, keeping one and the TTF-first order", () => {
    const s = startEditing(fraunces);
    const ttfOnly = setFormat(s, "woff2", false);
    expect(ttfOnly.settings.formats).toEqual(["ttf"]);
    expect(setFormat(ttfOnly, "ttf", false)).toBe(ttfOnly);
    expect(setFormat(setFormat(s, "ttf", false), "ttf", true).settings.formats).toEqual(["ttf", "woff2"]);
    expect(setFormat(s, "ttf", true)).toBe(s);
  });

  it("resets every axis", () => {
    const s = setAxis(setAxis(startEditing(fraunces), "wght", 640), "SOFT", 50);
    expect(resetAxes(s).settings.axes).toEqual({});
  });

  it("names every axis in font-variation-settings, the added ones too", () => {
    const s = setAxis(startEditing(fraunces), "SOFT", 50);
    expect(variationSettings(s)).toBe('"opsz" 9, "wght" 900, "SOFT" 50, "WONK" 1, "wdth" 100, "slnt" 0, "SERF" 0, "DOTP" 1, "DOTG" 0, "DOTZ" 100, "DOTS" 0');
  });

  it("needs Serifs and Softness drawn only once an added one moves", () => {
    expect(movesDrawn(startEditing(inter))).toBe(false);
    expect(movesDrawn(setAxis(startEditing(inter), "wght", 700))).toBe(false);
    expect(movesDrawn(setAxis(startEditing(inter), "SOFT", 1))).toBe(true);
    expect(movesDrawn(setAxis(startEditing(inter), "SERF", 40))).toBe(true);
    expect(movesDrawn(setAxis(setAxis(startEditing(inter), "SOFT", 60), "SOFT", 0))).toBe(false);
    // Fraunces draws its own Softness.
    expect(movesDrawn(setAxis(startEditing(fraunces), "SOFT", 50))).toBe(false);
  });

  it("tells a move of Serifs or Softness from a move of another axis", () => {
    const s = setAxis(startEditing(inter), "SOFT", 20);
    expect(drawnMoved(s, setAxis(s, "SERF", 40))).toBe(true);
    expect(drawnMoved(s, setAxis(s, "SOFT", 30))).toBe(true);
    expect(drawnMoved(s, resetAxes(s))).toBe(true);
    expect(drawnMoved(s, setAxis(s, "wght", 700))).toBe(false);
    // Fraunces draws its own Softness.
    const f = startEditing(fraunces);
    expect(drawnMoved(f, setAxis(f, "SOFT", 50))).toBe(false);
  });

  it("writes settings a link can carry back", () => {
    const s = setAxis(setAxis(startEditing(fraunces), "wght", 640), "SOFT", 50.5);
    expect(decodeSettings(encodeSettings(s.settings))).toEqual({ ok: true, settings: s.settings });
  });
});

describe("text set", () => {
  const fonts = parseCatalog(data).fonts;

  it("starts from the preview's line, keeps the last text when emptied, and clears on leaving", () => {
    const start = startEditing(fonts[0]!, "turkish");
    const text = setSubset(start, "text");
    expect(text.settings.subsetText).toBe("Pijamalı hasta yağız şoföre çabucak güvendi.");
    expect(setSubset({ ...start, text: "Kahve" }, "text").settings.subsetText).toBe("Kahve");
    const logo = setSubsetText(text, "Çay");
    expect(logo.settings.subsetText).toBe("Çay");
    expect(setSubsetText(logo, "  ")).toBe(logo);
    expect(setSubset(logo, "basic").settings.subsetText).toBe("");
    expect(setSubsetText(start, "Çay")).toBe(start);
  });
});
