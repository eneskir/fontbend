import type { Lang } from "../i18n";
import type { CatalogFont } from "./catalog";

/** Preview texts. The paragraph is Article 1 of the Universal Declaration of Human Rights. */
export const SAMPLES = {
  pangram: {
    line: "Sphinx of black quartz, judge my vow.",
    paragraph: "All human beings are born free and equal in dignity and rights. They are endowed with reason and conscience and should act towards one another in a spirit of brotherhood.",
    source: "Universal Declaration of Human Rights, Article 1",
    lang: "en",
  },
  turkish: {
    line: "Pijamalı hasta yağız şoföre çabucak güvendi.",
    paragraph: "Bütün insanlar hür, haysiyet ve haklar bakımından eşit doğarlar. Akıl ve vicdana sahiptirler ve birbirlerine karşı kardeşlik zihniyeti ile hareket etmelidirler.",
    source: "İnsan Hakları Evrensel Beyannamesi, 1. madde",
    lang: "tr",
  },
  spanish: {
    line: "Jovencillo emponzoñado de whisky: ¡qué figurota exhibe!",
    paragraph: "Todos los seres humanos nacen libres e iguales en dignidad y derechos y, dotados como están de razón y conciencia, deben comportarse fraternalmente los unos con los otros.",
    source: "Declaración Universal de Derechos Humanos, artículo 1",
    lang: "es",
  },
  portuguese: {
    line: "Luís argüia à Júlia que «brações, fé, chá, óxido, pôr, zângão» eram palavras do português.",
    paragraph: "Todos os seres humanos nascem livres e iguais em dignidade e em direitos. Dotados de razão e de consciência, devem agir uns para com os outros em espírito de fraternidade.",
    source: "Declaração Universal dos Direitos Humanos, artigo 1",
    lang: "pt",
  },
  french: {
    line: "Voix ambiguë d’un cœur qui, au zéphyr, préfère les jattes de kiwis.",
    paragraph: "Tous les êtres humains naissent libres et égaux en dignité et en droits. Ils sont doués de raison et de conscience et doivent agir les uns envers les autres dans un esprit de fraternité.",
    source: "Déclaration universelle des droits de l’homme, article premier",
    lang: "fr",
  },
  german: {
    line: "Victor jagt zwölf Boxkämpfer quer über den großen Sylter Deich.",
    paragraph: "Alle Menschen sind frei und gleich an Würde und Rechten geboren. Sie sind mit Vernunft und Gewissen begabt und sollen einander im Geist der Brüderlichkeit begegnen.",
    source: "Allgemeine Erklärung der Menschenrechte, Artikel 1",
    lang: "de",
  },
  italian: {
    line: "Ma la volpe, col suo balzo, ha raggiunto il quieto Fido.",
    paragraph: "Tutti gli esseri umani nascono liberi ed eguali in dignità e diritti. Essi sono dotati di ragione e di coscienza e devono agire gli uni verso gli altri in spirito di fratellanza.",
    source: "Dichiarazione universale dei diritti umani, articolo 1",
    lang: "it",
  },
  indonesian: {
    line: "Muharjo seorang xenofobia universal yang takut pada warga jazirah, contohnya Qatar.",
    paragraph: "Semua orang dilahirkan merdeka dan mempunyai martabat dan hak-hak yang sama. Mereka dikaruniai akal dan hati nurani dan hendaknya bergaul satu sama lain dalam semangat persaudaraan.",
    source: "Deklarasi Universal Hak Asasi Manusia, Pasal 1",
    lang: "id",
  },
  russian: {
    line: "Съешь же ещё этих мягких французских булок, да выпей чаю.",
    paragraph: "Все люди рождаются свободными и равными в своем достоинстве и правах. Они наделены разумом и совестью и должны поступать в отношении друг друга в духе братства.",
    source: "Всеобщая декларация прав человека, статья 1",
    lang: "ru",
  },
  greek: {
    line: "Ξεσκεπάζω την ψυχοφθόρα βδελυγμία.",
    paragraph: "Όλοι οι άνθρωποι γεννιούνται ελεύθεροι και ίσοι στην αξιοπρέπεια και τα δικαιώματα. Είναι προικισμένοι με λογική και συνείδηση, και οφείλουν να συμπεριφέρονται μεταξύ τους με πνεύμα αδελφοσύνης.",
    source: "Οικουμενική Διακήρυξη για τα Ανθρώπινα Δικαιώματα, άρθρο 1",
    lang: "el",
  },
  alphabet: {
    line: "Aa Bb Cc Çç Dd Ee Ff Gg Ğğ Hh Iı İi Jj Kk",
    paragraph: "ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ abcçdefgğhıijklmnoöprsştuüvyz 0123456789 fi fl & ? ! « » “ ” ‘ ’",
    source: "",
    lang: "tr",
  },
  // Letters that a font can make alike, side by side; the smaller lines show them at reading sizes.
  legibility: {
    line: "Il1 O0o rn m cl d vv w",
    paragraph: "Ill 1l1 lIl, O0O 0o0, modern mo rn, clad cl d, vvv w, 8B 5S 2Z 6G 9g, İIıi, minimum illicit 1101 lO0.",
    source: "",
    lang: "en",
  },
  code: {
    line: "(a, b) => a !== b && a >= 0",
    paragraph: "if (x <= 10 || y == null) { i++; } // next --> std::vector<int> v := [1, ...rest]; /* 0xFF, 0b10 */ return a ?? b?.id |> f; // 0O 1lI",
    source: "",
    lang: "en",
  },
} as const;

export type SampleId = keyof typeof SAMPLES;
export const SAMPLE_IDS = Object.keys(SAMPLES) as SampleId[];

/** The user's own text, or the sample's line, with its line breaks as spaces. */
export const oneLine = (s: { readonly text: string | null; readonly sample: SampleId }): string => (s.text ?? SAMPLES[s.sample].line).replace(/\s*\n\s*/g, " ").trimEnd();

/** The same with the lines the user broke it into. */
export const typedLines = (s: { readonly text: string | null; readonly sample: SampleId }): string => (s.text ?? SAMPLES[s.sample].line).replace(/[^\S\n]*\n\s*/g, "\n").trim();

/** The sample each interface language opens on, so its own letters show first; the fonts have no letters of Chinese, Japanese or Korean. */
export const LANG_SAMPLE: Readonly<Record<Lang, SampleId>> = {
  en: "pangram", tr: "turkish", de: "german", es: "spanish", fr: "french", id: "indonesian", it: "italian", pt: "portuguese", ru: "russian", ja: "pangram", ko: "pangram", zh: "pangram",
};

/**
 * Letters of a sample (its line and paragraph, which show in the chosen font) that a font lacks: a
 * browser draws those from another font, so the preview would no longer be the font.
 */
export function missingLetters(id: SampleId, chars: ReadonlySet<number>): string[] {
  const { line, paragraph } = SAMPLES[id];
  return [...new Set([...line + paragraph])].filter((c) => !/\s/.test(c) && !chars.has(c.codePointAt(0)!));
}

/** Whether the font's first look (core/catalog) draws every letter of the text, so no letter shows in another font. */
export function firstLookDraws(font: CatalogFont, text: string): font is CatalogFont & { firstLook: NonNullable<CatalogFont["firstLook"]> } {
  const drawn = font.firstLook?.text;
  return drawn !== undefined && [...text].every((c) => /\s/.test(c) || drawn.includes(c));
}

/** Sizes of the smaller preview lines under the main one, as in the design. */
export const WATERFALL = [40, 32, 24, 20] as const;
export const SIZES = [24, 32, 48, 64, 96, 128, 160, 192, 240] as const;
