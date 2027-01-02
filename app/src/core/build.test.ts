/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { drawnTags, SYNTHETIC_AXES } from "./axis";
import { balanceSettings } from "./balance";
import { BLANK_CHARS, blankFont, openSlots } from "./blank";
import { BuildError, fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { codePoints } from "./cmap";
import { drawLetters } from "./draw";
import { mixLetters } from "./mix";
import { tweakLetters } from "./tweak";
import { loadInstancer } from "./harfbuzz";
import { glyphData, outline } from "./glyf";
import { fvarTags as axesOf, lsbOffset } from "./newaxes";
import { SIGNATURE, menuFamily, postScriptName, readNames, type Style } from "./names";
import { catalogFiles, checksumOk, drawn, fraunces as original, outlineGap } from "./fixtures";
import { previewFont } from "./previewFont";
import type { AxisSetting } from "./settings";
import { readEffect } from "./effects";
import { readTables, tagAt, view, writeFont } from "./sfnt";
import { sharpen } from "./sharpen";
import { stretchFont } from "./stretch";
import { ownWidths } from "./tell";
import { slant, transformFont } from "./transform";
import data from "../catalog.json";

const stretched = stretchFont(original).bytes;
const axes = [
  { tag: "opsz", min: 9, default: 9, max: 144 },
  { tag: "wght", min: 100, default: 900, max: 900 },
  { tag: "SOFT", min: 0, default: 0, max: 100 },
  { tag: "WONK", min: 0, default: 1, max: 1 },
];
const hb = await loadInstancer(await initWasm({}));
const names = { family: "Fraunces Fontbend", style: "Regular" as const };

const winName = (font: Uint8Array, id: number) => readNames(readTables(font).get("name")!).find((r) => r.platform === 3 && r.id === id)?.text;

describe("fontMaker", () => {
  const regular = fontMaker(hb, { original, category: null, axes })({ wght: 500 }, names).bytes;

  it("makes a static font from values inside the range without the stretched font", () => {
    const t = readTables(regular);
    expect(t.has("fvar")).toBe(false);
    expect(t.has("gvar")).toBe(false);
    expect(view(t.get("OS/2")!).getUint16(4)).toBe(500); // usWeightClass
    expect(checksumOk(regular)).toBe(true);
  });

  it("keeps the drawings a colour font came with only while its letters are as they were", () => {
    const colour = writeFont(original, new Map(readTables(original)).set("SVG ", new Uint8Array(10))), make = fontMaker(hb, { original: colour, category: null, axes });
    const has = (wght: number) => readTables(make({ wght }, names).bytes).has("SVG ");
    expect([has(900), has(500)]).toEqual([true, false]);
  });

  it("makes a font that lacks a slider its settings still name", () => {
    const plain = blankFont(), make = fontMaker(hb, { original: plain, category: null, axes: [] });
    expect(make({ wght: 626 }, names).bytes).toEqual(make({}, names).bytes);
  });

  it("leaves out the letters of an alphabet begun empty that are still to draw", () => {
    const letter = { d: "M60 0L60 700L200 700L200 0Z", advance: 260 }, chars = (font: Uint8Array) => String.fromCodePoint(...[...codePoints(readTables(font).get("cmap")!)].sort((x, y) => x - y));
    const make = fontMaker(hb, { original: drawLetters(blankFont(), { H: letter, i: letter, "Ω": letter }), category: null, axes: [] });
    expect(chars(make({}, names).bytes)).toBe(" HiΩ");
    expect(chars(make({}, names, "western", {}, "", "Ω").bytes)).toBe(" HiΩ");
    expect(chars(make({}, names, "text", {}, "Hat").bytes)).toBe(" H");
    // None drawn yet: the boxes are all there is. No other font has them.
    expect(chars(fontMaker(hb, { original: blankFont(), category: null, axes: [] })({}, names).bytes)).toHaveLength(BLANK_CHARS.length + 1);
    expect(openSlots(original).size).toBe(0);
  });

  it("names it as the user chose and signs it", () => {
    expect(winName(regular, 1)).toBe("Fraunces Fontbend");
    expect(winName(regular, 2)).toBe("Regular");
    expect(winName(regular, 4)).toBe("Fraunces Fontbend");
    expect(winName(regular, 6)).toBe("FrauncesFontbend-Regular");
    expect(winName(regular, 3)).toBe("FrauncesFontbend-Regular;Fontbend");
    expect(winName(regular, 10)).toBe(SIGNATURE);
    expect(winName(regular, 0)).toMatch(/Copyright[\s\S]*\nModified with Fontbend/);
    // The base font's typographic and WWS names would group the new font with the original family.
    expect(readNames(readTables(regular).get("name")!).filter((r) => [16, 17, 21, 22].includes(r.id))).toEqual([]);
    expect(winName(regular, 13)).toMatch(/SIL Open Font License/);
    // No Mac record keeps the old family name.
    expect(readNames(readTables(regular).get("name")!).filter((r) => r.id === 1).map((r) => r.text)).toEqual(["Fraunces Fontbend"]);
  });

  it("writes the maker's details beside the original copyright and license", () => {
    const info = { designer: "Firstname Lastname", url: "https://example.com", version: "1.2", year: 2027 };
    const made = fontMaker(hb, { original, category: null, axes })({ wght: 500 }, { ...names, info }).bytes;
    const all = readNames(readTables(made).get("name")!);
    expect(winName(made, 0)).toBe(`${winName(original, 0)}\nCopyright 2027 Firstname Lastname\nModified with Fontbend (fontbend.com).`);
    expect(winName(made, 13)).toBe(winName(original, 13));
    // Every platform's record says the same: no Mac record keeps the original's designer or version.
    for (const [id, text] of [[5, "Version 1.2"], [9, "Firstname Lastname"], [12, "https://example.com"]] as const) {
      expect(new Set(all.filter((r) => r.id === id).map((r) => r.text))).toEqual(new Set([text]));
    }
    expect(view(readTables(made).get("head")!).getInt32(4)).toBe(Math.round(1.2 * 65536));
    expect(checksumOk(made)).toBe(true);
    // Without details the original's version and designer stay.
    expect(winName(regular, 5)).toBe(winName(original, 5));
    expect(winName(regular, 9)).toBe(winName(original, 9));
  });

  it("leaves a font of unknown license unsigned, its own description kept", () => {
    const unsigned = fontMaker(hb, { original, category: null, axes })({ wght: 500 }, { ...names, signed: false }).bytes;
    expect(winName(unsigned, 10)).not.toBe(SIGNATURE);
    expect(winName(unsigned, 10)).toBe(winName(original, 10));
  });

  it("sets one style: regular, not bold, no signature table left", () => {
    const t = readTables(regular);
    expect(view(t.get("OS/2")!).getUint16(62) & 0x61).toBe(0x40);
    expect(view(t.get("head")!).getUint16(44) & 0x3).toBe(0);
    expect(t.has("DSIG")).toBe(false);
  });

  it("names and marks an italic as italic, in every place a system reads it", () => {
    const italic = fontMaker(hb, { original, category: null, axes })({ wght: 500 }, { family: "Fraunces Fontbend", style: "Italic" }).bytes;
    expect(winName(italic, 1)).toBe("Fraunces Fontbend");
    expect(winName(italic, 2)).toBe("Italic");
    expect(winName(italic, 4)).toBe("Fraunces Fontbend Italic");
    expect(winName(italic, 6)).toBe("FrauncesFontbend-Italic");
    const t = readTables(italic);
    expect(view(t.get("OS/2")!).getUint16(62) & 0x261).toBe(0x01); // fsSelection: ITALIC, not BOLD, REGULAR or OBLIQUE
    expect(view(t.get("head")!).getUint16(44) & 0x3).toBe(0x2); // macStyle: italic, not bold
  });

  it("links the four styles of a family under one name, and lists the other weights beside them", () => {
    const make = fontMaker(hb, { original, category: null, axes }), one = (style: Style, code = "", wght = 400) => make({ wght }, { family: "My Fraunces", style, code, linked: true }).bytes;
    const bits = (font: Uint8Array) => { const t = readTables(font); return [view(t.get("OS/2")!).getUint16(62) & 0x261, view(t.get("head")!).getUint16(44) & 0x3, view(t.get("OS/2")!).getUint16(4)]; };
    const bold = one("Bold", "", 700), slanted = one("Bold Italic", "", 700), black = one("Italic", "Black", 900);
    expect([bits(one("Regular")), bits(bold), bits(slanted), bits(black)]).toEqual([[0x40, 0, 400], [0x20, 1, 700], [0x21, 3, 700], [0x01, 2, 900]]);
    expect([1, 2, 4, 6].map((id) => winName(bold, id))).toEqual(["My Fraunces", "Bold", "My Fraunces Bold", "MyFraunces-Bold"]);
    expect([1, 2, 6].map((id) => winName(slanted, id))).toEqual(["My Fraunces", "Bold Italic", "MyFraunces-BoldItalic"]);
    expect([1, 2, 6, 16, 17].map((id) => winName(black, id))).toEqual(["My Fraunces Black", "Italic", "MyFraunces-BlackItalic", "My Fraunces", "Black Italic"]);
  });

  it("names a moved font by its settings, so Windows keeps each download apart", () => {
    const black = fontMaker(hb, { original, category: null, axes })({ wght: 1100, opsz: 72 }, { family: "My Fraunces", style: "Regular", code: "wght1100 opsz72" }).bytes;
    expect(winName(black, 1)).toBe("My Fraunces wght1100 opsz72");
    expect(winName(black, 2)).toBe("Regular");
    expect(winName(black, 4)).toBe("My Fraunces wght1100 opsz72");
    expect(winName(black, 6)).toBe("MyFraunces-wght1100opsz72");
    // Apps that read typographic names group every download of the family and show the settings as the style.
    expect(winName(black, 16)).toBe("My Fraunces");
    expect(winName(black, 17)).toBe("wght1100 opsz72");
    const italic = fontMaker(hb, { original, category: null, axes })({ wght: 500 }, { family: "My Fraunces", style: "Italic", code: "wght500" }).bytes;
    expect([1, 2, 4, 6, 16, 17].map((id) => winName(italic, id))).toEqual(["My Fraunces wght500", "Italic", "My Fraunces wght500 Italic", "MyFraunces-wght500", "My Fraunces", "wght500 Italic"]);
  });

  it("stops a damaged font file with a sentence the user can act on", () => {
    for (const bytes of [new Uint8Array(0), new Uint8Array(1000).fill(7), original.slice(0, original.length / 2)]) {
      let error: unknown;
      try { fontMaker(hb, { original: bytes, category: null, axes })({ wght: 500 }, names); } catch (e) { error = e; }
      expect(error).toBeInstanceOf(BuildError);
      expect((error as BuildError).code).toBe("FONT_DAMAGED");
      expect((error as BuildError).message).toBe("The font file arrived damaged. Reload the page and try again.");
    }
  });

  it("stretches the font for a value past its range", () => {
    const heavy = fontMaker(hb, { original, category: null, axes })({ wght: 1300 }, names).bytes;
    const black = fontMaker(hb, { original, category: null, axes })({ wght: 900 }, names).bytes;
    expect(readTables(heavy).has("fvar")).toBe(false);
    expect(view(readTables(heavy).get("OS/2")!).getUint16(4)).toBe(1000); // usWeightClass stops at 1000
    expect(readTables(heavy).get("glyf")).not.toEqual(readTables(black).get("glyf"));
    expect(checksumOk(heavy)).toBe(true);
  });

  it("draws Width and Slant of added axes into the letters, at the weight that keeps the stems: the mapped instance, as transformFont makes it", () => {
    const withAdded = [...axes, ...SYNTHETIC_AXES];
    // Letter dots as drawn (DOTP 0): Fraunces's would be lifted on the stretched font (core/dots).
    const pins = { wght: 500, wdth: 80, slnt: -10, DOTP: 0 };
    const made = fontMaker(hb, { original, category: null, axes: withAdded })(pins, names).bytes;
    const wght = balanceSettings(withAdded, pins, () => stretched).wght as number;
    expect(wght).toBeGreaterThan(500); // narrower letters, thinner stems, so a heavier weight
    const t = { ...slant(original, 10), a: 0.8 };
    const want = hb.instance(transformFont(original, t), { wght });
    expect(readTables(made).has("fvar")).toBe(false);
    const plain = readTables(want);
    ownWidths(plain);
    expect(readTables(made).get("glyf")).toEqual(sharpen(plain).get("glyf"));
    expect(readTables(made).get("hmtx")).toEqual(plain.get("hmtx"));
    expect(() => fontMaker(hb, { original, category: null, axes: withAdded })({ wdth: [80, 120] }, names)).toThrow(/only be set to one value/);
  });

  it("gives a download the instructions that keep small text sharp, but not one with an effect", () => {
    const make = fontMaker(hb, { original, category: null, axes });
    for (const settings of [{ wght: 500 }, { wght: [300, 700] as const }]) expect([...readTables(make(settings, names).bytes).keys()]).toEqual(expect.arrayContaining(["fpgm", "prep", "cvt "]));
    expect(readTables(make({ wght: 500 }, names, "basic", { effect: readEffect("outline.28")! }).bytes).has("fpgm")).toBe(false);
  });

  it.each(catalogFiles)("starts every letter of %s where its side bearing says, accented ones too, however it was drawn", (_, file) => {
    const wrong = (font: Uint8Array) => {
      const t = readTables(font), count = view(t.get("maxp")!).getUint16(4), out: number[] = [];
      for (let g = 0; g < count; g++) {
        const points = outline(t, g)?.points ?? [];
        if (!points.length) continue;
        const left = Math.min(...points.map((p) => p.x)), box = view(glyphData(t, g)!).getInt16(2);
        // HarfBuzz rounds a scaled part's place and its box apart: 1.03 units in Fraunces as it ships.
        if (Math.abs(left - box) > 1.5 || Math.abs(left - view(t.get("hmtx")!).getInt16(lsbOffset(t.get("hhea")!, g))) > 1.5) out.push(g);
      }
      return out;
    };
    const s = slant(file, 10), leaning = transformFont(file, { a: 0.9, b: s.b, c: s.c });
    expect(wrong(file)).toEqual([]);
    expect(wrong(leaning)).toEqual([]);
    expect(wrong(hb.instance(leaning, {}))).toEqual([]);
    const bold = axesOf(file).includes("wght") ? { wght: 700 } : {};
    expect(wrong(hb.instance(leaning, bold))).toEqual([]);
    expect(wrong(hb.instance(leaning, {}, axesOf(file).includes("wght") ? { wght: [500, 700] } : {}))).toEqual([]);
    expect(wrong(hb.instance(leaning, {}, {}, [0x41, 0xc7, 0x11e, 0x25]))).toEqual([]);
    // The accented letters drawn with a letter taken from another font, or moved by the user.
    const mixed = tweakLetters(mixLetters(file, [{ bytes: original, chars: "agR" }]), { n: { size: 90, width: 120, up: 30, left: -20, right: 0 }, E: { size: 100, width: 100, up: 0, left: 60, right: 0 } });
    expect(wrong(mixed)).toEqual([]);
    expect(wrong(hb.instance(mixed, bold))).toEqual([]);
    expect(wrong(hb.instance(mixed, {}, axesOf(file).includes("wght") ? { wght: [500, 700] } : {}))).toEqual([]);
  });

  it("keeps an axis variable when a range is chosen", () => {
    const font = fontMaker(hb, { original, category: null, axes })({ wght: [400, 700] }, names).bytes;
    const fvar = readTables(font).get("fvar")!;
    const v = view(fvar);
    const first = v.getUint16(4), size = v.getUint16(10);
    const ranges = Array.from({ length: v.getUint16(8) }, (_, i) => String.fromCharCode(...fvar.subarray(first + i * size, first + i * size + 4)) + " " + v.getInt32(first + i * size + 4) / 65536 + "-" + v.getInt32(first + i * size + 12) / 65536);
    expect(ranges).toEqual(["wght 400-700"]);
    expect(winName(font, 25)).toBe("FrauncesFontbend");
  });

  it("leaves Windows only the typed family to name the font by", () => {
    // DirectWrite and GDI add a STAT value's name to the family ("My Fraunces 72pt") unless it is elidable.
    const pinnedNames = (font: Uint8Array) => {
      const t = readTables(font), stat = t.get("STAT");
      if (!stat) return [];
      const fvar = t.get("fvar");
      const v = view(stat), axisSize = v.getUint16(4), axesAt = v.getUint32(8), valuesAt = v.getUint32(14);
      const tags = Array.from({ length: v.getUint16(6) }, (_, i) => String.fromCharCode(...stat.subarray(axesAt + i * axisSize, axesAt + i * axisSize + 4)));
      const variable = new Set(fvar ? Array.from({ length: view(fvar).getUint16(8) }, (_, i) => String.fromCharCode(...fvar.subarray(view(fvar).getUint16(4) + i * view(fvar).getUint16(10)).subarray(0, 4))) : []);
      return Array.from({ length: v.getUint16(12) }, (_, i) => valuesAt + v.getUint16(valuesAt + i * 2)).flatMap((at) => {
        const format = v.getUint16(at);
        const axes = format === 4 ? Array.from({ length: v.getUint16(at + 2) }, (_, k) => v.getUint16(at + 4 + k * 6)) : [v.getUint16(at + 2)];
        const flags = v.getUint16(format === 4 ? at + 4 + axes.length * 6 : at + 4);
        return (flags & 0x2) === 0 && axes.some((a) => !variable.has(tags[a]!)) ? [axes.map((a) => tags[a]).join("+")] : [];
      });
    };
    expect(pinnedNames(regular)).toEqual([]);
    expect(pinnedNames(fontMaker(hb, { original, category: null, axes })({ wght: 1300, opsz: 72 }, names).bytes)).toEqual([]);
    expect(pinnedNames(fontMaker(hb, { original, category: null, axes })({ wght: [400, 700], opsz: 72 }, names).bytes)).toEqual([]);
  });

  it("reports HarfBuzz refusing a value in the user's words", () => {
    expect(() => fontMaker(hb, { original, category: null, axes })({ wght: [700, 400] as unknown as [number, number] }, names)).toThrow(/could not be made/);
  });
});

describe("postScriptName", () => {
  it("keeps only letters and digits of the family, at most 63 characters", () => {
    expect(postScriptName("Fraunces Fontbend 2", "Italic")).toBe("FrauncesFontbend2-Italic");
    expect(postScriptName("Çok güzel", "Regular")).toBe("Cokguzel-Regular");
    expect(postScriptName("#$%", "Regular")).toBe("Fontbend-Regular");
    expect(postScriptName("x".repeat(80), "Regular")).toHaveLength(63);
  });
  it("writes accented Latin letters as their plain letters and drops other scripts", () => {
    expect(postScriptName("Çığ Sans", "Regular", "wght700")).toBe("CigSans-wght700");
    expect(postScriptName("İstanbul Señor Łódź", "Regular")).toBe("IstanbulSenorLodz-Regular");
    expect(postScriptName("Weiß Øre Æon", "Regular")).toBe("WeissOreAEon-Regular");
    expect(postScriptName("Мой Roboto Flex", "Regular", "wght700")).toBe("RobotoFlex-wght700");
    expect(postScriptName("Шрифт", "Regular", "wght700")).toBe("Fontbend-wght700");
    expect(postScriptName("Çığ Señor Łódź Шрифт 2", "Italic")).toMatch(/^[A-Za-z0-9-]+$/);
  });
  it("spells the settings out, and gives a code too long for 63 characters a digest of its own", () => {
    expect(postScriptName("My Fraunces", "Regular", "wght1100 opsz72")).toBe("MyFraunces-wght1100opsz72");
    const long = (w: number) => `wght${w} wdth75 opsz72 GRAD-200 XOPQ27 YOPQ25 XTRA323 YTUC528 YTLC416`;
    const [a, b] = [postScriptName("My Roboto Flex", "Regular", long(700)), postScriptName("My Roboto Flex", "Regular", long(701))];
    expect(a.length).toBeLessThanOrEqual(63);
    expect(a).toMatch(/^MyRobotoFlex-[0-9A-F]{4}$/);
    expect(a).not.toBe(b);
  });
});

describe("fontMaker with Serifs and Softness", () => {
  // Small fonts, so drawing takes a fraction of a second; Sono has no Width of its own.
  const fontCase = (id: string) => {
    const font = parseCatalog(data).fonts.find((f) => f.id === id)!;
    const shipped = catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
    const preview = previewFont(shipped, font.axes, font.category, drawnTags(font.axes));
    const source = { original: shipped, axes: font.axes, category: font.category };
    // One maker for every setting, as the download worker keeps it while the user moves the sliders.
    const maker = fontMaker(hb, source);
    const make = (settings: Record<string, AxisSetting>) => maker(settings, names).bytes;
    let stretched: Uint8Array | null = null;
    /** Every axis's value as the preview draws these settings, the weight balanced as ui/drawn balances it. */
    const values = (settings: Record<string, number>) => ({
      ...Object.fromEntries(font.axes.filter((a) => (a.synthetic !== "switch" && a.synthetic !== "dot") || axesOf(readTables(preview).get("fvar")!).includes(a.tag)).map((a) => [a.tag, a.default])),
      ...balanceSettings(font.axes, settings, () => (stretched ??= previewFont(shipped, font.axes, font.category, []))),
    }) as Record<string, number>;
    /** Each letter's largest gap between the made font and the preview font. */
    const gaps = (settings: Record<string, number>) => {
      const want = new Map(drawn(hb.instance(preview, values(settings))).map(({ c, g }) => [c, g]));
      return drawn(make(settings)).map(({ c, g, source }) => ({ c, gap: outlineGap(g, want.get(c)!), composite: source.kind === "composite" }));
    };
    /**
     * The letters drawn farther from the preview than rounding explains. Each font rounds every
     * point to whole units on its own, so a point may lie a unit apart on each axis; a composite's
     * parts are placed by rounded offsets too, so a composite may keep the gap it has without
     * Serifs and Softness, plus the unit on each axis its parts' own points may round by. An axis the
     * font lacks (Sono's Width) is drawn differently in each: the made font scales a rounded instance
     * and rounds again, the preview adds tuples whose deltas each round to whole units, so there each
     * may stray a unit more on each axis (Sono K at Softness 100, Width 85: 383 and 385, the exact
     * place 383.85).
     */
    const apart = (settings: Record<string, number>) => {
      const plain = Object.fromEntries(Object.entries(settings).filter(([tag]) => tag !== "SERF" && tag !== "SOFT"));
      const before = new Map(gaps(plain).map((g) => [g.c, g.gap]));
      const lacks = font.axes.some((a) => a.synthetic === "map" && settings[a.tag] !== undefined && settings[a.tag] !== a.default);
      const unit = lacks ? 2 * Math.SQRT2 : Math.SQRT2;
      return gaps(settings).filter((g) => g.gap > (g.composite ? before.get(g.c)! + unit : unit) + 1e-9).map((g) => `${g.c} ${g.gap.toFixed(2)}`);
    };
    return { font, source, make, values, apart };
  };
  const instrument = fontCase("instrument-sans"), sono = fontCase("sono");

  it("makes the same file from what it kept as from the font drawn anew", () => {
    // Drawn, plain, past the weight range, and drawn again with a Width the font has.
    for (const settings of [{ SERF: 60, SOFT: 40 }, { wght: 600 }, { SERF: 60, wght: 900 }, { SOFT: 100, wdth: 80 }]) {
      expect(instrument.make(settings)).toEqual(fontMaker(hb, instrument.source)(settings, names).bytes);
    }
  });

  it("draws the letters as the preview draws them", () => {
    expect(instrument.apart({ SERF: 60, SOFT: 40, wght: 600 })).toEqual([]);
    expect(instrument.apart({ SERF: 100, SOFT: 100, wdth: 80, wght: 300 })).toEqual([]);
    // Softness alone rounds corners by the edges Serifs' points would shorten, as the preview draws both.
    expect(instrument.apart({ SOFT: 100 })).toEqual([]);
  });

  it("draws them at the weight the preview balances a Width the font lacks with", () => {
    const settings = { SOFT: 100, wdth: 85 };
    expect(sono.values(settings).wght).not.toBe(sono.font.axes.find((a) => a.tag === "wght")!.default);
    expect(sono.apart(settings)).toEqual([]);
  });

  it("says how tall the letters stand once their heights moved, and keeps the tallest whole", () => {
    const told = (settings: Record<string, AxisSetting>) => {
      const t = readTables(instrument.make(settings)), v = view(t.get("OS/2")!);
      return { small: v.getInt16(86), capital: v.getInt16(88), room: v.getUint16(74) - view(t.get("head")!).getInt16(42), axes: t.has("fvar") ? axesOf(t.get("fvar")!) : [] };
    };
    const was = told({}), now = told({ YTLC: 110, YTUC: 130 });
    expect(now).toMatchObject({ small: Math.round(was.small * 1.1), capital: Math.round(was.capital * 1.3), axes: [] });
    expect(now.room).toBeGreaterThanOrEqual(0);
    expect(told({ YTLC: [75, 120] })).toMatchObject({ small: was.small, axes: ["YTLC"] });
    // A slider that no longer reaches the font's own height starts nearest to it, and its tallest place is left room for.
    const high = instrument.make({ YTUC: [115, 130] }), top = view(readTables(hb.instance(high, { YTUC: 130 })).get("head")!).getInt16(42);
    expect(told({ YTUC: [115, 130] }).capital).toBe(Math.round(was.capital * 1.15));
    expect(view(readTables(high).get("OS/2")!).getUint16(74)).toBeGreaterThanOrEqual(top);
  });

  it("leaves no two points of a contour on each other", () => {
    const stacked = (bytes: Uint8Array) => drawn(bytes).reduce((n, { g }) => n + g.points.filter((p, i) => {
      const q = g.points[i + 1];
      return q && !g.ends.includes(i) && p.x === q.x && p.y === q.y;
    }).length, 0);
    const plain = stacked(instrument.make({}));
    expect(stacked(instrument.make({ SERF: 60 }))).toBe(plain);
    expect(stacked(instrument.make({ SOFT: 40 }))).toBe(plain);
    // Serifs folded into a serif font's stems.
    const fraunces = fontCase("fraunces");
    expect(stacked(fraunces.make({ SERF: -100, wght: 900 }))).toBe(stacked(fraunces.make({ wght: 900 })));
  });

  it("pins Serifs and Softness, leaves them out at their defaults, and keeps them as sliders over a range", () => {
    const fvarTags = (bytes: Uint8Array) => {
      const fvar = readTables(bytes).get("fvar");
      return fvar ? Array.from({ length: view(fvar).getUint16(8) }, (_, k) => tagAt(fvar, view(fvar).getUint16(4) + k * view(fvar).getUint16(10))) : [];
    };
    expect(fvarTags(instrument.make({ SERF: 60, SOFT: 40, wght: [400, 600] }))).toEqual(["wght"]);
    expect(instrument.make({ SERF: 0, SOFT: 0, wght: 600 })).toEqual(instrument.make({ wght: 600 }));
    // Kept as a slider, Serifs stays in the file over the range chosen.
    const kept = fvarTags(instrument.make({ SERF: [0, 50], wght: 600 }));
    expect(kept).toContain("SERF");
    expect(kept).not.toContain("SOFT");
  });
});

describe("menuFamily", () => {
  it("shows the family and the settings, within the 31 characters Windows' menus read", () => {
    expect(menuFamily("My Fraunces", "")).toBe("My Fraunces");
    expect(menuFamily("My Fraunces", "wght1100 opsz72")).toBe("My Fraunces wght1100 opsz72");
    const [a, b] = [menuFamily("My Roboto Flex", "wght700 wdth75 opsz72"), menuFamily("My Roboto Flex", "wght700 wdth75 opsz73")];
    expect(a).toMatch(/^My Roboto Flex [0-9A-F]{4}$/);
    expect(a).not.toBe(b);
    expect(menuFamily("x".repeat(31), "wght700")).toHaveLength(31);
  });
});
