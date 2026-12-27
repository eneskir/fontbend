/**
 * An alphabet a font lacks, Cyrillic or Greek. Letters that look like a Latin one are the font's own (А is its A), so
 * they are drawn as the rest of it. The others come from a donor font (core/addScript).
 */
import { ID, type CatalogFont, type Category } from "./catalog";
import { glyphMap } from "./cmap";
import { outline } from "./glyf";
import { readTables } from "./sfnt";
import { inkAt } from "./stem";

type Range = readonly [from: number, to: number];
export type ScriptInfo = {
  readonly ranges: readonly Range[];
  /** Signs written with the script, taken along when the font lacks them. */
  readonly signs: string;
  /** Letters that stand for the script: a font with these has it. */
  readonly core: string;
  /** Each letter that looks as a Latin one does, and that one. */
  readonly latin: Readonly<Record<string, string>>;
  /** The script's bits in OS/2: its block, and the code page Windows lists it under. */
  readonly block: number; readonly page: number;
  /** Its name in layout tables. */
  readonly tag: string;
};
const alike = (theirs: string, latin: string) => { const l = [...latin]; return Object.fromEntries([...theirs].map((c, i) => [c, l[i]!])); };

export const SCRIPTS = {
  cyrillic: {
    ranges: [[0x400, 0x45f], [0x490, 0x4ff]], signs: "№₽₴₸", core: "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюя",
    latin: alike("АВЕКМНОРСТХаеорсухЅІЈѕіјЀЁЇѐёїҺһӀӏӐӑӒӓӔӕӖӗӘәӦӧ", "ABEKMHOPCTXaeopcyxSIJsijÈËÏèëïHhIlĂăÄäÆæĔĕƏəÖö"), block: 9, page: 2, tag: "cyrl",
  },
  greek: {
    ranges: [[0x370, 0x3ff]], signs: "", core: "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρστυφχψως",
    latin: alike("ΑΒΕΖΗΙΚΜΝΟΡΤΥΧοόΪΫϲϹϳͿ\u037e", "ABEZHIKMNOPTYXoóÏŸcCjJ;"), block: 7, page: 3, tag: "grek",
  },
} as const satisfies Readonly<Record<string, ScriptInfo>>;
export type Script = keyof typeof SCRIPTS;
export const SCRIPT_IDS = Object.keys(SCRIPTS) as Script[];

export const codeOf = (c: string) => c.codePointAt(0)!;

/** Script → the catalog id of the font its letters come from. */
export type Scripts = Readonly<Partial<Record<Script, string>>>;

/** "cyrillic.literata,greek.inter", in the order of SCRIPTS; "" for none. */
export const scriptsText = (scripts: Scripts): string => SCRIPT_IDS.flatMap((s) => (scripts[s] ? [`${s}.${scripts[s]}`] : [])).join(",");

/** What `text` says, or null when it says nothing Fontbend writes. */
export function readScripts(text: string): Scripts | null {
  const scripts: Partial<Record<Script, string>> = {};
  for (const part of text ? text.split(",") : []) {
    const [script, from] = part.split(".") as [Script, string | undefined];
    if (!SCRIPT_IDS.includes(script) || !from || !ID.test(from)) return null;
    scripts[script] = from;
  }
  return scriptsText(scripts) === text ? scripts : null;
}

/** Every character of the scripts, which a made font keeps in any character set. */
export const scriptChars = (scripts: Scripts): string => String.fromCodePoint(...SCRIPT_IDS.filter((s) => scripts[s]).flatMap(charsOf));
/** Every character of a script and its signs. */
export const charsOf = (script: Script): number[] => [...(SCRIPTS[script].ranges as readonly Range[]).flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i)), ...[...SCRIPTS[script].signs].map(codeOf)];

/** The catalog fonts that write each script. */
const WRITERS: Readonly<Record<Script, readonly string[]>> = {
  cyrillic: ["commissioner", "inter", "roboto-flex", "nunito", "geologica", "science-gothic", "literata", "playfair", "jetbrains-mono", "martian-mono", "shantell-sans", "caveat"],
  greek: ["commissioner", "inter", "roboto-flex", "geologica", "literata", "jetbrains-mono"],
};
/** Which of them suit a kind of font best, the first ones first (looked at side by side, 23.12.2026). */
const SUITED: Readonly<Partial<Record<Category, readonly string[]>>> = { serif: ["literata", "playfair"], slab: ["literata", "playfair"], display: ["science-gothic", "roboto-flex"], mono: ["jetbrains-mono", "martian-mono"], handwriting: ["shantell-sans", "caveat"] };
const GROTESQUE = new Set(["instrument-sans", "big-shoulders"]);

/** The fonts `font` can take `script` from, the best suited first. `serif`: a font the user opened has serifs. */
export function scriptDonors(font: CatalogFont, script: Script, fonts: readonly CatalogFont[], serif: boolean): CatalogFont[] {
  // A font of one width or many, as its slider says, takes letters drawn for many.
  const kind = font.axes.some((a) => a.tag === "MONO") ? "sans" : font.category ?? (serif ? "serif" : "sans"), first = [...(SUITED[kind] ?? []), ...(GROTESQUE.has(font.id) ? ["inter"] : [])];
  const order = [...new Set([...first, ...WRITERS[script]])];
  return order.flatMap((id) => (WRITERS[script].includes(id) && id !== font.id ? fonts.filter((f) => !f.local && f.id === id) : []));
}

/** The scripts a font can be given, and whether it has serifs; none for one without the Latin letters the others are fitted to. */
export function scriptOffers(font: Uint8Array): { readonly lacks: readonly Script[]; readonly serif: boolean; readonly fits: boolean } {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), at = (c: string) => { const g = map.get(codeOf(c)), o = g === undefined ? null : outline(tables, g); return o?.points.length ? o : null; };
  const h = at("H"), x = at("x") ?? at("H"), n = at("n") ?? at("H");
  if (!h || !x || !n || (!at("l") && !at("H"))) return { lacks: [], serif: false, fits: false };
  const top = Math.max(...h.points.map((p) => p.y)), foot = inkAt(h, top * 0.015)[0], stem = inkAt(h, top * 0.25)[0];
  return { lacks: SCRIPT_IDS.filter((s) => !writes(map, s)), serif: !!foot && !!stem && foot[1] - foot[0] > 1.5 * (stem[1] - stem[0]), fits: true };
}

/** Whether a font with these characters writes the script. */
export const writes = (chars: { has(code: number): boolean }, script: Script): boolean => [...SCRIPTS[script].core].every((c) => chars.has(codeOf(c)));
