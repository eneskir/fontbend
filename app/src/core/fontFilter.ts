/**
 * The filters of the font list: whether a font may be sold, and what it can do beyond Weight, which every catalog font has.
 * A font's own axes are the ones with a tag of capitals (Softness, Grade, Casual...), outside the
 * registered five; Fontbend's synthetic axes don't count, as every font gets them.
 */
import type { CatalogFont } from "./catalog";

export const FONT_FILTERS = ["sell", "wdth", "opsz", "slnt", "own"] as const;
export type FontFilter = (typeof FONT_FILTERS)[number];

const REGISTERED = new Set(["wght", "wdth", "slnt", "ital", "opsz"]);

export function fontFilters(font: CatalogFont): FontFilter[] {
  const tags = font.axes.filter((a) => !a.synthetic).map((a) => a.tag);
  return FONT_FILTERS.filter((f) => (f === "sell" ? !!font.own : f === "own" ? tags.some((t) => !REGISTERED.has(t)) : f === "slnt" ? tags.includes("slnt") || tags.includes("ital") : tags.includes(f)));
}
