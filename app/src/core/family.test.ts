import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { buttonFamily, fileStem, madeNames, menuName } from "./download";
import type { Axis } from "./axis";
import { familyMembers, familyOffers, familySettings, keptVariable, offersWeights, slidingFont, ownRegular, typedRange, variableOffers, weightsOf } from "./family";
import { FAMILY_WEIGHTS, kitAt, kitWeight } from "./kitWeights";
import { BLANK_SHA256, blankFont } from "./blank";
import { setKit, startEditing } from "./editor";
import { withOwn } from "./mixing";
import { KIT, KITS, KIT_PARTS, KIT_RANGE, kitDrawings } from "./kit";
import { openedFont, readFontFile } from "./open";

const fonts = parseCatalog(catalog).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;
const stems = (id: string, settings: Parameters<typeof familySettings>[1], choice: Parameters<typeof familySettings>[2]) =>
  familySettings(font(id).axes, settings, choice).map((s) => fileStem(madeNames(font(id), "Firstname", font(id).axes, s)));

describe("keptVariable", () => {
  it("keeps a chosen axis as its whole range, Serifs and Softness too, and leaves the other added axes at their values", () => {
    const axes = [
      { tag: "wght", min: 100, max: 900, default: 400 },
      { tag: "SERF", min: -100, max: 100, default: 0, synthetic: "drawn" },
      { tag: "wdth", min: 50, max: 150, default: 100, synthetic: "map" },
    ] as unknown as Axis[];
    expect(variableOffers(axes).map((a) => a.tag)).toEqual(["wght", "SERF"]);
    expect(keptVariable(axes, { wght: 700, SERF: 40, wdth: 80 }, new Set(["wght", "SERF", "wdth"]))).toEqual({ wght: [100, 900], SERF: [-100, 100], wdth: 80 });
    const same = { wght: 700 };
    expect(keptVariable(axes, same, new Set())).toBe(same);
  });

  it("keeps the range chosen, held inside the axis, and the whole axis for an empty one", () => {
    const axes = [{ tag: "wght", min: 100, max: 900, default: 400 }] as unknown as Axis[];
    const kept = new Set(["wght"]);
    expect(keptVariable(axes, {}, kept, { wght: [300, 700] })).toEqual({ wght: [300, 700] });
    expect(keptVariable(axes, {}, kept, { wght: [700, 300] })).toEqual({ wght: [300, 700] });
    expect(keptVariable(axes, {}, kept, { wght: [0, 2000] })).toEqual({ wght: [100, 900] });
    expect(keptVariable(axes, {}, kept, { wght: [500, 500] })).toEqual({ wght: [100, 900] });
  });

  it("takes a typed end of the range only as one the file can have", () => {
    const wght = { tag: "wght", min: 300, max: 800, default: 400 } as Axis, typed = (now: [number, number], end: 0 | 1, text: string) => typedRange(wght, now, end, text);
    expect([typed([300, 800], 0, "350"), typed([300, 800], 1, "700")]).toEqual([[350, 800], [300, 700]]);
    expect([typed([300, 800], 0, "20"), typed([300, 700], 1, "5000")]).toEqual([[300, 800], [300, 800]]);
    expect([typed([300, 500], 0, "600"), typed([500, 800], 1, "400")]).toEqual([[600, 800], [300, 400]]);
    for (const text of ["", "x", "800", "5000"]) expect(typed([350, 700], 0, text)).toEqual([350, 700]);
  });
});

describe("family download", () => {
  it("adds Thin, Regular, Bold and Black after the font as made, each named by its weight", () => {
    expect(stems("inter", { wght: 650 }, { weights: true, italics: false })).toEqual([
      "Firstname-wght650", "Firstname-wght100", "Firstname-Regular", "Firstname-wght700", "Firstname-wght900",
    ]);
  });

  it("puts a Weight of the user's own in the Regular's place, so the bold beside it is its own", () => {
    const at = (id: string, wght: number) => familySettings(font(id).axes, { wght }, { weights: true, italics: false }).map((s) => s.wght);
    expect(at("inter", 515)).toEqual([515, 100, 700, 900]);
    expect(at("inter", 350)).toEqual([350, 100, 700, 900]);
    // One of the family's own, and one as heavy as its bold, leave the Regular where it is.
    expect(at("inter", 700)).toEqual([700, 100, 400, 900]);
    expect(at("inter", 600)).toEqual([600, 100, 400, 700, 900]);
    const inter = font("inter"), to = (max: number) => ownRegular(inter.axes.map((a) => (a.tag === "wght" ? { ...a, max } : a)), { wght: 515 });
    expect(to(900)).toBe(515);
    // Without a bold to go with it there is nothing to gain.
    expect(to(650)).toBeNull();
    expect(ownRegular(inter.axes, { wght: [300, 700] })).toBeNull();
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

  it("names the members as one family whose Regular, Italic, Bold and Bold Italic are linked, the user's own by what else it moved", () => {
    const { axes } = font("inter"), named = (settings: Parameters<typeof familyMembers>[1], choice: Parameters<typeof familyMembers>[2]) =>
      familyMembers(font("inter"), settings, choice).map((m) => { const n = madeNames(m.font, "Firstname", axes, m.settings, {}, undefined, m.weight, m.linked); return [n.style, n.code, fileStem(n)]; });
    expect(named({}, { weights: true, italics: true })).toEqual([
      ["Regular", "", "Firstname-Regular"], ["Regular", "Thin", "Firstname-Thin"], ["Italic", "Thin", "Firstname-ThinItalic"], ["Italic", "", "Firstname-Italic"],
      ["Bold", "", "Firstname-Bold"], ["Bold Italic", "", "Firstname-BoldItalic"], ["Regular", "Black", "Firstname-Black"], ["Italic", "Black", "Firstname-BlackItalic"],
    ]);
    // A setting of the user's own is on every member, so it is in every name.
    expect(named({ wght: 550, opsz: 20 }, { weights: true, italics: false }).map((n) => n[2])).toEqual(["Firstname-opsz20", "Firstname-Thinopsz20", "Firstname-opsz20Bold", "Firstname-Blackopsz20"]);
    // The user's own weight is the family's Regular, upright and leaning; one too heavy for it keeps its number.
    expect(named({ wght: 550 }, { weights: true, italics: true }).map((n) => n[2])).toEqual(["Firstname-Regular", "Firstname-Thin", "Firstname-ThinItalic", "Firstname-Italic", "Firstname-Bold", "Firstname-BoldItalic", "Firstname-Black", "Firstname-BlackItalic"]);
    expect(named({ wght: 650 }, { weights: true, italics: false }).map((n) => n[2])).toEqual(["Firstname-wght650", "Firstname-Thin", "Firstname-Regular", "Firstname-Bold", "Firstname-Black"]);
    // Without the weights the user's own weight stays in the name, upright and leaning.
    expect(named({ wght: 700 }, { weights: false, italics: true }).map((n) => n.slice(0, 2))).toEqual([["Regular", "wght700"], ["Italic", "wght700"]]);
    // One font alone keeps the name it always had.
    expect(named({ wght: 700 }, { weights: false, italics: false })).toEqual([["Regular", "wght700", "Firstname-wght700"]]);
  });

  it("says under which name Word's list has the bold and the lean, which may not be the user's own weight's", () => {
    const { axes } = font("inter"), all = (settings: Parameters<typeof familyMembers>[1], choice: Parameters<typeof familyMembers>[2]) =>
      buttonFamily(familyMembers(font("inter"), settings, choice).map((m) => madeNames(m.font, "Firstname", axes, m.settings, {}, undefined, m.weight, m.linked)));
    expect(all({ wght: 515 }, { weights: true, italics: false })).toEqual({ name: "Firstname", bold: true, lean: false });
    const own = familyMembers(font("inter"), { wght: 515 }, { weights: true, italics: false })[0]!;
    expect(menuName(madeNames(own.font, "Firstname", axes, own.settings, {}, undefined, own.weight, own.linked))).toBe("Firstname");
    expect(own.weight).toBe(400);
    expect(all({ wght: 650 }, { weights: true, italics: false })).toEqual({ name: "Firstname", bold: true, lean: false });
    expect(all({}, { weights: true, italics: true })).toEqual({ name: "Firstname", bold: true, lean: true });
    expect(all({ wght: 515 }, { weights: false, italics: true })).toEqual({ name: "Firstname wght515", bold: false, lean: true });
    expect(all({ wght: 515 }, { weights: false, italics: false })).toBeNull();
  });

  it("offers only the weights the font can reach", () => {
    const held = (min: number, max: number) => { const f = font("inter"); return weightsOf({ ...f, axes: f.axes.map((a) => (a.tag === "wght" ? { ...a, min, max } : a)) }, {}); };
    expect(held(100, 900)).toEqual([100, 400, 700, 900]);
    expect(held(400, 700)).toEqual([400, 700]);
    expect(held(200, 400)).toEqual([200, 400]);
    expect(weightsOf(font("inter"), { wght: 515 })).toEqual([100, 700, 900]);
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

describe("the family of an alphabet made from numbers", () => {
  const every = [...Object.values(KITS), ...KIT_PARTS.flatMap((p) => [{ ...KIT, [p]: KIT_RANGE[p].min }, { ...KIT, [p]: KIT_RANGE[p].max }])];

  it("gets heavier from Thin to Black, inside the sliders' ends, with the user's own as it is", () => {
    expect([KITS.plain, KITS.narrow, KITS.heavy, KITS.deco].map(kitWeight)).toEqual([400, 700, 900, 400]);
    for (const kit of every) {
      const all = FAMILY_WEIGHTS.map((w) => kitAt(kit, w));
      expect(all[FAMILY_WEIGHTS.indexOf(kitWeight(kit))]).toBe(kit);
      all.forEach((k, i) => {
        for (const p of KIT_PARTS) { expect(k[p]).toBeGreaterThanOrEqual(KIT_RANGE[p].min); expect(k[p]).toBeLessThanOrEqual(KIT_RANGE[p].max); }
        if (i && kit.stem > KIT_RANGE.stem.min && kit.stem < KIT_RANGE.stem.max) expect(k.stem, JSON.stringify(kit)).toBeGreaterThan(all[i - 1]!.stem);
      });
    }
  });

  it("names each font by its weight, once each, and leaves a single download as it was", async () => {
    const read = await readFontFile(blankFont(), async (b) => b);
    if (!("file" in read)) throw new Error("not read");
    const blank = openedFont(read.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blob:blank", oflTemplate: "" });
    const { font: own, settings } = setKit(startEditing(blank), KITS.heavy);
    expect(offersWeights(own, settings.axes)).toBe(true);
    const names = (choice: Parameters<typeof familyMembers>[2]) => familyMembers(own, settings.axes, choice).map((m) => fileStem(madeNames(m.font, "Mine", m.font.axes, m.settings, {}, undefined, m.weight, m.linked)));
    expect(names({ weights: false, italics: false })).toEqual(["Mine-Regular"]);
    // Its spacing and corners are the design, as its letters are.
    const spaced = madeNames(own, "Mine", own.axes, { ...settings.axes, SOFT: 60 }, { tracking: 20, wordSpacing: -60, leading: 140 });
    expect([spaced.code, fileStem(spaced)]).toEqual(["", "Mine-Regular"]);
    expect(madeNames(own, "Mine", own.axes, { SOFT: [0, 60] }).code).toBe("SOFT0-60");
    expect(names({ weights: true, italics: false })).toEqual(["Mine-Black", "Mine-Thin", "Mine-Regular", "Mine-Bold"]);
    const members = familyMembers(own, settings.axes, { weights: true, italics: true });
    expect(members[0]!.font).toBe(own);
    expect(new Set(members.map((m) => `${m.weight} ${JSON.stringify(m.settings)}`)).size).toBe(members.length);
    expect(members.length).toBe(8);
    // Weight kept as a slider makes one font of every weight, so the four are no longer offered beside it.
    const sliding = slidingFont(own), kept = keptVariable(sliding.axes, settings.axes, new Set(["wght"]));
    expect(variableOffers(sliding.axes)[0]).toMatchObject({ tag: "wght", min: 100, default: 900, max: 900 });
    expect(offersWeights(sliding, kept)).toBe(false);
    expect(familyMembers(sliding, kept, { weights: true, italics: false }).map((m) => [m.font === sliding, m.settings.wght])).toEqual([[true, [100, 900]]]);
    expect(slidingFont(font("inter"))).toBe(font("inter"));
  });

  it("offers Weight once on a blank alphabet with a letter drawn on it", async () => {
    const read = await readFontFile(blankFont(), async (b) => b);
    if (!("file" in read)) throw new Error("not read");
    const blank = openedFont(read.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blob:blank", oflTemplate: "" });
    const drawn = withOwn(blank, { drawings: { a: { d: "M0 0L100 0L100 500Z", advance: 300 } } });
    expect(variableOffers(slidingFont(drawn).axes).map((a) => a.tag)).toEqual(["wght", "SERF", "SOFT", "YTUC", "YTLC", "YTAS", "YTDE"]);
    expect(new Set(drawn.axes.map((a) => a.tag)).size).toBe(drawn.axes.length);
  });

  it("offers no italics of an opened italic", () => {
    const own = { ...font("inter"), local: { sha256: "ab".repeat(32), fileName: "Sample.ttf", license: "ofl", italic: true } } as ReturnType<typeof font>;
    expect(familyMembers(own, {}, { weights: false, italics: true }).length).toBe(1);
    expect(familyMembers(font("inter"), {}, { weights: false, italics: true }).length).toBe(2);
  });

  it("draws every letter at every weight", () => {
    for (const kit of [KITS.deco, KITS.square]) for (const w of [100, 900]) expect(Object.values(kitDrawings(kitAt(kit, w))).filter((o) => !o.d)).toEqual([]);
  });
});
