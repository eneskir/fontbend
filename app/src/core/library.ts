/**
 * The library: the other open variable fonts of google/fonts beside the catalog, listed in library.json
 * (scripts/build-library.py, which also says what enters). They work as catalog fonts do, with less measured:
 * no first look, and no break marks on the sliders Fontbend adds. Fontbend's own fonts (own.json,
 * scripts/build-own-fonts.py) are listed the same way and open the list, with the catalog.
 */
import { drawnWeight, withSynthetic } from "./axis";
import { CATEGORIES, ID, parseAxis, SERIFED, type Catalog, type CatalogFont, type Category, type FontFile } from "./catalog";

/** An axis's break point as library.json keeps it: the value, then each letter's own. */
type Break = readonly [value: number, letters: Readonly<Record<string, number>>];
type Entry = {
  readonly id: string;
  readonly family: string;
  readonly category: string;
  readonly version: string;
  readonly copyright: string;
  readonly trademark?: boolean;
  readonly glyphs: number;
  /** The file in google/fonts, or what Fontbend draws its own font from (fonts/), its size and its SHA-256 in groups of eight, as a long run of digits looks like a phone number to a scan: the upright one, then the italic. */
  readonly files: readonly (readonly [source: string, bytes: number, sha256: string])[];
  readonly axes: readonly (readonly [tag: string, min: number, def: number, max: number])[];
  readonly breaks?: Readonly<Record<string, { readonly breaksBelow?: Break; readonly breaksAbove?: Break }>>;
  /** The weight a font without a Weight axis is drawn at. */
  readonly weight?: number;
  readonly script?: string;
  /** How many bytes its Latin letters take in the file of letters; none where a picture isn't compared with it. */
  readonly letters?: number;
  /** Fontbend's own fonts past the first few keep theirs in ownCells.json, which waits until the page is up. */
  readonly cell?: readonly [width: number, path: string];
  /** The first look of one of Fontbend's own: its file and the letters it draws. */
  readonly first?: readonly [path: string, text: string];
};

/** Where the site keeps a library font's file; tools/fetch_library.py puts it there. */
const libraryPath = (id: string, sha256: string, italic: boolean): string => `catalog/${id}/${id}${italic ? "-italic" : ""}.${sha256.slice(0, 8)}.ttf`;

/** An axis of the entry with its break points; null when it doesn't hold. */
function axisOf(e: Entry, [tag, min, def, max]: Entry["axes"][number]) {
  const { breaksBelow: below, breaksAbove: above } = e.breaks?.[tag] ?? {};
  const letters = { ...(below && Object.keys(below[1]).length && { below: below[1] }), ...(above && Object.keys(above[1]).length && { above: above[1] }) };
  return parseAxis({ tag, min, default: def, max, ...(below && { breaksBelow: below[0] }), ...(above && { breaksAbove: above[0] }), ...(Object.keys(letters).length && { letters }) });
}

/** The file with the letters pictures are compared with, one WOFF2 after another, and where each font's lie in it. */
export type LibraryLetters = { readonly path: string; readonly bytes: number; readonly of: readonly { readonly id: string; readonly from: number; readonly to: number }[] };

export function libraryLetters(data: unknown): LibraryLetters {
  const { letters: path, fonts: entries } = data as { letters?: unknown; fonts: readonly Entry[] };
  if (typeof path !== "string" || !/^catalog\/letters\.[0-9a-f]{8}\.bin$/.test(path)) throw new Error("library.json: no file of letters");
  let bytes = 0;
  const of = entries.flatMap(({ id, letters }) => {
    if (letters === undefined) return [];
    if (!(Number.isInteger(letters) && letters > 0)) throw new Error(`library.json: ${id}: bad letters`);
    return [{ id, from: bytes, to: (bytes += letters) }];
  });
  return { path, bytes, of };
}

/** The catalog with Fontbend's own fonts after it. */
export const withOwnFonts = (catalog: Catalog, data: unknown): Catalog => {
  // Letters of an open font bring the OFL with them, whose text these fonts' folders don't hold.
  const own = parseLibrary(data, catalog.fonts.map((f) => f.id), true).map((f) => ({ ...f, licenseFile: catalog.fonts[0]!.licenseFile }));
  return { ...catalog, fonts: [...catalog.fonts, ...own] };
};

/** The fonts of library.json, or of own.json with `own`; every problem is listed at once. `taken`: the catalog's ids. */
export function parseLibrary(data: unknown, taken: Iterable<string> = [], own = false): CatalogFont[] {
  const file = own ? "own.json" : "library.json", home = own ? "fonts/" : "ofl/";
  const { schemaVersion, fonts: entries } = data as { schemaVersion?: unknown; fonts?: readonly Entry[] };
  if (schemaVersion !== 1 || !Array.isArray(entries)) throw new Error(`${file}: expected schemaVersion 1 and fonts`);
  const problems: string[] = [], seen = new Set(taken);
  const fonts = (entries as readonly Entry[]).map((e): CatalogFont => {
    const fail = (why: string) => void problems.push(`${e.id}: ${why}`);
    if (!ID.test(e.id)) fail("id must be lowercase words joined by hyphens");
    if (seen.has(e.id)) fail("id used twice");
    seen.add(e.id);
    const category = e.category as Category;
    if (!CATEGORIES.includes(category)) fail(`unknown category ${e.category}`);
    if (!e.family || !e.copyright || !(e.glyphs > 0)) fail("no family name, copyright line or glyph count");
    if (/reserved\s+font\s+names?/i.test(e.copyright)) fail("declares a Reserved Font Name");
    if (e.files.length < 1 || e.files.length > 2 || e.files.some(([source, bytes, sha]) => !source.startsWith(home) || !(bytes > 0) || !/^[0-9a-f]{8}(-[0-9a-f]{8}){7}$/.test(sha))) fail("bad files");
    if (e.cell ? !(e.cell[0] > 0) || !e.cell[1] : !own) fail("no outline for its cell");
    if (own !== !!e.first) fail("only Fontbend's own fonts have a first look");
    const axes = e.axes.flatMap((raw) => {
      const axis = axisOf(e, raw);
      if (!axis) fail(`bad axis ${JSON.stringify(raw)}`);
      return axis ? [axis] : [];
    });
    if (axes.length === 0 && !own) fail("not a variable font");
    if (axes.some((a) => a.tag === "wght") === (e.weight !== undefined)) fail("names its one weight only when it has no Weight axis");
    const [upright, italic] = e.files.map(([source, bytes, sha], i): FontFile => ({ path: libraryPath(e.id, sha, i === 1), source, bytes }));
    return {
      id: e.id, category, family: e.family, version: e.version, copyright: e.copyright, trademark: e.trademark === true, glyphs: e.glyphs,
      axes: withSynthetic(e.weight === undefined ? axes : [...axes, drawnWeight(e.weight)], SERIFED.has(category)),
      files: italic ? { upright: upright!, italic } : { upright: upright! },
      licenseFile: `catalog/${e.id}/OFL.txt`,
      ...(e.cell && { cell: { width: e.cell[0], path: e.cell[1] } }),
      ...(e.script !== undefined && { script: e.script }),
      ...(e.first && { own: true, firstLook: { path: e.first[0], text: e.first[1] } }),
    };
  });
  if (problems.length > 0) throw new Error(`${file} has ${problems.length} problem(s):\n${problems.join("\n")}`);
  return fonts;
}
