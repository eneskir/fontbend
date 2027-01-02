/** A line's letters in the order they stand in, from left to right, for the sample line that the Draw view sets itself. */

const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LEFT_TO_RIGHT = /\p{L}/u;
const NUMBER = /\p{Nd}/u, IN_NUMBER = /[\p{Nd}.,:/]/u;
const MIRRORED: Readonly<Record<string, string>> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«", "‹": "›", "›": "‹" };

/** A mark that stands on the letter before it. */
export const isMark = (c: string) => /^\p{M}$/u.test(c);

/** `back`: it stands left of the one written before it. */
export type Standing = { readonly c: string; readonly back: boolean };

/**
 * `line`, as it is written, as it is seen. Words that run right to left are turned with the signs between them, whose
 * brackets then face the other way; numbers among them keep their figures' order, and a mark stays after its letter.
 */
export function standing(line: readonly string[]): Standing[] {
  const out: Standing[] = [], turned = (c: string) => RIGHT_TO_LEFT.test(c);
  for (let i = 0; i < line.length;) {
    if (!turned(line[i]!)) { out.push({ c: line[i++]!, back: false }); continue; }
    let end = i + 1;
    for (let j = end; j < line.length && (turned(line[j]!) || !LEFT_TO_RIGHT.test(line[j]!)); j++) if (turned(line[j]!) || isMark(line[j]!) && end === j) end = j + 1;
    const parts: Standing[][] = [];
    for (let j = i; j < end;) {
      const from = j++;
      if (NUMBER.test(line[from]!)) {
        while (j < end && IN_NUMBER.test(line[j]!)) j++;
        while (!NUMBER.test(line[j - 1]!)) j--;
        parts.push(line.slice(from, j).map((c, k) => ({ c, back: k === 0 })));
        continue;
      }
      while (j < end && isMark(line[j]!)) j++;
      parts.push(line.slice(from, j).map((c) => ({ c: MIRRORED[c] ?? c, back: true })));
    }
    out.push(...parts.reverse().flat());
    i = end;
  }
  return out;
}
