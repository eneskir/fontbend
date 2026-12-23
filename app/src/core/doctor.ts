/**
 * What goes wrong with a font once it is in use, found in its file: languages it can't write, letters that all stand
 * the same distance apart, text that sits high or low in a button, lines that are taller on Windows than on a Mac,
 * and a license bit that keeps it out of documents. All but the last can be put right (core/fill, core/evenPairs,
 * core/spacing); nothing here is about taste.
 */
import { checkCharacters } from "./charcheck";
import { codePoints } from "./cmap";
import { canEven } from "./evenPairs";
import { lacks } from "./fill";
import { readTables, view } from "./sfnt";
import { capTop } from "./spacing";

export type Finding =
  /** Characters the font lacks: the ones that can be made from its own, the ones that can't, and the languages that need them. */
  | { readonly kind: "letters"; readonly missing: readonly string[]; readonly never: readonly string[]; readonly languages: readonly string[] }
  /** No pair of letters has spacing of its own. */
  | { readonly kind: "pairs" }
  /** Where capitals sit against the middle of a line, in hundredths of the size: over 0 low, under 0 high; null where they sit well. `mac`, `windows`: line heights in hundredths, null where they agree. */
  | { readonly kind: "lines"; readonly off: number | null; readonly mac: number | null; readonly windows: number | null }
  /** The maker lets no document carry the font. */
  | { readonly kind: "embed" };

/** Text this far from the middle of a line, as a share of the size, looks out of place in a button. */
const OFF = 0.05;
/** Line heights this far apart move a page's text. */
const APART = 0.02;

/** Signs a program puts another in for by itself, so a text looks right without them: the space and the hyphen that hold two words together, the hyphen of a broken line. */
const STOOD_IN = new Set(["\u00a0", "\u00ad", "\u2010", "\u2011"]);

/** Every finding in `font`, the ones that stop a text first. */
export function examine(font: Uint8Array): Finding[] {
  const tables = readTables(font), out: Finding[] = [], { letters, never, ...lack } = lacks(font), signs = lack.signs.filter((c) => !STOOD_IN.has(c));
  if (letters.length || signs.length || never.length) {
    const chars = codePoints(tables.get("cmap")!);
    // A font without a plain alphabet, such as one of symbols, isn't short of a language.
    const latin = [..."aeiou"].some((c) => chars.has(c.codePointAt(0)!)) || [..."AEIOU"].some((c) => chars.has(c.codePointAt(0)!)), lost = new Set([...letters, ...never]);
    out.push({ kind: "letters", missing: [...letters, ...signs], never, languages: latin ? checkCharacters(chars).filter((g) => g.missing.some((c) => lost.has(c))).map((g) => g.name) : [] });
  }
  if (canEven(font)) out.push({ kind: "pairs" });
  const lines = heights(tables);
  if (lines) out.push(lines);
  const os2 = tables.get("OS/2");
  if (os2 && (view(os2).getUint16(8) & 0xf) === 2) out.push({ kind: "embed" });
  return out;
}

function heights(tables: Map<string, Uint8Array>): Finding | null {
  const hhea = tables.get("hhea"), os2 = tables.get("OS/2"), head = tables.get("head");
  if (!hhea || !head || !os2 || os2.length < 78) return null;
  const h = view(hhea), o = view(os2), em = view(head).getUint16(18), top = capTop(tables);
  const mac = (h.getInt16(4) - h.getInt16(6) + h.getInt16(8)) / em;
  // Windows reads the typo values only where the font says so (USE_TYPO_METRICS).
  const windows = (o.getUint16(62) & 0x80 ? o.getInt16(68) - o.getInt16(70) + o.getInt16(72) : o.getUint16(74) + o.getUint16(76)) / em;
  const off = top === null ? 0 : ((h.getInt16(4) + h.getInt16(6)) / 2 - top / 2) / em, apart = Math.abs(mac - windows) > APART;
  if (Math.abs(off) <= OFF && !apart) return null;
  const percent = (n: number) => Math.round(n * 100);
  return { kind: "lines", off: Math.abs(off) > OFF ? percent(off) : null, mac: apart ? percent(mac) : null, windows: apart ? percent(windows) : null };
}

/** Whether Fontbend can put it right. */
export const canFix = (f: Finding): boolean => f.kind === "letters" ? f.missing.length > 0 : f.kind !== "embed";
