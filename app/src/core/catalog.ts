import { NAMED_LETTERS, reach, withSynthetic, type Axis, type LetterBreaks } from "./axis";
import type { License } from "./open";
import type { Tweaks } from "./tweak";
import type { Drawings } from "./draw";
import type { Homes } from "./drawnWeight";
import type { Kit } from "./kit";
import type { Kerns, Pairing } from "./kern";
import type { Coding } from "./coding";
import type { Scripts } from "./scripts";
import type { Living } from "./living";

export type Category = "sans" | "serif" | "slab" | "display" | "mono" | "handwriting";

export type FontFile = { readonly path: string; readonly source: string; readonly bytes: number };

export type CatalogFont = {
  readonly id: string;
  /** Null for a font file the user opened. */
  readonly category: Category | null;
  readonly family: string;
  readonly version: string;
  readonly copyright: string;
  /** Whether the font carries a trademark line (name 7). */
  readonly trademark: boolean;
  /** The name the trademark is, of an opened file whose notice may speak of another; null where it names none. Undefined: the family's. */
  readonly mark?: string | null;
  /** How many glyphs the upright file has: what "all glyphs" means for this font. */
  readonly glyphs: number;
  /** The font's own axes, then those Fontbend adds where it has none (axis.ts SYNTHETIC_AXES). */
  readonly axes: readonly Axis[];
  readonly files: { readonly upright: FontFile; readonly italic?: FontFile };
  readonly licenseFile: string;
  /** The default instance cut to the letters of its cell in the font list; none for a library font. */
  readonly nameFile?: string;
  /** A library font's (core/library) letters for its cell in the font list, one of Fontbend's own too: their outline, y down from the line, and their width, in thousandths of an em. */
  readonly cell?: { readonly width: number; readonly path: string };
  /** One of Fontbend's own fonts (scripts/build-own-fonts.py). */
  readonly own?: boolean;
  /** For a library font made for one alphabet beside Latin: that alphabet's ISO 15924 code. */
  readonly script?: string;
  /**
   * The whole font with every axis, cut to the letters of the Latin samples, shown while the font downloads;
   * `text` is every letter it draws. None for a font file the user opened.
   */
  readonly firstLook?: { readonly path: string; readonly text: string };
  /** Set for a font file the user opened (core/open); it is never sent anywhere. `bold` and `italic`: the style it already is. */
  readonly local?: { readonly sha256: string; readonly fileName: string; readonly license: License; readonly bold?: boolean; readonly italic?: boolean };
  /** For a font's own italic (core/italic): the upright font it belongs to. */
  readonly italicOf?: CatalogFont;
  /** Set for a font with letters of other fonts (core/mixing): the font it was made from and which letters came from where. */
  readonly mixed?: { readonly base: CatalogFont; readonly mix: Readonly<Record<string, string>>; readonly families: Readonly<Record<string, string>>; readonly credits: Readonly<Record<string, string>>; readonly kit: Kit | null; readonly tweaks: Tweaks; readonly drawings: Drawings; readonly homes?: Homes; readonly kerns: Kerns; readonly pairing: Pairing; readonly living: Living | null; readonly coding: Coding | null; readonly fill?: boolean; readonly figures?: boolean; readonly oneWidth?: boolean; readonly scripts?: Scripts; readonly weights: boolean; readonly weight: boolean };
};

export type Catalog = { readonly source: { readonly repository: string; readonly commit: string }; readonly fonts: readonly CatalogFont[] };

export const CATEGORIES: readonly Category[] = ["sans", "serif", "slab", "display", "mono", "handwriting"];
/** The kinds of font whose serifs fold (core/serifs); a font the user opened has no kind. */
export const SERIFED: ReadonlySet<Category | null> = new Set<Category>(["serif", "slab"]);

export const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const TAG = /^[A-Za-z0-9]{4}$/;

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * An axis's letter break points, or null when they don't hold: named letters only, each on a side
 * that breaks, at or past that side's break point and no further than `lo` and `hi`; no empty side.
 */
function parseLetters(raw: unknown, below: number | undefined, above: number | undefined, lo: number, hi: number): LetterBreaks | null {
  if (raw === undefined) return {};
  if (!isObject(raw) || Object.keys(raw).some((k) => k !== "below" && k !== "above")) return null;
  const side = (m: unknown, ok: (v: number) => boolean) => isObject(m) && Object.keys(m).length > 0 && Object.entries(m).every(([c, v]) => [...c].length === 1 && NAMED_LETTERS.includes(c) && typeof v === "number" && ok(v))
    ? (m as Record<string, number>) : null;
  const b = raw.below === undefined ? undefined : below === undefined ? null : side(raw.below, (v) => v >= lo && v <= below);
  const a = raw.above === undefined ? undefined : above === undefined ? null : side(raw.above, (v) => v >= above && v <= hi);
  return b === null || a === null ? null : { ...(b ? { below: b } : {}), ...(a ? { above: a } : {}) };
}

const withBreaks = (axis: Axis, below: unknown, above: unknown, letters: LetterBreaks): Axis => ({
  ...axis, ...(below !== undefined ? { breaksBelow: below as number } : {}), ...(above !== undefined ? { breaksAbove: above as number } : {}),
  ...(letters.below || letters.above ? { letters } : {}),
});

/** An axis as the catalog's files write it, or null when it doesn't hold; a break point lies past the font's own range and inside the slider's reach. */
export function parseAxis(a: unknown): Axis | null {
  if (!isObject(a) || typeof a.tag !== "string" || !TAG.test(a.tag) || typeof a.min !== "number" || typeof a.default !== "number" || typeof a.max !== "number" || !(a.min <= a.default && a.default <= a.max)) return null;
  const axis: Axis = { tag: a.tag, min: a.min, default: a.default, max: a.max }, r = reach(axis), below = a.breaksBelow, above = a.breaksAbove;
  if (below !== undefined && !(typeof below === "number" && below >= r.min && below <= a.min)) return null;
  if (above !== undefined && !(typeof above === "number" && above <= r.max && above >= a.max)) return null;
  const letters = parseLetters(a.letters, below, above, r.min, r.max);
  return letters && withBreaks(axis, below, above, letters);
}

/**
 * Turns catalog.json, as scripts/build-catalog.py writes it, into the catalog the app uses.
 * This is the one place that decides what may enter the catalog: a font with a Reserved
 * Font Name, a license other than OFL 1.1, or missing Turkish letters is refused, and every
 * problem is listed at once. `drawnBreaks` is drawnBreaks.json: where Serifs and Softness break
 * each font's letters (core/drawnBreaks.test).
 */
export function parseCatalog(data: unknown, drawnBreaks: unknown = {}): Catalog {
  const problems: string[] = [];
  if (!isObject(data) || data.schemaVersion !== 1 || !isObject(data.source) || !Array.isArray(data.fonts)) {
    throw new Error("catalog.json: expected schemaVersion 1, source and fonts");
  }
  const seen = new Set<string>();
  const fonts = data.fonts.flatMap((raw: unknown, index): CatalogFont[] => {
    const at = isObject(raw) && typeof raw.id === "string" ? raw.id : `font ${index}`;
    const fail = (why: string) => problems.push(`${at}: ${why}`);
    if (!isObject(raw)) return fail("not an object"), [];
    const { id, category, family, version, copyright, trademark, licenseCopyright, licenseDescription, glyphs, axes, files, licenseFile, nameFile, firstLook, missingTurkish } = raw;
    const before = problems.length;
    if (typeof id !== "string" || !ID.test(id)) fail("id must be lowercase words joined by hyphens");
    else if (seen.has(id)) fail("id used twice");
    else seen.add(id);
    if (!CATEGORIES.includes(category as Category)) fail(`unknown category ${String(category)}`);
    if (typeof family !== "string" || !family) fail("no family name");
    if (typeof copyright !== "string" || typeof licenseCopyright !== "string" || /reserved\s+font\s+names?/i.test(copyright + licenseCopyright)) {
      fail("declares a Reserved Font Name");
    }
    if (typeof licenseDescription !== "string" || !/SIL Open Font License, Version 1\.1/.test(licenseDescription)) fail("license is not SIL OFL 1.1");
    if (typeof trademark !== "boolean") fail("doesn't say whether it has a trademark line");
    if (!Number.isInteger(glyphs) || (glyphs as number) < 1) fail(`bad glyph count ${String(glyphs)}`);
    if (!Array.isArray(missingTurkish) || missingTurkish.length > 0) fail(`missing Turkish letters ${JSON.stringify(missingTurkish)}`);
    const parsedAxes = Array.isArray(axes) ? axes.flatMap((a: unknown) => {
      const axis = parseAxis(a);
      if (!axis) fail(`bad axis ${JSON.stringify(a)}`);
      return axis ? [axis] : [];
    }) : [];
    if (parsedAxes.length === 0) fail("not a variable font");
    const file = (f: unknown): FontFile | undefined =>
      isObject(f) && typeof f.path === "string" && typeof f.source === "string" && typeof f.bytes === "number" ? { path: f.path, source: f.source, bytes: f.bytes } : undefined;
    const upright = isObject(files) ? file(files.upright) : undefined;
    const italic = isObject(files) && files.italic !== undefined ? file(files.italic) : undefined;
    if (!upright) fail("no upright file");
    if (isObject(files) && files.italic !== undefined && !italic) fail("bad italic file");
    if (typeof licenseFile !== "string") fail("no license file");
    if (typeof nameFile !== "string") fail("no name preview file");
    if (!isObject(firstLook) || typeof firstLook.path !== "string" || typeof firstLook.text !== "string" || !firstLook.text) fail("no first look file");
    const breaks = isObject(drawnBreaks) && isObject(drawnBreaks[at]) ? drawnBreaks[at] : {};
    const all = withSynthetic(parsedAxes, SERIFED.has(category as Category));
    const unknown = Object.keys(breaks).filter((tag) => !all.some((a) => a.tag === tag && a.synthetic === "drawn"));
    if (unknown.length > 0) fail(`break points for axes it doesn't draw: ${unknown.join(", ")}`);
    const marked = all.map((axis): Axis => {
      const b = breaks[axis.tag];
      if (b === undefined) return axis;
      const below = isObject(b) ? b.breaksBelow : undefined, above = isObject(b) ? b.breaksAbove : undefined;
      // A drawn axis breaks inside its own range: past its ends nothing is drawn.
      const belowOk = below === undefined || (typeof below === "number" && below >= axis.min && below < axis.default);
      const aboveOk = above === undefined || (typeof above === "number" && above > axis.default && above <= axis.max);
      const letters = isObject(b) && belowOk && aboveOk ? parseLetters(b.letters, below as number | undefined, above as number | undefined, axis.min, axis.max) : null;
      if (!letters) return fail(`bad break points ${axis.tag} ${JSON.stringify(b)}`), axis;
      return withBreaks(axis, below, above, letters);
    });
    if (problems.length > before) return [];
    return [{
      id: id as string, category: category as Category, family: family as string, version: String(version), copyright: copyright as string, trademark: trademark as boolean,
      glyphs: glyphs as number, axes: marked, files: italic ? { upright: upright!, italic } : { upright: upright! }, licenseFile: licenseFile as string, nameFile: nameFile as string,
      firstLook: { path: (firstLook as { path: string }).path, text: (firstLook as { text: string }).text },
    }];
  });
  if (!isObject(drawnBreaks)) problems.push("drawnBreaks.json: not an object");
  else for (const id of Object.keys(drawnBreaks)) if (!seen.has(id)) problems.push(`drawnBreaks.json: no catalog font ${id}`);
  if (problems.length > 0) throw new Error(`catalog.json has ${problems.length} problem(s):\n${problems.join("\n")}`);
  const source = data.source;
  return { source: { repository: String(source.repository), commit: String(source.commit) }, fonts };
}
