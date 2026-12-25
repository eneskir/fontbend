/**
 * The library's fonts (core/library), fetched once the page is up, or before it when a link or My fonts needs one.
 * Their list is a file of its own, so a first visit waits for the catalog alone.
 */
import url from "../library.json?url";
import { CATEGORIES, type Catalog, type CatalogFont } from "../core/catalog";
import { libraryLetters, parseLibrary, type LibraryLetters } from "../core/library";
import { linkFonts } from "../core/link";
import { t, type Key } from "../i18n";
import { h } from "./dom";

let fonts: readonly CatalogFont[] = [], letters: LibraryLetters | null = null, coming: Promise<readonly CatalogFont[]> | null = null;
const waiting: (() => void)[] = [];

/** The library's fonts; none until loadLibrary brought them. */
export const libraryFonts = (): readonly CatalogFont[] => fonts;
/** Where the letters of those a picture is compared with lie; null until then. */
export const lettersFile = (): LibraryLetters | null => letters;

/** Called when the library arrives; never for one that is here already. */
export const onLibrary = (listener: () => void) => void (fonts.length || waiting.push(listener));

/** Brings the library, once; a failed try can be made again. */
export const loadLibrary = (catalog: Catalog): Promise<readonly CatalogFont[]> => coming ??= fetch(url)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${url}`))))
  .then((data: unknown) => {
    fonts = parseLibrary(data, catalog.fonts.map((f) => f.id));
    letters = libraryLetters(data);
    waiting.splice(0).forEach((tell) => tell());
    return fonts;
  })
  .catch((e: unknown) => { coming = null; throw e; });

/** Resolves once every font these links draw from is known, or can't be: then a link to a library font opens as one that can't be read. */
export async function knowFonts(catalog: Catalog, links: readonly string[]): Promise<void> {
  const known = new Set([...catalog.fonts, ...fonts].map((f) => f.id));
  if (links.some((link) => linkFonts(link).some((id) => !known.has(id)))) await loadLibrary(catalog).catch((e: unknown) => console.warn("Fontbend couldn't load its library of fonts:", e));
}

/** The fonts letters can be taken from: the catalog's and the library's, without those made for another alphabet, whose Latin letters are Noto's. */
export const donorFonts = (catalog: Catalog): readonly CatalogFont[] => [...catalog.fonts, ...fonts.filter((f) => !f.script)];

/** Those fonts as the choices of a select, by kind, the font in use left out. */
export function donorOptions(catalog: Catalog, inUse: CatalogFont): HTMLElement[] {
  const all = donorFonts(catalog).filter((f) => f.id !== inUse.id);
  return CATEGORIES.map((c) => h("optgroup", { label: t(`category.${c}` as Key) }, ...all.filter((f) => f.category === c).map((f) => h("option", { value: f.id }, f.family))));
}
