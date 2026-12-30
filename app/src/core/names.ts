/**
 * Gives a built font its own name and Fontbend's signature. HarfBuzz keeps the variable font's
 * names (an instance of Fraunces would still call itself "Fraunces 9pt Black"), so the name
 * table is written here, together with the style bits Windows and macOS group families by.
 */
import { readTables, view, writeFont } from "./sfnt";

/** The four styles Windows links in one family, so the B and I buttons of Word and other apps find the bold and the italic. */
export type Style = "Regular" | "Italic" | "Bold" | "Bold Italic";
export const leans = (style: Style): boolean => style.endsWith("Italic");
export type NameRecord = { platform: number; encoding: number; language: number; id: number; text: string };

export const SIGNATURE = "Made with Fontbend (fontbend.com)";

/**
 * What the maker of a font says about it: their name as its designer, their address, and the
 * font's version. The original copyright and license stay: the OFL lets a modified font add its
 * maker's copyright but not drop the original's.
 */
export type FontInfo = { readonly designer?: string; readonly url?: string; readonly version?: string; readonly year?: number; /** How the font may be used, for one drawn from nothing: a changed font keeps the license it came with. */ readonly license?: string; readonly licenseUrl?: string };
/** A version as fonts write it: 1.0, 2.015. */
export const VERSION = /^\d{1,4}\.\d{1,3}$/;
/** An address a font can point to. */
export const ADDRESS = /^https?:\/\/[^\s/$.?#][^\s]*$/i;
const WITH = "with Fontbend (fontbend.com).";
/** The whole copyright of a font drawn in Fontbend from nothing: at most its maker's line, then Fontbend's. */
export const MADE_LINE = /^(?:Modified with|(?:Copyright \d{4} [^\n]+\n)?Made with) Fontbend \(fontbend\.com\)\.$/;

/** What a font under the OFL says of its license. */
export const OFL_TERMS = { license: "This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org", licenseUrl: "https://openfontlicense.org" } as const;
/** The license of Fontbend's own fonts, as their files say it (scripts/build-own-fonts.py). */
export const FREE = /\bMIT No Attribution\b|opensource\.org\/licenses?\/mit-0/i;

// Name IDs: 0 copyright, 1 family, 2 subfamily, 3 unique ID, 4 full name, 6 PostScript name,
// 10 description, 16/17 typographic family and subfamily, 21/22 WWS family and subfamily,
// 25 variations PostScript prefix.
const REWRITTEN = new Set([0, 1, 2, 3, 4, 6, 10, 16, 17, 21, 22, 25]);
const WINDOWS = { platform: 3, encoding: 1, language: 0x409 };

/** The name records of a name table that can be read as text (Windows Unicode and Mac Roman). */
export function readNames(name: Uint8Array): NameRecord[] {
  const v = view(name);
  const count = v.getUint16(2), storage = v.getUint16(4);
  const out: NameRecord[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12;
    const [platform, encoding, language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((o) => v.getUint16(at + o)) as [number, number, number, number, number, number];
    const bytes = name.subarray(storage + offset, storage + offset + length);
    if (platform === 3 || platform === 0) {
      let text = "";
      for (let k = 0; k + 1 < bytes.length; k += 2) text += String.fromCharCode((bytes[k]! << 8) | bytes[k + 1]!);
      out.push({ platform, encoding, language, id, text });
    } else if (platform === 1 && encoding === 0) {
      out.push({ platform, encoding, language, id, text: new TextDecoder("macintosh").decode(bytes) });
    }
  }
  return out;
}

/** What a font says under `id`: in Windows' English record, else any of Windows', else any at all, as some fonts have only the Mac's. */
export function textOf(names: readonly NameRecord[], id: number): string | undefined {
  const all = names.filter((r) => r.id === id);
  return (all.find((r) => r.platform === 3 && r.language === 0x409) ?? all.find((r) => r.platform === 3) ?? all[0])?.text;
}

/** Windows' font menus and GDI read at most 31 characters of a family name. */
const MENU_MAX = 31;

/** Four hex digits standing for a settings code too long to spell out. */
const digest = (code: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0").slice(-4).toUpperCase();
};

/** Latin letters that Unicode does not split into a plain letter and an accent. */
const PLAIN: Readonly<Record<string, string>> = { ı: "i", ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D", ð: "d", Ð: "D", ß: "ss", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE", þ: "th", Þ: "Th" };
const UNSPLIT = new RegExp(`[${Object.keys(PLAIN).join("")}]`, "g");

/** The ASCII letters and digits of a name: "Çığ" reads "Cig", and a letter of another script goes. */
const asciiLetters = (text: string) => text.replace(UNSPLIT, (c) => PLAIN[c] ?? "").normalize("NFKD").replace(/[^A-Za-z0-9]/g, "");

/**
 * A family without spaces ("Fontbend" when nothing is left of it), a hyphen, then the settings
 * code without spaces (or the style when nothing moved); at most 63 characters, so a code that
 * does not fit becomes its digest and the name stays its own. A `linked` font's code leaves its style out, so both are said.
 */
export function stemOf(family: string, style: string, code: string, linked = false): string {
  const fam = family || "Fontbend", styled = style.replace(/ /g, "");
  const tail = `${code.replace(/ /g, "")}${linked && code && style !== "Regular" ? styled : ""}` || styled;
  const full = `${fam}-${tail}`;
  return full.length <= 63 ? full : `${fam.slice(0, 63 - 5)}-${digest(tail)}`;
}

/** A PostScript name, which may hold only ASCII: the family's letters and digits written plain, then the code or the style. */
export const postScriptName = (family: string, style: string, code = "", linked = false) => stemOf(asciiLetters(family), style, code, linked);

/** The first `most` units of a text, never half a character. */
export const cutTo = (text: string, most: number) => text.slice(0, most).replace(/[\uD800-\uDBFF]$/, "");

/** The family as Windows' menus show it: the family and the code, or the code's digest when that is too long. */
export function menuFamily(family: string, code: string): string {
  if (!code) return family;
  const full = `${family} ${code}`;
  return full.length <= MENU_MAX ? full : `${cutTo(family, MENU_MAX - 5).trimEnd()} ${digest(code)}`;
}

/** The original copyright with a line added; a font drawn in Fontbend from nothing has no other maker, so it was made with it, not modified. */
function copyrightOf(original: string | undefined, maker: string | undefined): string {
  if (original && !MADE_LINE.test(original)) return [original, maker, `Modified ${WITH}`].filter(Boolean).join("\n");
  return [maker || original?.match(/^Copyright .*$/m)?.[0], `Made ${WITH}`].filter(Boolean).join("\n");
}

/**
 * The name table of a built font: the family the user chose with the settings code, one style,
 * the original copyright with a line added, and the signature. Windows' menus list the family
 * with the code ("My Fraunces wght1100 opsz72"); apps that read typographic names (16, 17) group
 * every download of one family and show the code as the style. `menu` stands in for the code in every name but the
 * PostScript one, for a font that menus show under its own name alone. Records it does not name (license,
 * designer, the names STAT and fvar point to) stay as they were, on every platform.
 */
export function writeNames(name: Uint8Array, opts: { family: string; style: Style; code?: string; menu?: string | undefined; linked?: boolean; signed?: boolean; variable: boolean; info?: FontInfo }): Uint8Array {
  const old = readNames(name);
  const info = opts.info ?? {};
  const designer = info.designer?.trim(), url = info.url?.trim(), version = info.version?.trim();
  // A font anyone may sell becomes its maker's once it is made anew: neither the free license nor the first maker's line stays.
  const free = FREE.test(textOf(old, 13) ?? "");
  // 5 version, 9 designer, 12 designer's address, 13 license, 14 its address: the maker's replace the original's, on every platform.
  const own = new Set([...(version ? [5] : []), ...(designer ? [9] : []), ...(url ? [12] : []), ...(info.license || free ? [13, 14] : [])]);
  const kept = keptRecords(name).filter((r) => !own.has(r.id));
  const code = opts.menu ?? opts.code ?? "";
  const ps = postScriptName(opts.family, opts.style, opts.code, opts.linked);
  // Two families whose letters all drop out of the PostScript name are still told apart.
  const lost = !/[A-Za-z]/.test(asciiLetters(opts.family)) && /\p{L}/u.test(opts.family);
  const full = code ? `${opts.family} ${code}` : opts.family;
  const fresh = new Map<number, string>([
    [0, copyrightOf(free ? undefined : textOf(old, 0), designer && `Copyright ${info.year ?? new Date().getFullYear()} ${designer}`)],
    [1, menuFamily(opts.family, code)],
    [2, opts.style],
    [3, `${ps};Fontbend${lost ? `;${opts.family}` : ""}`],
    [4, opts.style === "Regular" ? full : `${full} ${opts.style}`],
    [6, ps],
    [10, opts.signed === false ? textOf(old, 10) ?? "" : SIGNATURE],
  ]);
  if (code) {
    fresh.set(16, opts.family);
    fresh.set(17, opts.style === "Regular" ? code : `${code} ${opts.style}`);
  }
  if (opts.variable) fresh.set(25, ps.replace(/-.*$/, "") + (lost ? digest(opts.family) : ""));
  if (version) fresh.set(5, `Version ${version}`);
  if (designer) fresh.set(9, designer);
  if (url) fresh.set(12, url);
  if (info.license) fresh.set(13, info.license);
  if (info.license && info.licenseUrl) fresh.set(14, info.licenseUrl);
  if (!fresh.get(10)) fresh.delete(10);
  const all = [
    ...kept,
    ...[...fresh].map(([id, text]) => ({ ...WINDOWS, id, bytes: utf16(text) })),
  ].sort(inOrder);
  return pack(all);
}

type RawRecord = { platform: number; encoding: number; language: number; id: number; bytes: Uint8Array };

const keptRecords = (name: Uint8Array): RawRecord[] => records(name).filter((r) => !REWRITTEN.has(r.id));

function records(name: Uint8Array): RawRecord[] {
  const v = view(name);
  const count = v.getUint16(2), storage = v.getUint16(4);
  const out: RawRecord[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12;
    const id = v.getUint16(at + 6);
    const length = v.getUint16(at + 8), offset = v.getUint16(at + 10);
    out.push({ platform: v.getUint16(at), encoding: v.getUint16(at + 2), language: v.getUint16(at + 4), id, bytes: name.slice(storage + offset, storage + offset + length) });
  }
  return out;
}

/** `font` with more copyright lines, for letters that come from open fonts. They bring their license to a font that had none of its own, or that anyone may sell. */
export function addCopyright(font: Uint8Array, lines: readonly string[]): Uint8Array {
  const tables = readTables(font), name = tables.get("name");
  if (!name || !lines.length) return font;
  const old = readNames(name), terms = textOf(old, 13), open = !terms || FREE.test(terms);
  const rest = records(name).filter((r) => !(r.platform === WINDOWS.platform && r.id === 0) && !(open && (r.id === 13 || r.id === 14)));
  const fresh: [number, string][] = [[0, [textOf(old, 0), ...lines].filter(Boolean).join("\n")], ...(open ? ([[13, OFL_TERMS.license], [14, OFL_TERMS.licenseUrl]] as [number, string][]) : [])];
  return writeFont(font, tables.set("name", pack([...rest, ...fresh.map(([id, text]) => ({ ...WINDOWS, id, bytes: utf16(text) }))].sort(inOrder))));
}

/** The name table with `texts` added under numbers of their own, for the tables that name things by number (fvar, STAT). */
export function addNames(name: Uint8Array, texts: readonly string[]): { name: Uint8Array; ids: number[] } {
  const old = records(name), first = Math.max(255, ...old.map((r) => r.id)) + 1, ids = texts.map((_, i) => first + i);
  return { name: pack([...old, ...texts.map((text, i) => ({ ...WINDOWS, id: ids[i]!, bytes: utf16(text) }))].sort(inOrder)), ids };
}

const inOrder = (a: RawRecord, b: RawRecord) => a.platform - b.platform || a.encoding - b.encoding || a.language - b.language || a.id - b.id;

function utf16(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) { out[i * 2] = text.charCodeAt(i) >> 8; out[i * 2 + 1] = text.charCodeAt(i) & 0xff; }
  return out;
}

function pack(records: RawRecord[]): Uint8Array {
  const storage = 6 + records.length * 12;
  const size = storage + records.reduce((n, r) => n + r.bytes.length, 0);
  if (size - storage > 0xffff) throw new Error("name table too large");
  const out = new Uint8Array(size);
  const w = view(out);
  w.setUint16(0, 0); w.setUint16(2, records.length); w.setUint16(4, storage);
  let offset = 0;
  records.forEach((r, i) => {
    const at = 6 + i * 12;
    [r.platform, r.encoding, r.language, r.id, r.bytes.length, offset].forEach((x, k) => w.setUint16(at + k * 2, x));
    out.set(r.bytes, storage + offset);
    offset += r.bytes.length;
  });
  return out;
}

/**
 * STAT for a made font, or null when it needs none. Windows adds the name of every STAT value
 * that is not elidable to the family ("My Fraunces 72pt"), so the values of axes the font no
 * longer varies go; a static font keeps no STAT at all.
 */
export function pruneStat(stat: Uint8Array, fvar: Uint8Array | undefined): Uint8Array | null {
  if (!fvar) return null;
  const f = view(fvar);
  const variable = new Set(Array.from({ length: f.getUint16(8) }, (_, i) => tag(fvar, f.getUint16(4) + i * f.getUint16(10))));
  const out = stat.slice();
  const v = view(out), axisSize = v.getUint16(4), axesAt = v.getUint32(8), count = v.getUint16(12), valuesAt = v.getUint32(14);
  const axisTag = (i: number) => tag(out, axesAt + i * axisSize);
  const kept = Array.from({ length: count }, (_, i) => v.getUint16(valuesAt + i * 2)).filter((offset) => {
    const at = valuesAt + offset;
    const axes = v.getUint16(at) === 4 ? Array.from({ length: v.getUint16(at + 2) }, (_, k) => v.getUint16(at + 8 + k * 6)) : [v.getUint16(at + 2)];
    return axes.every((a) => variable.has(axisTag(a)));
  });
  // The offsets list shrinks in place; the values it no longer points to stay as unused bytes.
  kept.forEach((offset, i) => v.setUint16(valuesAt + i * 2, offset));
  v.setUint16(12, kept.length);
  return out;
}

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** The head table with the font's revision set to `version` (16.16 fixed). */
export function writeRevision(head: Uint8Array, version: string): Uint8Array {
  const h = head.slice();
  view(h).setInt32(4, Math.round(Number(version) * 65536));
  return h;
}

/** OS/2 fsSelection and head macStyle for one style; a font named by its settings is regular or italic at any weight (core/download). */
export function writeStyleBits(os2: Uint8Array, head: Uint8Array, style: Style): { os2: Uint8Array; head: Uint8Array } {
  const ITALIC = 0x01, BOLD = 0x20, REGULAR = 0x40, OBLIQUE = 0x200;
  const o = os2.slice(), h = head.slice();
  const fs = view(o).getUint16(62) & ~(ITALIC | BOLD | REGULAR | OBLIQUE);
  const bits = (leans(style) ? ITALIC : 0) | (style.startsWith("Bold") ? BOLD : 0);
  view(o).setUint16(62, fs | (bits || REGULAR));
  const mac = view(h).getUint16(44) & ~0x3;
  view(h).setUint16(44, mac | (leans(style) ? 0x2 : 0) | (style.startsWith("Bold") ? 0x1 : 0));
  return { os2: o, head: h };
}
