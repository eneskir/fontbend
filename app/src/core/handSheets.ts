/** What the handwriting template asks for: each language's own letters beside A to Z, and the small letters more than once. */
import { BLANK_CHARS } from "./blank";
import { variantKey } from "./variants";

type Language = {
  /** Its number in the page's code: printed on paper, so it never changes. */
  readonly id: number;
  readonly small: string;
  /** Where they are not simply the small letters' capitals. */
  readonly capital?: string;
  /** Asked for on the first sheets only: today's leave them to core/ownSigns. */
  readonly signs?: string;
  /** Small letters the first sheets left out; their capitals are asked for too. */
  readonly more?: string;
  /** The country's own money, where the signs below do not have it. */
  readonly money?: string;
  /** An alphabet of its own, written before A to Z. */
  readonly first?: true;
};

const LANGUAGES: Readonly<Record<string, Language>> = {
  en: { id: 1, small: "" },
  tr: { id: 2, small: "çğıöşü", capital: "ÇĞİÖŞÜ", money: "₺" },
  pt: { id: 3, small: "àáâãçéêíóôõú" },
  es: { id: 4, small: "áéíñóúü", signs: "¡¿" },
  fr: { id: 5, small: "àâæçéèêëîïôœùûüÿ", signs: "«»" },
  de: { id: 6, small: "äöüß", capital: "ÄÖÜẞ", signs: "„“" },
  it: { id: 7, small: "àèéìîòù" },
  nl: { id: 8, small: "áäéèëíïóöúü" },
  pl: { id: 9, small: "ąćęłńóśźż", signs: "„”" },
  cs: { id: 10, small: "áčďéěíňóřšťúůýž", signs: "„“" },
  sk: { id: 11, small: "áäčďéíĺľňóôŕšťúýž", signs: "„“" },
  hu: { id: 12, small: "áéíóöőúüű", signs: "„”" },
  ro: { id: 13, small: "ăâîșț", signs: "„”" },
  hr: { id: 14, small: "čćđšž", signs: "„”" },
  sl: { id: 15, small: "čšž", signs: "„“" },
  lt: { id: 16, small: "ąčęėįšųūž", signs: "„“" },
  lv: { id: 17, small: "āčēģīķļņšūž" },
  et: { id: 18, small: "äõöüšž", signs: "„“" },
  fi: { id: 19, small: "äåö", more: "šž" },
  sv: { id: 20, small: "åäöé", more: "à" },
  da: { id: 21, small: "æøåé" },
  nb: { id: 22, small: "æøåéòô", more: "àó" },
  is: { id: 23, small: "áðéíóúýþæö", signs: "„“" },
  ca: { id: 24, small: "àçèéíïòóúü", signs: "·«»" },
  sq: { id: 25, small: "çë" },
  vi: { id: 26, small: "ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ" },
  ru: { id: 27, small: "абвгдеёжзийклмнопрстуфхцчшщъыьэюя", signs: "«»", first: true },
  uk: { id: 28, small: "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя", signs: "«»", money: "₴", first: true },
  bg: { id: 29, small: "абвгдежзийклмнопрстуфхцчшщъьюя", signs: "„“", first: true },
  el: { id: 30, small: "αβγδεζηθικλμνξοπρσςτυφχψωάέήίόύώϊϋΐΰ", capital: "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩΆΈΉΊΌΎΏΪΫ", signs: "«»", first: true },
  id: { id: 31, small: "" },
};
/** The languages there is a template for, by their codes. */
export const HAND_LANGS: readonly string[] = Object.keys(LANGUAGES);
/** How many times each small letter can be written. */
export const HAND_TIMES = [1, 2, 3] as const;
export type HandTimes = (typeof HAND_TIMES)[number];
/** The boxes on a page: seven across, nine down. */
export const HAND_COLS = 7, HAND_ROWS = 9;
/** A language's number and the page's share the nine bits of the code: eight pages of the first sheets, then as many of today's. */
const MOST = 8;

const ALPHABET = "abcdefghijklmnopqrstuvwxyz", FIGURES = "0123456789", FIRST_SIGNS = ".,:;!?'\"-()&@#%$€/+=*";
/** The signs no other box has the strokes of, the most used first: the rest of a keyboard's, the quotes and the dashes are made from these (core/ownSigns). */
const TEXT_SIGNS = ".,?!'-(/&@%", OTHER_SIGNS = "€$£#+*<[{~";

function keysIn(lang: string, times: HandTimes, firstSheets: boolean): readonly string[] {
  const { small: known, capital: capitals = known.toUpperCase(), signs = "", more = "", money = "", first } = LANGUAGES[lang] ?? LANGUAGES.en!;
  const small = firstSheets ? known : known + more, capital = firstSheets ? capitals : capitals + more.toUpperCase();
  const join = (own: string, latin: string) => (first ? own + latin : latin + own), again = [...(first ? small : ALPHABET + small)];
  return [...join(capital, ALPHABET.toUpperCase()), ...join(small, ALPHABET), ...FIGURES, ...(firstSheets ? FIRST_SIGNS + signs : TEXT_SIGNS + money + OTHER_SIGNS),
    ...Array.from({ length: times - 1 }, (_, i) => again.map((c) => variantKey(c, i + 1))).flat()];
}
const inPages = (keys: readonly string[], per = HAND_COLS * HAND_ROWS) => Array.from({ length: Math.ceil(keys.length / per) }, (_, i) => keys.slice(i * per, (i + 1) * per));

/** The keys of a language's drawings in the order they are written: every character once, then the small letters a second and a third time, as their other shapes. */
export const handKeys = (lang: string, times: HandTimes): readonly string[] => keysIn(lang, times, false);
/** The same keys, page by page. A template with more times starts with the very same boxes, so its code need not say how many. */
export const handPages = (lang: string, times: HandTimes): readonly (readonly string[])[] => inPages(handKeys(lang, times));

/** Pages printed before the languages came: Latin and Turkish letters on two pages, six boxes across and eight down. */
export const OLD_COLS = 6, OLD_ROWS = 8;
export const OLD_PAGES: readonly (readonly string[])[] = [0, 1].map((i) => [...BLANK_CHARS].slice(i * OLD_COLS * OLD_ROWS, (i + 1) * OLD_COLS * OLD_ROWS));

/** The number a page is known by, 1 to 511. */
export const pageNumber = (lang: string, page: number): number => ((LANGUAGES[lang] ?? LANGUAGES.en!).id * 2 + 1) * MOST + page;
/** The keys on the page with that number, a page of the first sheets included; null where there is none. */
export function keysOf(number: number): readonly string[] | null {
  const page = number % MOST, sheet = (number - page) / MOST, lang = HAND_LANGS.find((l) => LANGUAGES[l]!.id === sheet >> 1);
  return (lang !== undefined && inPages(keysIn(lang, 3, sheet % 2 === 0))[page]) || null;
}
