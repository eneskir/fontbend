/**
 * What the download holds: the made font under the name the user gave it, and the license it
 * keeps from the font it came from (OFL 1.1 has to travel with the font).
 */
import { t } from "../i18n";
import type { Axis } from "./axis";
import type { CatalogFont } from "./catalog";
import { stemOf, type Style } from "./names";
import type { AxisSetting } from "./settings";
import { isSloped, settingsCode } from "./settingsCode";
import type { ZipEntry } from "./zip";

/** The suggested name, in the interface's language; a Reserved Font Name may not go on a changed font, so such a font gets a name of its own. */
export const defaultFamily = (font: CatalogFont) => (font.local?.license === "reserved" ? t("download.mineReserved") : t("download.mine", { family: font.family }));

/**
 * What the Download panel says the license allows. OFL 1.1 lets a changed font keep the name
 * unless the name is reserved; trademark rights in a name are outside the license, so a trademark
 * is said where the name is typed (`nameHint`).
 */
export function licenseText(font: CatalogFont): string {
  const license = font.local?.license ?? "ofl";
  if (license === "unknown") return t("download.unknownText");
  if (license === "reserved") return `${t("download.oflText")} ${t("download.reservedText")}`;
  return font.trademark ? t("download.oflText") : `${t("download.oflText")} ${t("download.sameName")}`;
}

/** The line under the name field: the suggested name is a trademark the license doesn't cover. None where the name can't be kept or the license is unknown. */
export const nameHint = (font: CatalogFont): string | null =>
  font.trademark && (font.local?.license ?? "ofl") === "ofl" ? t("download.trademarkHint", { family: font.family }) : null;

/** The longest family name; Windows shows at most 31 characters in font menus. */
export const FAMILY_MAX = 31;

/**
 * `code` is the settings the font was made at ("wght1100 opsz72"), empty when none moved.
 * `signed` writes "Made with Fontbend" in the description, left out for a font whose license Fontbend doesn't know.
 */
export type MadeNames = { readonly family: string; readonly style: Style; readonly code: string; readonly signed: boolean };

/** The names a made font carries; an empty name falls back to the suggestion. */
export function madeNames(font: CatalogFont, typed: string, axes: readonly Axis[], settings: Readonly<Record<string, AxisSetting>>): MadeNames {
  const family = (typed.trim().replace(/\s+/g, " ") || defaultFamily(font)).slice(0, FAMILY_MAX).trim();
  return { family, style: isSloped(axes, settings) ? "Italic" : "Regular", code: settingsCode(axes, settings), signed: font.local?.license !== "unknown" };
}

/**
 * The downloaded file's name without its extension: the family's letters and digits in whatever
 * script the user wrote them, then the code or the style. Spaces, punctuation and the characters
 * a file name may not hold go.
 */
export const fileStem = (names: MadeNames) => stemOf(names.family.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]/gu, ""), names.style, names.code);

/** The ZIP's files: the formats the user kept, TTF first, then the license, which always goes with an OFL font (null for another license). */
export function downloadFiles(names: MadeNames, fonts: { readonly ttf?: Uint8Array; readonly woff2?: Uint8Array }, license: Uint8Array | null): ZipEntry[] {
  const stem = fileStem(names);
  return [
    ...(fonts.ttf ? [{ name: `${stem}.ttf`, bytes: fonts.ttf }] : []),
    ...(fonts.woff2 ? [{ name: `${stem}.woff2`, bytes: fonts.woff2 }] : []),
    ...(license ? [{ name: "OFL.txt", bytes: license }] : []),
  ];
}
