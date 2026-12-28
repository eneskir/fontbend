/** The word the font list shows in each font, taken from the user's own text, and how large. */

const LONGEST = 10;
/** The width a cell has for it, and how wide a letter is on average, in ems. */
const ROOM = 88, LETTER = 0.7;

/** The text's first word, cut to what a cell holds; none for a sample of ours, where the cells say "Ag". */
export const firstWord = (text: string | null): string => [...(text ?? "").trim().split(/\s+/)[0]!].slice(0, LONGEST).join("");

/** One size for every cell, in steps of 4 px, so the fonts stay comparable. */
export const cellSize = (word: string): number => Math.min(28, Math.max(12, Math.floor(ROOM / (LETTER * Math.max(1, [...word].length)) / 4) * 4));
