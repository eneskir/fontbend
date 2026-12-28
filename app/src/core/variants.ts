/**
 * A letter's other shapes: a drawing beside the letter's own (core/draw), kept as a glyph without a code point that a
 * stylistic set puts in the letter's place. The set shows among the font's letter options (core/options), and in the
 * programs that offer stylistic sets.
 */
import { addLookup, EMPTY, readGsub, swapped, writeGsub, writeSingles } from "./gsub";

/** Behind its letter, a variation selector says which of its other shapes a drawing is: "a" and U+FE00, its first. */
const FIRST = 0xfe00;
/** The most other shapes a letter may have; each goes to a set of its own, so a set holds one shape of any letter. */
export const SHAPES_MAX = 8;

export type Variant = { readonly char: string; readonly set: number };

/** The letter and the set (from 1) of a drawing's key; null for a letter's own drawing and for letters that join. */
export function variantOf(key: string): Variant | null {
  const [char, mark, more] = [...key], set = (mark?.codePointAt(0) ?? 0) - FIRST + 1;
  return char && more === undefined && /[^\p{Z}\p{C}\p{M}]/u.test(char) && set >= 1 && set <= SHAPES_MAX ? { char, set } : null;
}

/** The key of `char`'s other shape in `set`. */
export const variantKey = (char: string, set: number): string => char + String.fromCodePoint(FIRST + set - 1);

/** GSUB with each letter's other shape in the sets, `rules`: the set, the letter's glyph and the other one. A font's own sets stay: the new ones take the numbers it leaves. */
export function withVariants(gsub: Uint8Array | undefined, rules: readonly (readonly [set: number, from: number, to: number])[]): Uint8Array {
  let g = gsub ? readGsub(gsub) : EMPTY;
  // Past its twenty sets, the character variants go on.
  const numbered = (kind: string, length: number) => Array.from({ length }, (_, i) => `${kind}${String(i + 1).padStart(2, "0")}`);
  const others = swapped(g), taken = new Set(g.features.map((f) => f.tag)), free = [...numbered("ss", 20), ...numbered("cv", 99)].filter((tag) => !taken.has(tag));
  // Before the letters that join, so a letter in its other shape is left out of them; after the small capitals, which have shapes of their own.
  const first = Math.max(-1, ...g.features.filter((f) => f.tag === "smcp" || f.tag === "c2sc").flatMap((f) => f.lookups)) + 1;
  for (const set of [...new Set(rules.map(([s]) => s))].sort((a, b) => b - a)) {
    const tag = free[set - 1];
    if (!tag) continue;
    g = addLookup(g, tag, { type: 1, flag: 0, markSet: null, data: [writeSingles(rules.filter(([s]) => s === set).flatMap(([, from, to]) => [from, ...(others.get(from) ?? [])].map((f) => [f, to] as const)))] }, first);
  }
  return writeGsub(g);
}
