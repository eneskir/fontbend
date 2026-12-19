/** The characters the Glyphs view lays out: every one the font draws that shows ink, in code point order. */

/** Controls, spaces and the marks that join or format text draw nothing a person could pick. */
const BLANK = /[\p{Cc}\p{Cf}\p{Z}\p{Cs}\p{Co}]/u;

export function glyphList(chars: ReadonlySet<number>): number[] {
  return [...chars].filter((c) => c <= 0x10ffff && !BLANK.test(String.fromCodePoint(c))).sort((a, b) => a - b);
}

/** "U+00E7", as Unicode names a character. */
export const codeName = (c: number) => `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;
