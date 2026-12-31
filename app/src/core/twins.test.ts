import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import library from "../library.json";
import ownFonts from "../own.json";
import twins from "../twins.json";
import { parseCatalog } from "./catalog";
import { saleOf } from "./download";
import { setAxis, setDrawing, setItalic, setMix, setScript, setTracking, startEditing } from "./editor";
import { parseLibrary, withOwnFonts } from "./library";
import { sellable } from "./twins";

const catalog = withOwnFonts(parseCatalog(data), ownFonts), font = (id: string) => catalog.fonts.find((f) => f.id === id)!;
const drawing = { advance: 500, d: "M0 0L100 0L100 100Z" };

describe("a font like it that may be sold", () => {
  it("is known for every open font of the list, and is one of Fontbend's own", () => {
    const open = [...catalog.fonts.filter((f) => !f.own), ...parseLibrary(library)].map((f) => f.id);
    expect(Object.keys(twins).sort()).toEqual(open.sort());
    for (const id of new Set(Object.values(twins))) expect(font(id)?.own, id).toBe(true);
  });

  it("takes the font's place with its settings, without letters drawn over the open font's", () => {
    const inter = { ...setDrawing(setTracking(setAxis(startEditing(font("inter")), "wght", 620), 20), "a", drawing), name: "Mine" };
    const { state, font: to, letters, loses } = sellable(inter, catalog.fonts)!;
    expect([to.id, letters, loses]).toEqual([twins.inter, false, true]);
    expect([state.name, state.settings.axes.wght, state.settings.tracking, state.settings.drawings]).toEqual(["Mine", 620, 20, {}]);
    expect(saleOf(state.font)).toEqual({ may: true });
    expect(state.settings.source).toEqual({ kind: "catalog", id: to.id });
    expect(sellable(state, catalog.fonts)).toBeNull();
  });

  it("says when a setting has no place in the new font", () => {
    const flex = startEditing(font("roboto-flex")), partly = (s: Parameters<typeof sellable>[0]) => sellable(s, catalog.fonts)!.partly;
    expect([flex, setAxis(flex, "wght", 600), setAxis(flex, "wdth", 151), setAxis(flex, "opsz", 144)].map(partly)).toEqual([false, false, true, true]);
  });

  it("leans where the font was italic", () => {
    const { state } = sellable(setItalic(startEditing(font("inter")), true), catalog.fonts)!;
    expect([state.settings.italic, state.settings.axes.slnt]).toEqual([false, -10]);
  });

  it("does not offer replacement letters that would remove an added alphabet", () => {
    for (const script of ["greek", "cyrillic"] as const) {
      const added = setScript(startEditing(font("moonrind-sans")), script, "inter", catalog.fonts);
      expect(sellable(added, catalog.fonts)).toBeNull();
      const mixed = setMix(added, "g", "fraunces", catalog.fonts);
      expect(sellable(mixed, catalog.fonts)).toBeNull();
      expect(sellable(setScript(mixed, script, null, catalog.fonts), catalog.fonts)?.letters).toBe(true);
    }
  });

  it("lends its letters to a font that took some from an open one", () => {
    const taken = setDrawing(setMix(startEditing(font("moonrind-sans")), "g", "fraunces", catalog.fonts), "b", drawing);
    const { state, letters, loses } = sellable(taken, catalog.fonts)!;
    expect([letters, loses, state.settings.mix, Object.keys(state.settings.drawings)]).toEqual([true, false, { g: twins.fraunces }, ["b"]]);
    expect(saleOf(state.font)).toEqual({ may: true });
  });
});
