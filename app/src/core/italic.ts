/**
 * A catalog font's own italic: the italic file google/fonts ships beside the upright one, as a font
 * of its own, so the preview, the builder and the mixing read it as they read any font. The upright
 * font keeps the name and the settings link; `italicOf` leads back to it.
 */
import type { CatalogFont } from "./catalog";

const made = new Map<string, CatalogFont>();

/** The font's own italic, the same object each time; null when the font has no italic file. */
export function italicFont(font: CatalogFont): CatalogFont | null {
  const upright = uprightFont(font);
  const file = upright.files.italic;
  if (!file) return null;
  const known = made.get(upright.id);
  if (known) return known;
  // The first look is cut from the upright file: the italic waits for its own file instead.
  const { firstLook: _uprightLetters, ...rest } = upright;
  const italic: CatalogFont = { ...rest, id: `${upright.id}-italic`, files: { upright: file }, italicOf: upright };
  made.set(upright.id, italic);
  return italic;
}

/** The upright font an italic was made from, or the font itself. */
export const uprightFont = (font: CatalogFont): CatalogFont => font.italicOf ?? font;

/** Whether the font is an italic already: a font's own, or an opened file that is one. */
export const isItalic = (font: CatalogFont): boolean => !!font.italicOf || !!font.local?.italic;
