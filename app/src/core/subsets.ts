/** The character sets a made font can be cut down to. */
import { LANGS, type Key, type Lang } from "../i18n";
import { GROUPS } from "./charcheck";

/**
 * Largest first, the order of the Characters list; a link and a saved font name a set by these words.
 * "text" keeps only the characters of a text the user gives (`FontSettings.subsetText`), as for a logo.
 */
export const SUBSETS = ["all", "western-turkish", "western", "basic", "text"] as const;
export type Subset = (typeof SUBSETS)[number];

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const isControl = (c: number) => c < 0x20 || (c >= 0x7f && c < 0xa0);
const codePage = (name: string) => [...new TextDecoder(name).decode(Uint8Array.from(range(0x20, 0xff)))]
  .map((ch) => ch.codePointAt(0)!)
  .filter((c) => !isControl(c));

/** Basic Latin: the printable ASCII characters. */
const BASIC = range(0x20, 0x7e);

/**
 * Western European: what the Windows-1252 code page draws. Latin-1 plus œ, Ÿ, š, ž, the euro,
 * curly quotes and dashes, which French, Finnish and Estonian text and ordinary typography need.
 */
const WESTERN = codePage("windows-1252");

/** Western European and Turkish: Windows-1252 and Windows-1254 together, which adds Ğ ğ İ ı Ş ş. */
// The code page is older than the lira sign (2012).
const WESTERN_TURKISH = [...new Set([...WESTERN, ...codePage("windows-1254"), 0x20ba])];

const KEPT: Readonly<Record<Exclude<Subset, "text">, readonly number[] | null>> = { all: null, "western-turkish": WESTERN_TURKISH, western: WESTERN, basic: BASIC };

/** The most characters a text set holds: a logo or a headline, not a page. */
export const SUBSET_TEXT_MAX = 200;

/** The characters of a text set, as typed and joined to one sign (a font may have only one of the two), and the space, which a line needs. */
const textCodePoints = (text: string) => [...new Set([0x20, ...[...text, ...text.normalize("NFC")].map((ch) => ch.codePointAt(0)!).filter((c) => !isControl(c))])];

/**
 * The code points to keep; null keeps every glyph of the font. `text` is the text set's text; `drawn`, the characters
 * the user drew (core/draw), which every set keeps, as a symbol slot is in none.
 */
export function subsetCodePoints(subset: Subset, text = "", drawn = ""): readonly number[] | null {
  const kept = subset === "text" ? textCodePoints(text) : KEPT[subset];
  return kept && [...new Set([...kept, ...[...drawn].map((c) => c.codePointAt(0)!)])];
}

const keeps = (subset: Exclude<Subset, "text">, letter: string) => KEPT[subset]?.includes(letter.codePointAt(0)!) ?? true;
const group = (name: string) => GROUPS.find((g) => g.name === name)!.letters.filter((l) => /\p{L}/u.test(l));

/** A language of the interface, or one more a sample is in. */
export type TextLang = Lang | "el";

/**
 * The letters beyond ASCII each interface language and Greek write, with the key of the language's name; English
 * and Indonesian need none, and the fonts have none of Chinese, Japanese or Korean. German leaves out ẞ: German writes SS in capitals as well, and no set but
 * All keeps ẞ, so it would make every other set a problem.
 */
export const LANGUAGE_LETTERS: Readonly<Partial<Record<TextLang, { readonly name: Key; readonly letters: readonly string[] }>>> = {
  tr: { name: "group.Turkish", letters: group("Turkish") },
  de: { name: "group.German", letters: group("German").filter((l) => l !== "ẞ") },
  es: { name: "group.Spanish", letters: group("Spanish") },
  fr: { name: "group.French", letters: group("French") },
  it: { name: "group.Italian", letters: group("Italian") },
  pt: { name: "group.Portuguese", letters: group("Portuguese") },
  ru: { name: "group.Russian", letters: [..."АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя"] },
  el: { name: "group.Greek", letters: [..."ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρσςτυφχψωΆΈΉΊΌΎΏάέήίόύώ"] },
};

/**
 * Letters of a language that the font draws and the set leaves out of the made file; `drawn`, as in subsetCodePoints. None
 * for a text set: the user chose its letters.
 */
export function droppedLetters(subset: Subset, lang: TextLang, fontChars: ReadonlySet<number>, drawn = ""): string[] {
  if (subset === "text") return [];
  return (LANGUAGE_LETTERS[lang]?.letters ?? []).filter((l) => fontChars.has(l.codePointAt(0)!) && !keeps(subset, l) && !drawn.includes(l));
}

/**
 * The languages whose letters the download warns about: the interface's, the sample's, then those of the
 * browser's language list Fontbend speaks (navigator.languages, as "tr-TR"), each once.
 */
export function warnedLanguages(ui: Lang, sample: TextLang, browser: readonly string[]): TextLang[] {
  const out: TextLang[] = [ui];
  if (sample !== ui) out.push(sample);
  for (const code of browser) {
    const lang = LANGS.find((l) => l.code === code.toLowerCase().split("-")[0])?.code;
    if (lang && !out.includes(lang)) out.push(lang);
  }
  return out;
}

/** The smallest named set that keeps every one of the letters. */
export function keepingSubset(letters: readonly string[]): Subset {
  return SUBSETS.filter((s): s is Exclude<Subset, "text"> => s !== "text").reverse().find((s) => letters.every((l) => keeps(s, l)))!;
}
