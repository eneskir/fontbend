import { describe, expect, it } from "vitest";
import { withSynthetic } from "./axis";
import { BLANK_SHA256 } from "./blank";
import type { CatalogFont } from "./catalog";
import { useLang } from "../i18n";
import { OFL_TERMS } from "./names";
import { choseOfl, defaultFamily, downloadFiles, fileStem, isOfl, licenseText, licenseTitle, makerInfo, rightsOf, saleOf, madeNames, menuName, nameHint, titled, ownTerms } from "./download";
import { isSloped, settingsCode } from "./settingsCode";
import { crc32, makeZip } from "./zip";

const roboto = [
  { tag: "wght", min: 100, default: 400, max: 1000 },
  { tag: "wdth", min: 25, default: 100, max: 151 },
  { tag: "slnt", min: -10, default: 0, max: 0 },
];
const font = { family: "Roboto Flex", trademark: false } as CatalogFont;

describe("settingsCode", () => {
  it("writes every moved axis by tag and value, common axes first", () => {
    expect(settingsCode(roboto, { wdth: 75, wght: 700, slnt: -10 })).toBe("wght700 wdth75 slnt-10");
    expect(settingsCode([{ tag: "opsz", min: 9, default: 9, max: 144 }, ...roboto], { opsz: 72, wght: 1100 })).toBe("wght1100 opsz72");
  });
  it("leaves out axes at their default, so an unmoved font has no code", () => {
    expect(settingsCode(roboto, {})).toBe("");
    // Serifs and Softness Fontbend adds come last.
    expect(settingsCode(withSynthetic(roboto, true), { SERF: -40, SOFT: 60, wght: 700 })).toBe("wght700 SERF-40 SOFT60");
    expect(settingsCode(roboto, { wght: 400, wdth: 75 })).toBe("wdth75");
    expect(settingsCode([{ tag: "wght", min: 100, default: 900, max: 900 }], { wght: 900 })).toBe("");
  });
  it("keeps two decimals and writes a range from end to end", () => {
    expect(settingsCode([{ tag: "CASL", min: 0, default: 0, max: 1 }], { CASL: 0.333333 })).toBe("CASL0.33");
    expect(settingsCode(roboto, { wght: [300, 700] })).toBe("wght300-700");
  });
  it("gives two settings two codes, also when they differ by a fraction", () => {
    expect(settingsCode(roboto, { wght: 700.5 })).not.toBe(settingsCode(roboto, { wght: 700 }));
  });
});

describe("isSloped", () => {
  it("leans with any slant or an italic axis past its middle", () => {
    expect(isSloped(roboto, { slnt: -10 })).toBe(true);
    expect(isSloped(roboto, {})).toBe(false);
    expect(isSloped([{ tag: "ital", min: 0, default: 0, max: 1 }], { ital: 1 })).toBe(true);
  });
});

describe("a font file the user opened", () => {
  const opened = (license: "ofl" | "reserved" | "unknown") => ({ ...font, local: { sha256: "ab".repeat(32), fileName: "Sample.ttf", license } }) as CatalogFont;
  it("is signed and ships OFL.txt only when its license is OFL", () => {
    const one = new Uint8Array([1]);
    expect(madeNames(opened("ofl"), "", roboto, {}).signed).toBe(true);
    expect(madeNames(opened("reserved"), "", roboto, {}).signed).toBe(true);
    const unknown = madeNames(opened("unknown"), "", roboto, {});
    expect(unknown.signed).toBe(false);
    expect(downloadFiles([{ names: unknown, ttf: one }], null).map((f) => f.name)).toEqual([`${fileStem(unknown)}.ttf`]);
  });
  it("keeps the style it already is: a bold italic is saved as one", () => {
    const axes = [{ tag: "wght", min: 100, default: 700, max: 900, synthetic: "weight" }] as unknown as typeof roboto;
    const own = (style: object) => ({ ...font, family: "Sample", local: { sha256: "ab".repeat(32), fileName: "Sample.ttf", license: "ofl", ...style } }) as CatalogFont;
    const named = (style: object, at: Record<string, number> = {}, linked?: { weights: boolean }) => {
      const names = madeNames(own(style), "Mine", axes, at, {}, undefined, undefined, linked);
      return [names.style, fileStem(names)];
    };
    expect(named({ bold: true, italic: true })).toEqual(["Bold Italic", "Mine-BoldItalic"]);
    expect(named({ bold: true })).toEqual(["Bold", "Mine-Bold"]);
    expect(named({ italic: true })).toEqual(["Italic", "Mine-Italic"]);
    expect(named({})).toEqual(["Regular", "Mine-Regular"]);
    // Its settings are said too, so the four styles of one family do not take each other's file name.
    expect(named({ bold: true, italic: true }, { wght: 800 })).toEqual(["Bold Italic", "Mine-wght800BoldItalic"]);
    expect(named({ bold: true }, { wght: 400 })).toEqual(["Regular", "Mine-wght400"]);
    // In a family with every weight, the weight says it.
    expect(named({ bold: true, italic: true }, { wght: 400 }, { weights: true })).toEqual(["Italic", "Mine-Italic"]);
    expect(named({ bold: true }, {}, { weights: true })).toEqual(["Bold", "Mine-Bold"]);
    expect(named({ bold: true }, {}, { weights: false })).toEqual(["Bold", "Mine-Bold"]);
  });
  it("goes with OFL.txt whatever its own license is once letters of an OFL font are in it", () => {
    const mixed = { ...opened("unknown"), mixed: { families: { fraunces: "Fraunces" }, credits: { fraunces: "Copyright 2018 The Fraunces Project Authors" } } } as unknown as CatalogFont;
    expect([font, opened("ofl"), opened("reserved"), opened("unknown"), mixed].map(isOfl)).toEqual([true, true, true, false, true]);
    expect(licenseText(mixed)).toBe("License unknown. Use the font only as its license allows. Letters from Fraunces are under the OFL. Include OFL.txt and never sell the font alone.");
  });
  it("says a font drawn from nothing may be sold, unless letters of an open font are in it", () => {
    const drawn = { ...font, local: { sha256: BLANK_SHA256, fileName: "Blank.ttf", license: "own" } } as CatalogFont;
    expect([licenseText(drawn), isOfl(drawn)]).toEqual(["This font is yours. You can sell it.", false]);
    const mixed = { ...drawn, mixed: { families: { inter: "Inter" }, credits: { inter: "Copyright 2016 The Inter Project Authors" } } } as unknown as CatalogFont;
    expect([licenseText(mixed), isOfl(mixed)]).toEqual(["Letters from Inter are under the OFL. Include OFL.txt and never sell the font alone.", true]);
    // A font made here that someone sent: it is its maker's.
    expect(licenseText({ ...drawn, local: { ...drawn.local!, sha256: "ab".repeat(32) } })).toBe("Drawn in Fontbend. Its maker decides how it may be used.");
  });
  it("tells what it may be used for by its strictest part", () => {
    const local = (license: string, sha256 = "ab".repeat(32)) => ({ ...font, local: { sha256, fileName: "Sample.ttf", license } }) as CatalogFont;
    const withInter = (f: CatalogFont) => ({ ...f, mixed: { base: f, families: { inter: "Inter" }, credits: { inter: "Copyright 2016 The Inter Project Authors" } } }) as unknown as CatalogFont;
    const ours = { ...font, own: true } as CatalogFont, drawn = local("own", BLANK_SHA256);
    expect([drawn, ours, local("free")].map(rightsOf)).toEqual(["yours", "yours", "yours"]);
    expect([font, local("ofl"), local("reserved"), withInter(ours), withInter(drawn)].map(rightsOf)).toEqual(["free", "free", "free", "free", "free"]);
    expect([local("personal"), withInter(local("personal"))].map(rightsOf)).toEqual(["personal", "personal"]);
    expect([local("unknown"), local("own"), withInter(local("unknown")), withInter(local("own"))].map(rightsOf)).toEqual(["ask", "ask", "ask", "ask"]);
    expect([saleOf(local("personal")), licenseTitle(local("personal"))]).toEqual([{ may: false, why: "personal" }, "Personal use only"]);
  });

  it("tells whether it may be sold, and why not", () => {
    const drawn = { ...font, local: { sha256: BLANK_SHA256, fileName: "Blank.ttf", license: "own" } } as CatalogFont, ours = { ...font, own: true } as CatalogFont;
    const withInter = (f: CatalogFont) => ({ ...f, mixed: { base: f, families: { inter: "Inter", "moonrind-sans": "Moonrind Sans" }, credits: { inter: "Copyright 2016 The Inter Project Authors", "moonrind-sans": "" } } }) as unknown as CatalogFont;
    expect([drawn, ours].map(saleOf)).toEqual([{ may: true }, { may: true }]);
    expect(saleOf(font)).toEqual({ may: false, why: "ofl", families: [font.family] });
    expect([drawn, ours].map((f) => saleOf(withInter(f)))).toEqual([{ may: false, why: "ofl", families: ["Inter"] }, { may: false, why: "ofl", families: ["Inter"] }]);
    expect([opened("unknown"), { ...drawn, local: { ...drawn.local!, sha256: "ab".repeat(32) } }].map(saleOf)).toEqual([{ may: false, why: "unknown" }, { may: false, why: "maker" }]);
    // An open font's letters count even where both carry the same copyright line, or the base's own license is not known.
    const line = "Copyright 2016 The Inter Project Authors", same = { ...withInter(ours), copyright: line } as CatalogFont;
    expect([saleOf(same), isOfl(same)]).toEqual([{ may: false, why: "ofl", families: ["Inter"] }, true]);
    expect(saleOf(withInter(opened("unknown")))).toEqual({ may: false, why: "ofl", families: ["Inter"] });
    expect([ours, withInter(ours)].map((f) => licenseTitle(f))).toEqual(["Free to sell", "Free for commercial work (SIL OFL 1.1)"]);
  });
  it("lets its maker put a font of their own under the OFL, and no one change the terms of another's", () => {
    const about = { designer: "Firstname Lastname", url: "https://example.com", license: "OFL" } as const;
    const ours = { ...font, own: true } as CatalogFont, mixed = { ...ours, mixed: { base: ours, families: { inter: "Inter" }, credits: { inter: "Copyright 2016 The Inter Project Authors" } } } as unknown as CatalogFont;
    expect([ours, mixed, font, opened("unknown")].map((f) => choseOfl(f, about))).toEqual([true, true, true, false]);
    expect(makerInfo(ours, about)).toMatchObject({ designer: "Firstname Lastname", ...OFL_TERMS });
    expect(makerInfo(opened("unknown"), about)).toEqual({ designer: "Firstname Lastname", url: "https://example.com" });
    expect(licenseTitle(ours, about)).toBe("Free for commercial work (SIL OFL 1.1)");
    // Without their choice, or with no one to give it, an open font and a mix with one are under the OFL all the same.
    expect([font, mixed, ours].map(isOfl)).toEqual([true, true, false]);
    expect(choseOfl(ours, { license: "OFL" })).toBe(false);
  });
  it("says when the made font needs a name of its own; a trademark is said at the name field instead", () => {
    const rights = "Free for any project. Keep the copyright lines in the font and never sell the file alone.";
    const marked = (f: CatalogFont) => ({ ...f, trademark: true });
    expect(licenseText(font)).toBe(rights);
    expect(licenseText(opened("ofl"))).toBe(licenseText(font));
    expect(licenseText(marked(font))).toBe(rights);
    expect(licenseText(marked(opened("reserved")))).toBe(`${rights} Your font needs a name of its own.`);
    expect(licenseText(marked(opened("unknown")))).toBe("License unknown. Use the font only as its license allows.");
  });
  it("names a trademark under the name field, and only where the name may be kept", () => {
    const marked = (f: CatalogFont) => ({ ...f, trademark: true });
    expect(nameHint(marked(font))).toBe("Roboto Flex is a trademark, so give your font another name.");
    expect(nameHint(font)).toBeNull();
    // A renamed file still carries the notice of the font it came from.
    expect(nameHint({ ...marked(opened("ofl")), family: "My Sans", mark: "Roboto" })).toBe("Roboto is a trademark, so give your font another name.");
    expect(nameHint({ ...marked(opened("ofl")), mark: null })).toBeNull();
    expect(nameHint(marked(opened("reserved")))).toBeNull();
    expect(nameHint(marked(opened("unknown")))).toBeNull();
  });
  it("suggests the font's kind in place of a trademark the license doesn't cover", () => {
    const marked = (f: CatalogFont) => ({ ...f, trademark: true });
    const sans = { ...font, category: "sans" } as CatalogFont;
    expect(defaultFamily(marked(sans))).toBe("My Sans");
    expect(defaultFamily(marked({ ...font, category: "serif" }))).toBe("My Serif");
    expect(defaultFamily(marked({ ...font, category: null }))).toBe("My Font");
    expect(defaultFamily(marked(opened("unknown")))).toBe(`My ${font.family}`);
    expect(defaultFamily(font)).toBe(`My ${font.family}`);
    useLang("tr");
    try { expect(defaultFamily(marked(sans))).toBe("Benim Sans"); } finally { useLang("en"); }
  });
  it("drops a Reserved Font Name from the suggested name", () => {
    expect(defaultFamily(opened("reserved"))).toBe("My Font");
    expect(defaultFamily(opened("ofl"))).toBe(defaultFamily(font));
  });
  it("suggests the name in the interface's language, within the name limit", () => {
    useLang("tr");
    try {
      expect(defaultFamily(font)).toBe(`Benim ${font.family}`);
      expect(defaultFamily(opened("reserved"))).toBe("Benim Fontum");
      expect(madeNames({ ...font, family: "A".repeat(30) }, "", roboto, {}).family).toHaveLength(31);
    } finally { useLang("en"); }
  });
});

describe("madeNames", () => {
  it("suggests My <family> when the name is empty and tidies spaces", () => {
    expect(madeNames(font, "  ", roboto, {}).family).toBe(defaultFamily(font));
    expect(madeNames(font, "  Big   Sign ", roboto, {}).family).toBe("Big Sign");
    expect(madeNames(font, "x".repeat(40), roboto, {}).family).toHaveLength(31);
  });
  it("groups a leaning font as Italic and names its file in full", () => {
    const n = madeNames(font, "My Roboto Flex", roboto, { wdth: 75, wght: 700, slnt: -10 });
    expect(n.style).toBe("Italic");
    expect(fileStem(n)).toBe("MyRobotoFlex-wght700wdth75slnt-10");
    expect(fileStem(madeNames(font, "My Roboto Flex", roboto, {}))).toBe("MyRobotoFlex-Regular");
    const one = new Uint8Array(1);
    expect(downloadFiles([{ names: n, ttf: one, woff2: one }], { name: "OFL.txt", bytes: one }).map((f) => f.name)).toEqual(["MyRobotoFlex-wght700wdth75slnt-10.ttf", "MyRobotoFlex-wght700wdth75slnt-10.woff2", "OFL.txt"]);
    expect(downloadFiles([{ names: n, woff2: one }], { name: "OFL.txt", bytes: one }).map((f) => f.name)).toEqual(["MyRobotoFlex-wght700wdth75slnt-10.woff2", "OFL.txt"]);
  });
  it("tells whose the rights of a font of the maker's own are", () => {
    expect(ownTerms("Little Oven")).toBe("Little Oven\n\nThe maker of this font decides how it may be used, changed, shared and sold. Fontbend claims no rights to it.\n\nMade with Fontbend (fontbend.com)\n");
    expect(ownTerms("Little Oven", { designer: "Mira Type", url: "https://example.com", year: 2026 })).toMatch(/^Little Oven\nCopyright 2026 Mira Type [(]https:[/][/]example[.]com[)]\n\n/);
  });
  it("keeps the letters of the name in the file's name, in any script", () => {
    const stem = (typed: string, settings = {}) => fileStem(madeNames(font, typed, roboto, settings));
    expect(stem("Çığ Sans", { wght: 700 })).toBe("ÇığSans-wght700");
    expect(stem("Мой Roboto Flex", { wght: 700 })).toBe("МойRobotoFlex-wght700");
    expect(stem("Шрифт")).toBe("Шрифт-Regular");
    expect(stem("Señor Łódź")).toBe("SeñorŁódź-Regular");
    expect(stem("Cag" + String.fromCharCode(0x306) + "ri")).toBe("Cağri-Regular");
    const one = new Uint8Array(1);
    expect(downloadFiles([{ names: madeNames(font, "Çığ Sans", roboto, { wght: 700 }), ttf: one, woff2: one }], null).map((f) => f.name)).toEqual(["ÇığSans-wght700.ttf", "ÇığSans-wght700.woff2"]);
  });
  it("drops what a file name may not hold, and names a file with no letters Fontbend", () => {
    const stem = (typed: string) => fileStem(madeNames(font, typed, roboto, {}));
    expect(stem('a/b:c*d?"e<f>g|h\\i. j')).toBe("abcdefghij-Regular");
    expect(stem("#$%")).toBe("Fontbend-Regular");
  });
  it("keeps a file name within 63 characters by giving a long code its digest", () => {
    const wide = [...roboto, ...["GRAD", "XOPQ", "YOPQ", "XTRA", "YTUC", "YTLC"].map((tag) => ({ tag, min: 0, default: 0, max: 1000 }))];
    const long = fileStem(madeNames(font, "Çığ Sans", wide, { wght: 700, wdth: 75, slnt: -10, GRAD: 200, XOPQ: 27, YOPQ: 25, XTRA: 323, YTUC: 528, YTLC: 416 }));
    expect(long).toMatch(/^ÇığSans-[0-9A-F]{4}$/);
  });
});

/** Reads back every entry of a ZIP through its central directory. */
async function unzip(zip: Uint8Array) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
    const nameLength = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = zip.subarray(start, start + packed);
    const bytes = method === 8 ? new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()) : raw;
    out.push({ name, method, crc, size, bytes });
    at += 46 + nameLength;
  }
  return out;
}

describe("makeZip", () => {
  it("writes files that unzip back to the same bytes, deflated when that helps", async () => {
    const text = new TextEncoder().encode("Copyright line\n".repeat(200));
    const noise = Uint8Array.from({ length: 300 }, (_, i) => (i * 2654435761) >>> 24);
    const zip = await makeZip([{ name: "OFL.txt", bytes: text }, { name: "Çizgi.ttf", bytes: noise }], new Date(2026, 10, 22, 14, 30, 10));
    const [a, b] = await unzip(zip);
    expect(a!.name).toBe("OFL.txt");
    expect(a!.method).toBe(8);
    expect(a!.bytes).toEqual(text);
    expect(a!.crc).toBe(crc32(text));
    expect(b!.name).toBe("Çizgi.ttf");
    expect(b!.method).toBe(0);
    expect(b!.bytes).toEqual(noise);
  });
  it("shows a font downloaded alone under the name the user typed, with its weight's name", () => {
    const names = madeNames({ id: "x", family: "Roboto Flex", files: {} } as CatalogFont, "Marrow Lane", [], {});
    expect(menuName({ ...names, code: "wght654" })).toBe("Marrow Lane wght654");
    expect(menuName(titled({ ...names, code: "wght654" }))).toBe("Marrow Lane");
    expect(menuName(titled({ ...names, code: "Bold SOFT20", weight: 700 }))).toBe("Marrow Lane Bold");
  });
  it("matches the known CRC-32 check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});
