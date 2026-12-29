import { describe, expect, it } from "vitest";
import { BLANK_SHA256 } from "./blank";
import { parseCatalog, type CatalogFont } from "./catalog";
import { setKerns, axisValue, featureSettings, drawnMoved, followsWeight, movesDrawn, resetAxes, selectFont, setAxis, pictured, setDrawing, setFollows, setFormat, setHandwriting, setKit, setLiving, setTracking, setSubset, setSubsetText, setWordSpacing, sizeFor, spacingStyle, startEditing, startFont, variationSettings, withoutDrawn } from "./editor";
import { KIT } from "./kit";
import { linkText, openLink } from "./link";
import { decodeSettings, encodeSettings } from "./settings";
import { variantKey } from "./variants";
import data from "../catalog.json";

const fonts = parseCatalog(data).fonts;
const fraunces = fonts.find((f) => f.id === "fraunces")!;
const inter = fonts.find((f) => f.id === "inter")!;

describe("editor state", () => {
  it("keeps an accented pair at nothing, however it is written and in either order", () => {
    for (const pairs of [{ "\u00c1V": 0.1, AV: -30 }, { AV: -30, "\u00c1V": 0.1 }]) expect(setKerns(startEditing(inter), pairs).settings.kerns).toEqual({ AV: -30, "\u00c1V": 0 });
  });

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
    // A new font from the same one starts without the changes.
    expect(startFont({ ...s, name: "Mine" }, fraunces)).toEqual({ ...startEditing(fraunces), sample: s.sample, text: s.text, size: s.size });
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

  it("holds word spacing in its range, whole, and takes it back with the rest", () => {
    const s = startEditing(inter), at = (v: number) => setWordSpacing(s, v).settings.wordSpacing;
    expect([at(80.4), at(-9999), at(9999)]).toEqual([80, -150, 450]);
    expect(setWordSpacing(s, 0)).toBe(s);
    expect(resetAxes(setWordSpacing(s, 80)).settings.wordSpacing).toBe(0);
  });

  it("shows on the page the word spacing the made font will have", () => {
    const words = (s: Parameters<typeof spacingStyle>[0], columns = false) => spacingStyle(setWordSpacing(s, 80), columns).wordSpacing, recursive = startEditing(fonts.find((f) => f.id === "recursive")!);
    expect(spacingStyle(startEditing(inter)).wordSpacing).toBe("normal");
    expect([words(startEditing(inter)), words(startEditing(inter), true)]).toEqual(["0.08em", "normal"]);
    // Less on the way to letters of one width, and none there.
    expect([0, 0.5, 1].map((MONO) => words(setAxis(recursive, "MONO", MONO)))).toEqual(["0.08em", "0.04em", "normal"]);
  });

  it("names every axis in font-variation-settings, the added ones too", () => {
    const s = setAxis(startEditing(fraunces), "SOFT", 50);
    expect(variationSettings(s)).toBe('"opsz" 9, "wght" 900, "SOFT" 50, "WONK" 1, "wdth" 100, "slnt" 0, "SERF" 0, "DOTP" 1, "DOTG" 0, "DOTZ" 100, "DOTS" 0, "YTUC" 100, "YTLC" 100, "YTAS" 100, "YTDE" 100');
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

describe("the Weight a drawn letter was drawn at", () => {
  const L = { d: "M0 0L0 500L100 500L100 0Z", advance: 100 }, wide = { ...L, advance: 140 };

  it("is where the slider stood when it was first drawn, and stays through later changes", () => {
    const drawn = setDrawing(setAxis(startEditing(inter), "wght", 620), "l", L), later = setDrawing(setAxis(drawn, "wght", 300), "l", wide);
    expect(drawn.settings.homes).toEqual({ l: 620 });
    expect(later.settings.homes).toEqual({ l: 620 });
    expect(followsWeight(later, "l")).toBe(true);
    expect(later.font.id).toContain("~h6c.620");
    expect(setDrawing(later, "l", null).settings.homes).toEqual({});
    expect(setDrawing(later, "l", null).font).toBe(inter);
    expect(resetAxes(later).settings.homes).toEqual({});
  });

  it("can be let go, and taken again from where the slider stands", () => {
    const drawn = setDrawing(startEditing(inter), "l", L), off = setFollows(drawn, "l", false), on = setFollows(setAxis(off, "wght", 800), "l", true);
    expect([off.settings.homes, followsWeight(off, "l"), off.font.id.includes("~h")]).toEqual([{}, false, false]);
    expect(on.settings.homes).toEqual({ l: 800 });
    expect(setFollows(on, "l", true)).toBe(on);
    expect(setFollows(on, "n", true)).toBe(on);
  });

  it("goes with a share link, and a link from before leaves the letter as drawn", () => {
    const text = linkText(setDrawing(setAxis(startEditing(inter), "wght", 620), "l", L));
    expect(openLink(fonts, text).state.settings.homes).toEqual({ l: 620 });
    const old = openLink(fonts, text.replace(/&dw=[^&]*/, "")).state;
    expect([old.settings.homes, followsWeight(old, "l")]).toEqual([{}, false]);
    expect(decodeSettings(text.replace("dw=6c", "dw=6d")).ok).toBe(false);
  });

  it("is no question for a symbol, a font without weights or an alphabet of one's own, which gets a Weight once a letter is drawn", () => {
    const symbol = setDrawing(startEditing(inter), "\u{E000}", L);
    expect([symbol.settings.homes, followsWeight(symbol, "\u{E000}")]).toEqual([{}, null]);
    const blank: CatalogFont = { ...inter, id: "local-blank", axes: [], local: { sha256: BLANK_SHA256, fileName: "Blank.ttf", license: "unknown" } };
    const drawn = setDrawing(startEditing(blank), "l", L), made = setDrawing(setKit(startEditing(blank), KIT), "l", L);
    expect([drawn, made].map((s) => [s.settings.homes, followsWeight(s, "l")])).toEqual([[{}, null], [{}, null]]);
    expect(drawn.font.axes.map((a) => [a.tag, a.default, !!a.synthetic])).toEqual([["wght", 400, true]]);
    expect(setDrawing(startEditing(blank), "?", L).font.axes).toEqual([]);
    // Its small pictures show the letters it has, not empty boxes.
    const three = setDrawing(setDrawing(setDrawing(drawn, "A", L), "?", L), "g", L);
    expect([startEditing(blank), drawn, made, startEditing(inter)].map((s) => pictured(s, "Ag"))).toEqual(["Ag", "l", "Ag", "Ag"]);
    expect([pictured(three, "Ag"), [...pictured(three, "Agra")].sort().join("")]).toEqual(["Ag", "Agl"]);
  });
});

it("keeps joined letters and those that change with their neighbours while letters are spaced", () => {
  const start = startEditing(parseCatalog(data).fonts[0]!);
  expect(featureSettings(start)).toBe("normal");
  expect(featureSettings(setTracking(start, 20))).toBe('"liga" 1, "clig" 1, "calt" 1');
});

describe("letters written by hand", () => {
  const l = { d: "M0 0L0 700L90 700L90 0Z", advance: 250 }, second = variantKey("l", 1);

  it("take turns once one was written twice, and only then", () => {
    expect(setHandwriting(startEditing(inter), { l }).settings.living).toBeNull();
    const both = setHandwriting(startEditing(inter), { l, [second]: l });
    expect(Object.keys(both.settings.drawings).sort()).toEqual(["l", second].sort());
    expect(both.settings.living).toMatchObject({ kind: "hand" });
    expect(openLink(fonts, linkText(both)).state.settings.living).toEqual(both.settings.living);
  });

  it("leave the variation the user set as it is", () => {
    const set = setLiving(startEditing(inter), { kind: "hand", amount: 60 }, fonts);
    expect(setHandwriting(set, { l, [second]: l }).settings.living).toEqual({ kind: "hand", amount: 60 });
  });
});
