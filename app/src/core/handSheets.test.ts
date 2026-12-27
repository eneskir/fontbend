import { beforeAll, describe, expect, it } from "vitest";
import { assemble, inPlace } from "./assemble";
import { blankFont, BLANK_SHA256 } from "./blank";
import type { CatalogFont } from "./catalog";
import { glyphMap } from "./cmap";
import type { Drawings } from "./draw";
import { setHandwriting, startEditing } from "./editor";
import { HAND_LANGS, handKeys, handPages, HAND_TIMES, keysOf, pageNumber } from "./handSheets";
import { KIT, kitDrawings } from "./kit";
import { openedFont, readFontFile } from "./open";
import { readTables } from "./sfnt";
import { variantOf } from "./variants";

/**
 * What each language is written with, by Unicode CLDR: its letters beside a to z, and the signs of its exemplar,
 * number and quotation sets that a plain keyboard (ASCII) does not have.
 */
const NEEDED: Readonly<Record<string, readonly [letters: string, signs: string]>> = {
  en: ["", "§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  tr: ["çğıöşü", "§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  pt: ["áàâãçéêíóôõú", "§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  es: ["áéíñóúü", "¡§«»¿\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  fr: ["àâæçéèêëîïôœùûüÿ", "§«²³»ʳˢᵈᵉ\u2010\u2011–—’“”†‡…\u202f‰\u2212"],
  de: ["äößü", "§«»\u2010\u2011–—‘‚“„…‰\u2212"],
  it: ["àéèìòù", "«»\u2011—’“”…‰\u2212"],
  nl: ["í\u0301áäéëïóöúü", "§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  pl: ["ąćęłńóśźż", "\u00a0§«°»\u2010\u2011–—”„†‡…‰′″"],
  cs: ["áčďéěíňóřšťúůýž", "\u00a0§\u2010\u2011–‘‚“„…‰"],
  sk: ["žáäčďéíĺľňóôŕšťúý", "\u00a0§\u2010\u2011–‘‚“„…‰"],
  hu: ["áéíóöőúüű", "\u00a0§«»\u2011–’”„…‰⁒⟨⟩"],
  ro: ["ăâîșț", "«»\u2010\u2011–—‘“”„…‰\u2212"],
  hr: ["žčćđš", "\u2010\u2011–—‘’‚“”„…‰′″\u2212"],
  sl: ["čšž", "«»\u2011–‘‚“„‟…‰\u2212"],
  lt: ["ąčęėįšųūž", "\u00a0\u2010\u2011–—“„…‰\u2212"],
  lv: ["āčēģīķļņšūž", "\u00a0§\u2010\u2011–—‘’‚“”„†‡…‰′″"],
  et: ["šžõäöü", "\u00a0\u2011–‘‚“„‰\u2212"],
  fi: ["šžåäö", "§»\u2010\u2011–’”…\u202f‰\u2212"],
  sv: ["àéåäö", "\u00a0§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  da: ["æøå", "§\u2010\u2011–‘’“”†…‰′″\u2212"],
  nb: ["àéóòôæøå", "\u00a0§«»¿\u2011–‘’“”†‡…‰′″\u2212"],
  is: ["áðéíóúýþæö", "§\u2010\u2011–—‘‚“„†‡…‰′″\u2212"],
  ca: ["·àçéèíïóòúü", "¡§«»¿\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  sq: ["çë", "\u00a0§«»\u2010\u2011–—‘’“”…‰′″"],
  vi: ["àảãáạăằẳẵắặâầẩẫấậđèẻẽéẹêềểễếệìỉĩíịòỏõóọôồổỗốộơờởỡớợùủũúụưừửữứựỳỷỹýỵ", "§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
  ru: ["абвгдеёжзийклмнопрстуфхцчшщъыьэюя", "\u00a0§«»\u2010\u2011–—‘‚“„…‰"],
  uk: ["абвгґдеєжзиіїйклмнопрстуфхцчшщьюяʼ", "\u00a0§«»\u2011–’“„‰№"],
  bg: ["абвгдежзийклмнопрстуфхцчшщъьюя", "\u00a0§\u2010\u2011–—‘‚“„…‰″№"],
  el: ["αάβγδεέζηήθιίϊΐκλμνξοόπρσςτυύϋΰφχψωώ", "§«»\u2010\u2011–—“”…‰\u2212"],
  id: ["", "§\u2010\u2011–—‘’“”†‡…‰′″\u2212"],
};
/** Not in the font: the narrow space French and Finnish set in long numbers, which is as blank from any other font, and the loose accent of the rare Dutch j́, which is two characters. */
const LEFT_OUT: Readonly<Record<string, string>> = { fr: "\u202f", fi: "\u202f", nl: "\u0301" };
const KEYBOARD = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
const MONEY: Readonly<Record<string, string>> = { tr: "₺", uk: "₴", ru: "₽", vi: "₫" };

/** Every box of a language's sheet written in. */
const written = (lang: string): Drawings => {
  const ready = kitDrawings(KIT), plain = { d: "M40 0L40 700L300 700L300 0Z", advance: 340 };
  return Object.fromEntries(handKeys(lang, 1).map((c) => [c, ready[c] ?? plain]));
};

describe("Handwriting sheets", () => {
  let blank: CatalogFont, bytes: Uint8Array;
  beforeAll(async () => {
    const opened = await readFontFile(blankFont() as Uint8Array<ArrayBuffer>, async (b) => b);
    if (!opened.ok) throw new Error(opened.problem.kind);
    bytes = opened.file.bytes;
    blank = openedFont(opened.file, { sha256: BLANK_SHA256, fileName: "Blank.ttf", url: "blank:", oflTemplate: "" });
  });

  it("are for the languages listed here", () => {
    expect(Object.keys(NEEDED).sort()).toEqual([...HAND_LANGS].sort());
  });

  it.each(Object.entries(NEEDED))("give a font all %s is written with", async (lang, [letters, signs]) => {
    const capitals = [...letters].map((c) => c.toLocaleUpperCase(lang)).filter((c) => [...c].length === 1);
    const needed = [...new Set([...KEYBOARD, ...letters, ...capitals, ...signs, ..."£¥€°№©", ...(MONEY[lang] ?? "")])];
    const state = setHandwriting(startEditing(blank), written(lang)), map = glyphMap(readTables(await assemble(state.font, inPlace(async () => bytes, []))).get("cmap")!);
    expect(needed.filter((c) => !map.has(c.codePointAt(0)!)).join("")).toBe(LEFT_OUT[lang] ?? "");
    // The blank alphabet has a box for some of them, which is no letter.
    expect(needed.filter((c) => !state.settings.drawings[c] && c !== "\u00a0").join("")).toBe(LEFT_OUT[lang] ?? "");
  });

  it("ask for nothing Fontbend makes from another box", () => {
    for (const lang of HAND_LANGS) expect([lang, [...":;\"=)]}>\\_|^`…–—‘’“”‚„«»¿¡·§©°№"].filter((c) => handKeys(lang, 1).includes(c))]).toEqual([lang, []]);
  });

  it("keep the pages of the first sheets as they were printed", () => {
    const first = (lang: string, page: number) => keysOf(pageNumber(lang, page) - 8);
    expect(first("tr", 0)!.join("")).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZÇĞİÖŞÜabcdefghijklmnopqrstuvwxyzçğıöş");
    expect(first("tr", 1)!.slice(0, 32).join("")).toBe("ü0123456789.,:;!?'\"-()&@#%$€/+=*");
    expect(first("de", 1)!.slice(0, 30).join("")).toBe("0123456789.,:;!?'\"-()&@#%$€/+=*„“".slice(3));
    expect(first("fi", 1)!.join("")).not.toContain("š");
    // Every page of all of them, one number for what they ask for.
    let sum = 0x811c9dc5, pages = 0;
    for (const lang of HAND_LANGS) for (let page = 0; page < 8; page++) {
      const keys = first(lang, page);
      if (keys) pages++;
      for (const ch of `${lang}${page}${keys?.join("") ?? ""}`) { sum ^= ch.codePointAt(0)!; sum = Math.imul(sum, 0x01000193) >>> 0; }
    }
    expect([pages, sum.toString(16)]).toEqual([104, "c9f35a42"]);
  });

  it("fit in their eight page numbers however often each letter is written", () => {
    for (const lang of HAND_LANGS) for (const times of HAND_TIMES) {
      const pages = handPages(lang, times);
      expect(pages.length).toBeLessThanOrEqual(8);
      pages.forEach((keys, page) => expect(keysOf(pageNumber(lang, page))!.slice(0, keys.length)).toEqual(keys));
    }
    expect(handKeys("vi", 3).filter((k) => variantOf(k)?.set === 2)).toHaveLength(93);
  });
});
