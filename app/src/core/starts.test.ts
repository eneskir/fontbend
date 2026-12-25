import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import drawnBreaks from "../drawnBreaks.json";
import { parseCatalog } from "./catalog";
import { axisValue, setAxis, setOption, setWordSpacing, startEditing } from "./editor";
import { applyStart, startOf, startsFor, START_IDS } from "./starts";
import { breakNotice } from "./summary";

const fonts = parseCatalog(catalog, drawnBreaks).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;

describe("ready starts", () => {
  it("offers every font at least three, none that breaks a letter, each unlike the others and the font itself", () => {
    for (const f of fonts) {
      const fresh = startEditing(f), ids = startsFor(fresh);
      expect(ids.length, f.id).toBeGreaterThanOrEqual(3);
      const looks = ids.map((id) => applyStart(fresh, id));
      for (const [i, s] of looks.entries()) expect(breakNotice(s), `${f.id} ${ids[i]}`).toBeNull();
      expect(new Set([fresh, ...looks].map((s) => JSON.stringify([s.settings.axes, s.settings.tracking, s.settings.leading]))).size, f.id).toBe(ids.length + 1);
    }
  });

  it("gives the look its name promises", () => {
    for (const f of fonts) {
      const fresh = startEditing(f), at = (id: (typeof START_IDS)[number], tag: string) => axisValue(applyStart(fresh, id), tag);
      for (const id of startsFor(fresh)) {
        if (id === "headline") expect(at(id, "wght"), f.id).toBeGreaterThanOrEqual(700);
        if (id === "poster") expect(at(id, "wdth"), f.id).toBeLessThanOrEqual(80);
        if (id === "logo") expect(at(id, "wdth"), f.id).toBeGreaterThanOrEqual(120);
        if (id === "airy") expect(at(id, "wght"), f.id).toBeLessThanOrEqual(300);
      }
    }
  });

  it("does not offer an airy look to a font with no light weight", () => {
    expect(startsFor(startEditing(font("caveat")))).not.toContain("airy");
  });

  it("clears earlier sliders and spacing, keeps the dots and the letter options", () => {
    const before = setOption(setAxis(setAxis(startEditing(font("roboto-flex")), "slnt", -8), "DOTZ", 150), "ss01", true);
    const s = applyStart(before, "headline");
    expect(s.settings.axes).toEqual({ DOTZ: 150, wght: 850, wdth: 92, opsz: 72 });
    expect(s.settings.options).toEqual(["ss01"]);
    expect(applyStart(setWordSpacing(applyStart(before, "reading"), 60), "headline").settings).toEqual(s.settings);
  });

  it("knows which start is on, until a slider moves", () => {
    const fresh = startEditing(font("inter"));
    expect(startOf(fresh)).toBeNull();
    for (const id of startsFor(fresh)) expect(startOf(applyStart(fresh, id))).toBe(id);
    expect(startOf(setAxis(applyStart(fresh, "headline"), "wght", 500))).toBeNull();
    expect(startOf(setWordSpacing(applyStart(fresh, "headline"), 60))).toBeNull();
  });
});
