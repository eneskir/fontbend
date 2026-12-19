/**
 * Which letters come from which catalog font (core/mix draws them). The font being made is then
 * its own font: its id and file path carry the mix, so every preview, cache and download made for
 * a font works for it unchanged, and its file is made the first time it is asked for (ui/faces).
 */
import { ID, type CatalogFont } from "./catalog";
import { tweakText, type Tweaks } from "./tweak";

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

/**
 * `base` with `mix`'s letters and `tweaks`' changed letters (core/tweak), as a font of its own; `base` itself
 * when nothing is mixed or changed. The same object for the same mix. `fonts`: where the donors' family names are found.
 */
export function mixedFont(base: CatalogFont, mix: Mix, fonts: readonly CatalogFont[], tweaks: Tweaks = {}): CatalogFont {
  const text = mixText(mix), changed = tweakText(tweaks);
  if (!text && !changed) return base;
  const id = `${base.id}~${text}${changed ? `~${changed}` : ""}`, path = `mix:${id}`;
  const { firstLook: _drawsOldLetters, ...rest } = base;
  const families = Object.fromEntries([...new Set(Object.values(mix))].map((from) => [from, fonts.find((f) => !f.local && f.id === from)?.family ?? from]));
  const font = made.get(path) ?? { ...rest, id, files: { ...base.files, upright: { ...base.files.upright, path } }, mixed: { base, mix, families, tweaks } };
  made.set(path, font);
  return font;
}

/** `font`'s mixed letters on another base: the base itself when `font` mixes nothing. */
export function withBase(font: CatalogFont, base: CatalogFont): CatalogFont {
  return font.mixed ? mixedFont(base, font.mixed.mix, donorsOf(font), font.mixed.tweaks) : base;
}

/** `font` with `tweaks` in place of its own, its mixed letters kept. */
export const withTweaks = (font: CatalogFont, tweaks: Tweaks): CatalogFont => mixedFont(baseFont(font), font.mixed?.mix ?? {}, donorsOf(font), tweaks);

// The donors' family names are already known; mixedFont reads only those.
const donorsOf = (font: CatalogFont): CatalogFont[] => Object.entries(font.mixed?.families ?? {}).map(([id, family]) => ({ id, family }) as CatalogFont);

/** The mixed font whose file is at `path` (a `mix:` path), once mixedFont made it. */
export const mixedAt = (path: string): CatalogFont | undefined => made.get(path);
