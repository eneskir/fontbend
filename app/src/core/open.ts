/**
 * A font file the user opens: read and checked here, at the edge, before any other part sees it.
 * The file never leaves the computer; only what it says about itself is read.
 */
import { withSynthetic, type Axis } from "./axis";
import { TAG, type CatalogFont } from "./catalog";
import { cffToTrueType } from "./cff";
import { isGlyphs, readGlyphs } from "./glyphsRead";
import { BLANK_SHA256 } from "./blank";
import { FREE, MADE_LINE, readNames, textOf, type NameRecord } from "./names";
import { isStatic, seedVariable } from "./seed";
import { glyphMap } from "./cmap";
import { withOs2 } from "./os2";
import { readTables, tagAt, view, writeFont } from "./sfnt";
import { sourceFont } from "./source";
import { readUfo, ufoFolders } from "./ufoRead";
import { weightAxis } from "./thicken";
import { isType1, readMetrics, readType1 } from "./type1";
import { readZip } from "./zip";

/** The largest file Fontbend opens; most font sites also offer a smaller, Latin-only one. */
export const OPEN_MAX = 20 * 1024 * 1024;

/** Why a file with several whole fonts in one is not opened. */
export const COLLECTION = "a font collection";

/** The most a WOFF file may unpack to: the WOFF2 decoder's own limit, ten times the largest catalog font. */
const UNPACKED_MAX = 30 * 1024 * 1024;

/**
 * "ofl": SIL OFL 1.1, so the license travels with the made font. "reserved": OFL 1.1 with a
 * Reserved Font Name, which a changed font may not carry. "own": drawn in Fontbend from nothing, so it has
 * no other maker. "free": MIT-0, as Fontbend's own fonts have, so anyone may change it and sell it. "personal": its file
 * says personal use only. "unknown": anything else.
 */
export type License = "ofl" | "reserved" | "own" | "free" | "personal" | "unknown";

export type OpenedFile = {
  /** The font as a plain TrueType file: unpacked from WOFF or WOFF2, PostScript outlines turned into TrueType ones (core/cff). */
  readonly bytes: Uint8Array;
  readonly family: string;
  readonly version: string;
  readonly copyright: string;
  readonly trademark: boolean;
  /** The name its trademark notice claims, which a renamed font no longer goes by; null where the notice claims none. */
  readonly mark: string | null;
  readonly glyphs: number;
  /** The font's own axes, as its fvar table declares them. */
  readonly axes: readonly Axis[];
  /** The Weight Fontbend draws for a font without one (core/thicken); null for a font that has it or has no letter to measure. */
  readonly weight: Axis | null;
  readonly license: License;
  /** Which of the four linked styles the file is, by its OS/2 table. */
  readonly bold: boolean;
  readonly italic: boolean;
  /** For a zip or a font source: what was opened of it and what was not. */
  readonly picked?: Picked;
};

/** `name` is the one font opened of `of`; `features` is whether the source has feature code, which is not read; `unpaired` is a Type 1 font without the file that holds its pairs. */
export type Picked = { readonly name: string; readonly of: number; readonly features: boolean; readonly unpaired?: boolean };

export type OpenProblem =
  | { readonly kind: "too-big"; readonly bytes: number; readonly max?: number }
  | { readonly kind: "broken"; readonly why: string }
  /** PostScript outlines that change with sliders (CFF2), which Fontbend does not read. */
  | { readonly kind: "outlines" };

export type Opened = { readonly ok: true; readonly file: OpenedFile } | { readonly ok: false; readonly problem: OpenProblem };

const broken = (why: string): Opened => ({ ok: false, problem: { kind: "broken", why } });

/**
 * Reads a TTF, OTF, WOFF or WOFF2 file, a UFO or Glyphs source, an old Type 1 font, or a zip with one of them. `woff2` unpacks WOFF2, which needs Brotli; it is passed
 * in so the page loads the decoder only for such a file.
 */
export async function readFontFile(input: Uint8Array, woff2: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<Opened> {
  if (input.length > OPEN_MAX) return { ok: false, problem: { kind: "too-big", bytes: input.length } };
  if (input.length < 12) return broken("too short to be a font");
  let inside: { bytes: Uint8Array; picked: Picked } | null;
  try { inside = await unpackSource(input); } catch (err) { return broken(err instanceof Error ? err.message : String(err)); }
  if (!inside) return readBinary(input, woff2);
  const opened = await readBinary(inside.bytes, woff2);
  return opened.ok ? { ok: true, file: { ...opened.file, picked: inside.picked } } : opened;
}

/** The regular one of several fonts by path, else the one named first; folders deeper down count for less. */
const regular = (paths: readonly string[]): string => {
  const order = [...paths].sort((a, b) => a.split("/").length - b.split("/").length || (a < b ? -1 : 1));
  const file = (p: string) => p.replace(/\/$/, "").split("/").at(-1)!.replace(/\.[^.]+$/, "");
  // «Roman» or «Book» may also start another style's name, as in BookItalic, or be the family's.
  return order.find((p) => /(^|[^a-z])regular$/i.test(file(p))) ?? order.find((p) => /(^|[^a-z])regular([^a-z]|$)/i.test(file(p))) ?? order.find((p) => /(^|[^a-z])(roman|book)[^a-z]*$/i.test(file(p))) ?? order[0]!;
};

/** The font a zip or a font source holds, as a font file; null for a file that is neither. */
async function unpackSource(input: Uint8Array): Promise<{ bytes: Uint8Array; picked: Picked } | null> {
  const glyphs = (bytes: Uint8Array) => {
    const { source, masters, features } = readGlyphs(new TextDecoder().decode(bytes));
    return { bytes: sourceFont(source), picked: { name: source.style, of: masters, features } };
  };
  const type1 = (bytes: Uint8Array, metrics: Uint8Array | undefined, name: string, of: number) => {
    const source = readType1(bytes, metrics ? readMetrics(metrics) : null);
    return { bytes: sourceFont(source), picked: { name: name || source.style, of, features: false, unpaired: !source.kerning.pairs.length } };
  };
  if (isType1(input)) return type1(input, undefined, "", 1);
  if (input[0] !== 0x50 || input[1] !== 0x4b) return isGlyphs(new TextDecoder().decode(input.subarray(0, 400))) ? glyphs(input) : null;
  const files = await readZip(input), named = (p: string) => p.replace(/\/$/, "").split("/").at(-1)!, ufos = ufoFolders(files);
  if (ufos.length) {
    const at = regular(ufos), { source, features } = readUfo(files, at);
    return { bytes: sourceFont(source), picked: { name: named(at) || source.style, of: ufos.length, features } };
  }
  const of = (kind: RegExp) => [...files.keys()].filter((p) => kind.test(p) && !p.startsWith("__MACOSX/"));
  const sources = of(/\.glyphs$/i), fonts = of(/\.(ttf|otf)$/i), packed = of(/\.woff2?$/i), old = of(/\.pf[ab]$/i);
  if (sources.length && !fonts.length) return glyphs(files.get(regular(sources))!);
  const all = fonts.length ? fonts : packed;
  if (!all.length && old.length) {
    const at = regular(old), stem = (p: string) => named(p).replace(/\.[^.]*$/, "").toLowerCase(), beside = [...of(/\.afm$/i), ...of(/\.pfm$/i)];
    const metrics = beside.find((p) => stem(p) === stem(at)) ?? (old.length === 1 ? beside[0] : undefined);
    return type1(files.get(at)!, metrics === undefined ? undefined : files.get(metrics), named(at), old.length);
  }
  if (!all.length) throw new Error(of(/\.(ttc|otc)$/i).length ? COLLECTION : "a zip without a font");
  const at = regular(all);
  return { bytes: files.get(at)!, picked: { name: named(at), of: all.length, features: false } };
}

async function readBinary(input: Uint8Array, woff2: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<Opened> {
  const magic = tagAt(input, 0);
  let bytes: Uint8Array;
  try {
    if (magic === "wOFF") bytes = await unpackWoff(input);
    // A copy: the decoder may hand back a view of its own memory, which its next run overwrites.
    else if (magic === "wOF2") bytes = (await woff2(input)).slice();
    else bytes = input;
  } catch (err) {
    return broken(`can't unpack ${magic}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const flavor = tagAt(bytes, 0);
  if (flavor === "ttcf") return broken(COLLECTION);
  if (flavor !== "\0\x01\0\0" && flavor !== "true" && flavor !== "OTTO") return broken("not a font file");

  let tables: Map<string, Uint8Array>;
  try { tables = readTables(bytes); } catch (err) { return broken(err instanceof Error ? err.message : String(err)); }
  if (tables.has("CFF2")) return { ok: false, problem: { kind: "outlines" } };
  if (tables.has("CFF ")) {
    try { bytes = cffToTrueType(bytes); tables = readTables(bytes); } catch (err) { return broken(err instanceof Error ? err.message : String(err)); }
  }
  if (!tables.has("glyf")) return broken("no glyf table");
  for (const tag of ["head", "hhea", "hmtx", "maxp", "loca", "cmap", "name", "post"]) if (!tables.has(tag)) return broken(`no ${tag} table`);
  if (!tables.has("OS/2")) {
    try { bytes = withOs2(bytes, tables); tables = readTables(bytes); } catch (err) { return broken(err instanceof Error ? err.message : String(err)); }
  }
  // A font of one drawing gets empty variation tables, so it stretches as any other (core/seed).
  if (isStatic(tables)) {
    try { bytes = seedVariable(bytes); tables = readTables(bytes); } catch (err) { return broken(err instanceof Error ? err.message : String(err)); }
  }
  if (!tables.has("fvar") || !tables.has("gvar")) return broken(`${tables.has("fvar") ? "fvar" : "gvar"} without ${tables.has("fvar") ? "gvar" : "fvar"}`);

  try {
    // Every part of the app asks which characters there are: a map that can't be read is found here.
    glyphMap(tables.get("cmap")!);
    const axes = readAxes(tables.get("fvar")!);
    const names = readNames(tables.get("name")!);
    const copyright = nameText(names, 0);
    // fsSelection: bit 0 italic, bit 5 bold.
    const os2 = tables.get("OS/2"), selection = os2 && os2.length >= 64 ? view(os2).getUint16(62) : 0;
    return {
      ok: true,
      file: {
        bytes,
        family: nameText(names, 16) || nameText(names, 1),
        version: nameText(names, 5),
        copyright,
        trademark: nameText(names, 7) !== "",
        mark: claimedName(nameText(names, 7), nameText(names, 16) || nameText(names, 1)),
        glyphs: view(tables.get("maxp")!).getUint16(4),
        axes,
        weight: weightAxis(bytes),
        license: licenseOf(copyright, [nameText(names, 13), nameText(names, 14)].filter(Boolean).join("; "), nameText(names, 10)),
        bold: (selection & 0x20) !== 0,
        italic: (selection & 0x01) !== 0,
      },
    };
  } catch (err) {
    return broken(err instanceof Error ? err.message : String(err));
  }
}

const PERSONAL = /\bpersonal[\s-]+(use|usage|purposes?|projects?)\b|\bnon[\s-]?commercial\b|\bnot (free )?for commercial\b|\bby-nc\b/i;
/** Allows both, so the word "personal" sets no limit. */
const BOTH = /\bpersonal(\s+use)?\s*(and|or|&|\/|,|as well as)\s*(for\s+)?commercial\b|\bcommercial(\s+use)?\s*(and|or|&|\/|,|as well as)\s*(for\s+)?personal\b/i;

// Only complete statements count. A line break can introduce a condition on the next line.
const ONLY = /\bpersonal[\s-]+(?:use|usage|purposes?|projects?)\s+only\b|\bonly\s+for\s+personal\b/i;
const COMMERCIAL = /^(?:(?:also\s+)?(?:free|permitted|allowed)\s+for\s+commercial\s+use|commercial\s+use\s+(?:is\s+)?(?:also\s+)?(?:free|allowed|permitted)|free\s+for\s+personal\s+use,\s*including\s+commercial\s+projects?)$/i;
const allowsCommercial = (field: string) => field.split(/[.!;]/).some((sentence) => COMMERCIAL.test(sentence.trim()));

/** The license a font declares in its copyright (name 0) and license description and URL (names 13, 14); a limit to personal use is often only in its description (name 10). */
/** The name a trademark notice claims: the family's where it stands there, else the words before "is a trademark" or "™ Trademark of". */
export function claimedName(notice: string, family: string): string | null {
  if (family && notice.toLowerCase().includes(family.toLowerCase())) return family;
  const claim = /(?:^|[.;]\s+)([^.;]{1,60}?)\s*[®™]?\s*(?:(?:is|are) an? (?:registered )?|[-–—®™] ?(?:registered )?)trademark/iu.exec(notice);
  return claim?.[1]!.replace(/[®™"“”]/gu, "").trim() || null;
}

export function licenseOf(copyright: string, license: string, description = ""): License {
  const ofl = /SIL Open Font License,?\s*(Version\s*|v\.?\s*)?1\.1/i.test(license) || /openfontlicense\.org|scripts\.sil\.org\/OFL/i.test(license);
  const reserved = /reserved\s+font\s+names?/i.test(`${copyright} ${license}`);
  if (!ofl && !license.trim() && MADE_LINE.test(copyright)) return "own";
  if (ofl) return reserved ? "reserved" : "ofl";
  if (FREE.test(license)) return "free";
  const said = `${copyright} ${license} ${description}`;
  if (!PERSONAL.test(said) || BOTH.test(said)) return "unknown";
  return ONLY.test(said) || ![copyright, license, description].some(allowsCommercial) ? "personal" : "unknown";
}

/** A name in English where the font has one, else in any language it has. */
const nameText = (names: readonly NameRecord[], id: number): string => textOf(names, id)?.trim() ?? "";

/** The axes of an fvar table; a bad one makes the whole file unreadable. */
function readAxes(fvar: Uint8Array): Axis[] {
  const v = view(fvar);
  const first = v.getUint16(4), count = v.getUint16(8), size = v.getUint16(10);
  if (size < 20 || first + count * size > fvar.length) throw new Error("fvar runs past its end");
  const axes: Axis[] = [];
  for (let i = 0; i < count; i++) {
    const at = first + i * size;
    const tag = tagAt(fvar, at), min = v.getInt32(at + 4) / 65536, def = v.getInt32(at + 8) / 65536, max = v.getInt32(at + 12) / 65536;
    if (!TAG.test(tag) || !(min <= def && def <= max) || axes.some((a) => a.tag === tag)) throw new Error(`bad axis ${JSON.stringify(tag)} ${min} ${def} ${max}`);
    axes.push({ tag, min, default: def, max });
  }
  return axes;
}

/** A WOFF 1.0 file back to the font it packs: each table is stored as is or zlib-compressed. */
async function unpackWoff(woff: Uint8Array): Promise<Uint8Array> {
  const v = view(woff);
  const count = v.getUint16(12);
  if (44 + count * 20 > woff.length) throw new Error("table directory runs past the end of the file");
  let declared = 0;
  for (let i = 0; i < count; i++) declared += v.getUint32(44 + i * 20 + 12);
  if (declared > UNPACKED_MAX) throw new Error(`unpacks to ${declared} bytes, more than a font needs`);
  const tables: { tag: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20;
    const offset = v.getUint32(at + 4), compLength = v.getUint32(at + 8), origLength = v.getUint32(at + 12);
    if (offset + compLength > woff.length) throw new Error(`table ${tagAt(woff, at)} runs past the end of the file`);
    const stored = woff.subarray(offset, offset + compLength);
    const data = compLength === origLength ? stored : await inflate(stored, origLength);
    if (data.length !== origLength) throw new Error(`table ${tagAt(woff, at)} unpacks to the wrong length`);
    tables.push({ tag: tagAt(woff, at), data });
  }
  return writeFont(woff.subarray(4, 8), new Map(tables.map((t) => [t.tag, t.data])));
}

/** zlib data unpacked, stopping as soon as it runs past the length its table declares. */
async function inflate(data: Uint8Array, length: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const out = new Uint8Array(length);
  let at = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    if (at + r.value.length > length) { await reader.cancel(); throw new Error("unpacks past its declared length"); }
    out.set(r.value, at);
    at += r.value.length;
  }
  return at === length ? out : out.subarray(0, at);
}

/**
 * The opened file as a font the editor works with, beside the catalog's. `url` serves its bytes
 * on this page only (a blob: URL); `oflTemplate` is a catalog OFL.txt, whose license text travels
 * with an OFL font (oflText).
 */
export function openedFont(file: OpenedFile, origin: { readonly sha256: string; readonly fileName: string; readonly url: string; readonly oflTemplate: string }): CatalogFont {
  const stem = origin.fileName.replace(/\.[^.]+$/, "");
  return {
    id: `local-${origin.sha256.slice(0, 16)}`,
    category: null,
    family: file.family || stem || "Font",
    version: file.version,
    copyright: file.copyright,
    trademark: file.trademark,
    mark: file.mark,
    glyphs: file.glyphs,
    axes: withSynthetic(file.weight ? [...file.axes, file.weight] : file.axes, false),
    files: { upright: { path: origin.url, source: origin.fileName, bytes: file.bytes.length } },
    licenseFile: origin.oflTemplate,
    nameFile: origin.url,
    local: { sha256: origin.sha256, fileName: origin.fileName, license: origin.sha256 === BLANK_SHA256 ? "own" : file.license, bold: file.bold, italic: file.italic },
  };
}

/** OFL.txt for an opened OFL font: its own copyright line over the license text of a catalog OFL.txt. */
export function oflText(copyright: string, template: string): string {
  const start = template.indexOf("This Font Software is licensed");
  return `${copyright}\n\n${start >= 0 ? template.slice(start) : template}`;
}
