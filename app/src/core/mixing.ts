/**
 * Which letters come from which catalog font (core/mix draws them). The font being made is then
 * its own font: its id and file path carry the mix, so every preview, cache and download made for
 * a font works for it unchanged, and its file is made the first time it is asked for (ui/faces).
 */
import { drawnWeight } from "./axis";
import { BLANK_CHARS, BLANK_SHA256 } from "./blank";
import { ID, type CatalogFont } from "./catalog";
import { tweakText, type Tweaks } from "./tweak";
import { drawingsKey, type Drawings } from "./draw";
import { homesText, type Homes } from "./drawnWeight";
import { KIT_CHARS, kitText, type Kit } from "./kit";
import { EXTRA_KEYS } from "./kitExtras";
import { kernText, PAIRING, type Kerns, type Pairing } from "./kern";
import { weightAxis } from "./kitWeights";
import { codingText, type Coding } from "./coding";
import { livingText, type Living } from "./living";
import { scriptsText, type Scripts } from "./scripts";

/** Character → the catalog id of the font it comes from. */
export type Mix = Readonly<Record<string, string>>;

/** A character that may be mixed: one letter or digit. */
export const MIXABLE = /^[\p{L}\p{N}]$/u;

const byCode = (a: string, b: string) => a.codePointAt(0)! - b.codePointAt(0)!;

/** "fraunces.ag,playfair.R": by donor id, each donor's characters in code order; "" for none. */
export function mixText(mix: Mix): string {
  const by = new Map<string, string[]>();
  for (const [c, from] of Object.entries(mix)) by.set(from, [...(by.get(from) ?? []), c]);
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([from, cs]) => `${from}.${cs.sort(byCode).join("")}`).join(",");
}

/** The mix in `text`, or null when any part is not a donor id and its characters, or a character comes twice. */
export function readMix(text: string): Mix | null {
  if (text === "") return {};
  const mix: Record<string, string> = {};
  for (const part of text.split(",")) {
    const dot = part.indexOf(".");
    const from = part.slice(0, dot), chars = [...part.slice(dot + 1)];
    if (dot < 1 || !ID.test(from) || !chars.length) return null;
    for (const c of chars) {
      if (!MIXABLE.test(c) || c in mix) return null;
      mix[c] = from;
    }
  }
  return mix;
}

/** The font a mixed font was made from, or the font itself. */
export const baseFont = (font: CatalogFont): CatalogFont => font.mixed?.base ?? font;

const made = new Map<string, CatalogFont>();

/** The user's own letters: an alphabet made from numbers (core/kit), single-letter changes (core/tweak), drawings (core/draw) and the weights they were drawn at (`homes`, core/drawnWeight), pair spacing (core/kern), letters that change as they repeat (core/living) and the signs of code (core/coding). `fill`: the letters the font lacks, built from its own (core/fill). `figures`: its figures made of one width (core/figures). `oneWidth`: every letter in a cell as wide as the next (core/oneWidth). `scripts`: the alphabets it lacks and the font each comes from (core/scripts). `weights`: the alphabet runs through every weight (core/kitWeights), as a download that keeps Weight as a slider needs. `weight`: the alphabet has the Weight slider of one with a letter drawn in it, as its Weight was moved. */
export type Own = { readonly kit: Kit | null; readonly tweaks: Tweaks; readonly drawings: Drawings; readonly homes?: Homes; readonly kerns: Kerns; readonly pairing: Pairing; readonly living: Living | null; readonly coding: Coding | null; readonly fill?: boolean; readonly figures?: boolean; readonly oneWidth?: boolean; readonly scripts?: Scripts; readonly weights?: boolean; readonly weight?: boolean };
const NONE: Own = { kit: null, tweaks: {}, drawings: {}, kerns: {}, pairing: PAIRING, living: null, coding: null };

/**
 * `base` with `mix`'s letters and the user's `own` ones, as a font of its own; `base` itself when there are
 * none. The same object for the same letters. `fonts`: where the donors' family names are found.
 */
export function mixedFont(base: CatalogFont, mix: Mix, fonts: readonly CatalogFont[], own: Own = NONE): CatalogFont {
  const { kit, tweaks, drawings, kerns, pairing, living, coding } = own, weights = !!kit && !!own.weights, weight = !!kit && !!own.weight, fill = !kit && !!own.fill, figures = !!own.figures, oneWidth = !!own.oneWidth, scripts: Scripts = (!kit && own.scripts) || {}, added = scriptsText(scripts);
  const text = mixText(mix), changed = tweakText(tweaks), drawn = Object.keys(drawings).length ? drawingsKey(drawings) : "", homes = (!kit && own.homes) || {}, home = homesText(homes, drawings), kerned = kernText(kerns);
  // An alphabet made from numbers has even pairs already, but for those of two letters drawn by hand.
  const reach = (kerned && pairing.accents ? "a" : "") + (pairing.even && (!kit || drawn) ? "e" : "");
  if (!text && !kit && !changed && !drawn && !kerned && !reach && !living && !coding && !fill && !figures && !oneWidth && !added) return base;
  const id = `${base.id}~${text}${kit ? `~a${kitText(kit)}` : ""}${changed ? `~${changed}` : ""}${drawn ? `~d${drawn}` : ""}${home ? `~h${home}` : ""}${kerned ? `~k${kerned}` : ""}${reach ? `~g${reach}` : ""}${living ? `~l${livingText(living)}` : ""}${coding ? `~c${codingText(coding)}` : ""}${fill ? "~f" : ""}${figures ? "~t" : ""}${oneWidth ? "~o" : ""}${added ? `~s${added}` : ""}${weights ? "~w" : ""}${weight ? "~b" : ""}`, path = `mix:${id}`;
  const { firstLook: _drawsOldLetters, ...rest } = base;
  const families = Object.fromEntries([...new Set([...Object.values(mix), ...(living?.kind === "font" ? [living.from] : []), ...Object.values(scripts)])].map((from) => [from, fonts.find((f) => !f.local && f.id === from)?.family ?? from]));
  // Every copy of a font carries the copyright line of each open font its letters come from (OFL 1.1, condition 2); Fontbend's own ask for none.
  const credits = Object.fromEntries(Object.keys(families).map((from) => [from, fonts.find((f) => !f.local && !f.own && f.id === from)?.copyright ?? ""]));
  const hand = Object.keys(drawings).some((c) => /^[a-z]$/i.test(c));
  const font = made.get(path) ?? { ...rest, id, files: { ...base.files, upright: { ...base.files.upright, path } }, ...(kit && { glyphs: base.glyphs + [...KIT_CHARS].length + EXTRA_KEYS.length - [...BLANK_CHARS].length }), ...(kit && { axes: [...(weights ? [weightAxis(kit)] : hand || weight ? [drawnWeight(400)] : []), ...base.axes.filter((a) => a.tag !== "wght")] }), ...(!kit && base.local?.sha256 === BLANK_SHA256 && hand && { axes: [drawnWeight(400), ...base.axes.filter((a) => a.tag !== "wght")] }), mixed: { weights, weight, fill, figures, oneWidth, scripts, base, mix, families, credits, kit, tweaks, drawings, homes, kerns, pairing, living, coding } };
  made.set(path, font);
  return font;
}

/** `font`'s mixed letters on another base: the base itself when `font` mixes nothing. */
export function withBase(font: CatalogFont, base: CatalogFont): CatalogFont {
  return font.mixed ? mixedFont(base, font.mixed.mix, donorsOf(font), font.mixed) : base;
}

/** `font` with the user's letters in `own` in place of its own, the rest kept. */
export const withOwn = (font: CatalogFont, own: Partial<Own>, sources: readonly CatalogFont[] = []): CatalogFont =>
  mixedFont(baseFont(font), font.mixed?.mix ?? {}, [...sources, ...donorsOf(font)], {
    kit: own.kit === undefined ? font.mixed?.kit ?? null : own.kit, tweaks: own.tweaks ?? font.mixed?.tweaks ?? {}, drawings: own.drawings ?? font.mixed?.drawings ?? {}, homes: own.homes ?? font.mixed?.homes ?? {}, kerns: own.kerns ?? font.mixed?.kerns ?? {}, pairing: own.pairing ?? font.mixed?.pairing ?? PAIRING, living: own.living === undefined ? font.mixed?.living ?? null : own.living, coding: own.coding === undefined ? font.mixed?.coding ?? null : own.coding, fill: own.fill ?? font.mixed?.fill ?? false, figures: own.figures ?? font.mixed?.figures ?? false, oneWidth: own.oneWidth ?? font.mixed?.oneWidth ?? false, scripts: own.scripts ?? font.mixed?.scripts ?? {}, weights: own.weights ?? font.mixed?.weights ?? false, weight: own.weight ?? font.mixed?.weight ?? false,
  });

// The donors' family names and copyright lines are already known; mixedFont reads only those.
const donorsOf = (font: CatalogFont): CatalogFont[] => Object.entries(font.mixed?.families ?? {}).map(([id, family]) => ({ id, family, copyright: font.mixed!.credits[id] }) as CatalogFont);

/** The copyright lines of the fonts `font`'s letters come from, without its own. */
export const creditsOf = (font: CatalogFont): readonly string[] => [...new Set(Object.values(font.mixed?.credits ?? {}))].filter((line) => line && line !== font.copyright);

/** The mixed font whose file is at `path` (a `mix:` path), once mixedFont made it. */
export const mixedAt = (path: string): CatalogFont | undefined => made.get(path);
