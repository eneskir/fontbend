/**
 * What the download holds: the made font under the name the user gave it, and the license it
 * keeps from the font it came from (OFL 1.1 has to travel with the font).
 */
import { t } from "../i18n";
import type { Axis } from "./axis";
import { BLANK_SHA256 } from "./blank";
import type { CatalogFont, Category } from "./catalog";
import { isItalic } from "./italic";
import { baseFont } from "./mixing";
import type { License } from "./open";
import { aboutGiven, infoOf, type About } from "./about";
import { SIGNATURE, cutTo, menuFamily, stemOf, type FontInfo, type Style } from "./names";
import type { AxisSetting, Look } from "./settings";
import { isSloped, settingsCode } from "./settingsCode";
import type { ZipEntry } from "./zip";
import { WEIGHT_NAMES } from "./axisNames";

/** A trademark the license doesn't cover: told under the name field (`nameHint`) and left out of the suggested name. */
const coversTrademark = (font: CatalogFont) => font.trademark && licenseKind(font) === "ofl";
const licenseKind = (font: CatalogFont): License => font.local?.license ?? (font.own ? "free" : "ofl");

/** The word a suggested name takes in place of a trademark; written the same in every language, as type names are. */
const KIND: Readonly<Record<Category, string>> = { sans: "Sans", serif: "Serif", slab: "Slab", display: "Display", mono: "Mono", handwriting: "Script" };

/**
 * The suggested name, in the interface's language. A Reserved Font Name may not go on a changed font, and a trademark
 * is outside the license, so such a font gets its kind in place of its name ("My Serif"). A font made in Fontbend from
 * nothing keeps the name it was given.
 */
export function defaultFamily(font: CatalogFont): string {
  if (font.local?.license === "reserved" || baseFont(font).local?.sha256 === BLANK_SHA256) return t("download.mineReserved");
  if (font.local?.license === "own") return font.family;
  return t("download.mine", { family: coversTrademark(font) ? (font.category ? KIND[font.category] : "Font") : font.family });
}

/**
 * What the Download panel says the license allows. OFL 1.1 lets a changed font keep the name
 * unless the name is reserved; trademark rights in a name are outside the license, so a trademark
 * is said where the name is typed (`nameHint`).
 */
export function licenseText(font: CatalogFont): string {
  const license = licenseKind(font);
  const taken = takenFrom(font);
  if (license === "free") return taken.length ? t("download.takenText", { families: taken.join(", ") }) : t("download.freeText");
  if (license === "unknown" || license === "personal" || license === "own") {
    const theirs = taken.length ? t("download.takenText", { families: taken.join(", ") }) : "";
    // Drawn from nothing here, it is the user's to sell, until a letter comes from an open font.
    const text = license === "unknown" ? t("download.unknownText") : license === "personal" ? t("download.personalText") : baseFont(font).local?.sha256 !== BLANK_SHA256 ? t("download.ownText") : isOfl(font) ? "" : t("download.yoursText");
    return [text, theirs].filter(Boolean).join(" ");
  }
  if (license === "reserved") return `${t("download.oflText")} ${t("download.reservedText")}`;
  return t("download.oflText");
}

/** The open fonts some of `font`'s letters come from; Fontbend's own ask for nothing. */
const takenFrom = (font: CatalogFont) => Object.entries(font.mixed?.families ?? {}).filter(([id]) => font.mixed!.credits[id]).map(([, family]) => family);

/**
 * Whether the made font may be sold by itself, and if not, why: it is an open font or holds letters of `families`, it
 * was drawn here by someone else, or its license can't be told.
 */
export type Sale = { readonly may: true } | { readonly may: false; readonly why: "ofl"; readonly families: readonly string[] } | { readonly may: false; readonly why: "maker" | "personal" | "unknown" };
export function saleOf(font: CatalogFont): Sale {
  const license = licenseKind(font), base = baseFont(font);
  if (isOfl(font)) return { may: false, why: "ofl", families: [...new Set([...(licensed(font) ? [base.family] : []), ...takenFrom(font)])] };
  if (license === "unknown" || license === "personal") return { may: false, why: license };
  return license === "own" && base.local?.sha256 !== BLANK_SHA256 ? { may: false, why: "maker" } : { may: true };
}

/** What someone may do with the font, by the strictest of its parts: open letters in a font of an unknown license leave it unknown. */
export type Rights = "yours" | "free" | "personal" | "ask";
export function rightsOf(font: CatalogFont): Rights {
  const license = licenseKind(font);
  if (license === "personal") return "personal";
  if (license === "unknown" || (license === "own" && baseFont(font).local?.sha256 !== BLANK_SHA256)) return "ask";
  return isOfl(font) ? "free" : "yours";
}

/** Whether its maker put the font under the OFL: theirs to do with a font of their own, and nothing new for one that is under it already; a font of someone else's terms keeps those. */
export const choseOfl = (font: CatalogFont, about: About): boolean => aboutGiven(about).license === "OFL" && ["yours", "free"].includes(rightsOf(font));

/** What `font`'s file says of its maker. */
export function makerInfo(font: CatalogFont, about: About): FontInfo {
  const { license, ...rest } = aboutGiven(about);
  return infoOf(license && choseOfl(font, about) ? { ...rest, license } : rest);
}

/** The maker's line of copyright; none without a name. */
export function makerLine(info: FontInfo): string | null {
  const by = info.designer?.trim(), url = info.url?.trim();
  return by ? `Copyright ${info.year ?? new Date().getFullYear()} ${by}${url ? ` (${url})` : ""}` : null;
}

/** The text that goes with a font whose maker holds its rights: one drawn here, or made from one of Fontbend's own. */
export function ownTerms(family: string, info: FontInfo = {}): string {
  return `${[family, makerLine(info)].filter(Boolean).join("\n")}

The maker of this font decides how it may be used, changed, shared and sold. Fontbend claims no rights to it.

${SIGNATURE}
`;
}

/** The title over that text: the OFL's wherever letters of an open font are, whoever drew the rest, and where its maker chose it. */
export function licenseTitle(font: CatalogFont, about: About = {}): string {
  const license = licenseKind(font);
  if (license === "unknown") return t("download.licenseUnknown");
  if (license === "personal") return t("rights.personal");
  return t(isOfl(font) || choseOfl(font, about) ? "download.licenseOfl" : license === "own" ? "download.licenseOwn" : "download.licenseFree");
}

/** Whether OFL.txt goes with the font: its own license is the OFL, or letters in it come from a font that has it. */
export const isOfl = (font: CatalogFont): boolean => licensed(font) || takenFrom(font).length > 0;
const licensed = (font: CatalogFont) => ["ofl", "reserved"].includes(licenseKind(font));

/** The line under the name field: the name that is a trademark the license doesn't cover. None where the name can't be kept, the license is unknown or the notice claims no name. */
export const nameHint = (font: CatalogFont): string | null => {
  const mark = font.mark === undefined ? font.family : font.mark;
  return mark && coversTrademark(font) ? t("download.trademarkHint", { family: mark }) : null;
};

/** The longest family name; Windows shows at most 31 characters in font menus. */
export const FAMILY_MAX = 31;

/** The name a project goes by everywhere: the one typed, else the suggestion. */
export const projectName = (font: CatalogFont, typed: string): string => cutTo(typed.trim().replace(/\s+/g, " ") || defaultFamily(font), FAMILY_MAX).trim();

/**
 * `code` is the settings the font was made at ("wght1100 opsz72"), empty when none moved.
 * `signed` writes "Made with Fontbend" in the description, left out for a font whose license Fontbend doesn't know.
 */
export type MadeNames = { readonly family: string; readonly style: Style; readonly code: string; /** What menus show after the family in place of the code. */ readonly menu?: string; readonly signed: boolean; readonly info?: FontInfo; readonly weight?: number; readonly linked?: boolean };
/** What is part of an alphabet's design, not another style of it, so its name doesn't tell of them. */
const DESIGN: readonly string[] = ["SERF", "SOFT", "DOTP", "DOTG", "DOTZ", "DOTS", "YTUC", "YTLC", "YTAS", "YTDE"];
/** How a font of a family download is named beside the others: by its lean and, with `weights`, by its weight. */
export type Linked = { readonly weights: boolean };

/**
 * The names a made font carries; an empty name falls back to the suggestion. `weight`: the family weight an alphabet
 * made from numbers is drawn at (core/family). A `linked` font is one of a family download: its lean and, with
 * `weights`, its weight are its style, and the code holds only what else moved, so apps find the family's bold and italic.
 */
export function madeNames(font: CatalogFont, typed: string, axes: readonly Axis[], settings: Readonly<Record<string, AxisSetting>>, look: Partial<Look> = {}, info?: FontInfo, weight?: number, linked?: Linked): MadeNames {
  const alphabet = baseFont(font).local?.sha256 === BLANK_SHA256;
  const spacing = alphabet ? [] : [look.tracking ? `trk${look.tracking}` : "", look.wordSpacing ? `wsp${look.wordSpacing}` : "", look.leading === null || look.leading === undefined ? "" : `lh${look.leading}`];
  const effect = look.effect ? [`${look.effect.id}${[...look.effect.values, ...(look.effect.colours ?? [])].join("-")}`] : [];
  const family = projectName(font, typed);
  // A font's own italic says so in its code too, so its file never takes the upright's name.
  const own = font.italicOf && !linked ? "ital" : "", lean = isSloped(axes, settings) || isItalic(font);
  const wght = settings.wght ?? axes.find((a) => a.tag === "wght")?.default ?? 400, at = weight ?? (linked?.weights && typeof wght === "number" ? wght : 0);
  // An opened bold stays one unless its Weight goes under SemiBold; an opened italic always leans.
  const stillBold = !!font.local?.bold && at === 0 && typeof wght === "number" && (wght >= 600 || !axes.some((a) => a.tag === "wght"));
  const named = WEIGHT_NAMES[at], bold = (!!linked && at === 700) || stillBold;
  const said = linked ? ["slnt", "ital", ...(named ? ["wght"] : [])] : [], rest = Object.fromEntries(Object.entries(settings).filter(([tag, v]) => !said.includes(tag) && !(alphabet && typeof v === "number" && DESIGN.includes(tag))));
  const code = [named && at !== 400 && !bold ? named : "", settingsCode(axes, rest), own, ...(look.options ?? []), ...spacing, look.level ? "lvl1" : "", ...effect].filter(Boolean).join(" ");
  return { family, style: bold ? (lean ? "Bold Italic" : "Bold") : lean ? "Italic" : "Regular", code, ...((linked || stillBold || font.local?.italic) && { linked: true }), signed: licensed(font) || licenseKind(font) === "free", ...(info ? { info } : {}), ...(weight ? { weight } : {}) };
}

/** The only font of a download under a name the user typed: menus show that name, and its weight when it has one, without the code. */
export const titled = (names: MadeNames): MadeNames => {
  const weight = WEIGHT_NAMES[names.weight ?? 0];
  return { ...names, menu: weight && names.code.startsWith(weight) ? weight : "" };
};

/** The family as Word and Windows' menus list the font. */
export const menuName = (names: MadeNames) => menuFamily(names.family, names.menu ?? names.code);

/**
 * The names of a download's fonts whose bold and lean the B and I buttons of Word find: a family with its Regular in it,
 * and which of the two it has. Null when no family of the download has either.
 */
export function buttonFamily(all: readonly MadeNames[]): { readonly name: string; readonly bold: boolean; readonly lean: boolean } | null {
  const found = [...new Set(all.map(menuName))].flatMap((name) => {
    const styles = all.filter((n) => n.linked && menuName(n) === name).map((n) => n.style), bold = styles.includes("Bold"), lean = styles.includes("Italic");
    return styles.includes("Regular") && (bold || lean) ? [{ name, bold, lean }] : [];
  });
  return found.find((f) => f.bold) ?? found[0] ?? null;
}

/**
 * The downloaded file's name without its extension: the family's letters and digits in whatever
 * script the user wrote them, then the code or the style. Spaces, punctuation and the characters
 * a file name may not hold go.
 */
export const fileStem = (names: MadeNames) => stemOf(names.family.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]/gu, ""), names.style, names.code, names.linked);

/**
 * What a font of single lines (core/lines) is made at: the lightest weight, where the middle of a stroke is surest, and
 * no effect. A weight Fontbend itself draws is not lighter than the font's own, so there the font stays as it is.
 */
export function lineSettings(axes: readonly Axis[], settings: Readonly<Record<string, number>>): Readonly<Record<string, number>> {
  const weight = axes.find((a) => a.tag === "wght");
  return weight ? { ...settings, wght: weight.synthetic ? weight.default : weight.min } : settings;
}
/** Its names: the family's with "Line", and in the code only what still shows. */
export function lineNames(font: CatalogFont, typed: string, axes: readonly Axis[], settings: Readonly<Record<string, number>>, look: Partial<Look>, info?: FontInfo): MadeNames {
  const { family } = madeNames(font, typed, axes, {}), rest = Object.fromEntries(Object.entries(settings).filter(([tag]) => tag !== "wght"));
  return madeNames(font, `${cutTo(family, FAMILY_MAX - 5).trim()} Line`, axes, rest, { ...look, effect: null }, info);
}

/** One font of the download: its names and the formats made of it. */
export type MadeFile = { readonly names: MadeNames; readonly ttf?: Uint8Array; readonly woff2?: Uint8Array };
/** A font made for the other formats, which hold no sliders: an OTF, and a UFO's many files (core/otf, core/ufo). */
export type FixedFile = { readonly otf?: ZipEntry; readonly ufo?: readonly ZipEntry[] };

/** The ZIP's files: each font in the formats the user kept, TTF first, then the OTFs, the UFOs, the fonts of lines and the text of its rights: OFL.txt always goes with an OFL font, License.txt with one of the maker's own, none with one whose license is unknown. */
export function downloadFiles(fonts: readonly MadeFile[], license: ZipEntry | null, fixed: readonly FixedFile[] = [], lines: readonly ZipEntry[] = []): ZipEntry[] {
  return [
    ...fonts.flatMap((f) => {
      const stem = fileStem(f.names);
      return [...(f.ttf ? [{ name: `${stem}.ttf`, bytes: f.ttf }] : []), ...(f.woff2 ? [{ name: `${stem}.woff2`, bytes: f.woff2 }] : [])];
    }),
    ...fixed.flatMap((f) => (f.otf ? [f.otf] : [])),
    ...fixed.flatMap((f) => f.ufo ?? []),
    ...lines,
    ...(license ? [license] : []),
  ];
}
