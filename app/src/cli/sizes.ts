/**
 * Numbers with a name: a stem's thickness or a counter's height is written once and used wherever a number stands in a
 * letter, also in a sum: 0,x-bar or stem+2*gap. One that is written with others takes those written before it.
 */

import { ENDS, SIDES } from "./stroke";

export type Sizes = ReadonlyMap<string, number>;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** What a sum is written with; anything else is left for the shape's own words about it. */
const SUM = /^[A-Za-z0-9_.+*-]+$/;
/** Words of a shape that are no numbers. */
const WORDS: readonly string[] = ["cut", "stroke", "ring", "arch", "bowl", ...SIDES, "round", "mirror", "flip"];
/** Words that may be a size's name too: right after the word for a stroke, or after "to", they are its thickness. */
const ENDINGS: readonly string[] = [...ENDS.filter((w) => w !== "round"), "to"];

/** The value of a number or a sum. */
export function sizeOf(text: number | string, sizes: Sizes): number {
  if (typeof text === "number") return text;
  const parts = text.replace(/ /g, "").match(/[A-Za-z_][A-Za-z0-9_]*|[0-9]*[.]?[0-9]+|[+*-]|./g) ?? [];
  let i = 0;
  const value = (): number => {
    const p = parts[i++] ?? "";
    if (p === "-") return -value();
    if (/^[0-9.]/.test(p) && p !== ".") return Number(p);
    const size = sizes.get(p);
    if (size === undefined) throw new Error(NAME.test(p) ? `there is no size "${p}"` : `"${text}" is no number: use sizes, + - and *`);
    return size;
  };
  const product = (): number => { let n = value(); while (parts[i] === "*") { i++; n *= value(); } return n; };
  let sum = product();
  while (i < parts.length) {
    const sign = parts[i++];
    if (sign !== "+" && sign !== "-") throw new Error(`"${text}" is no number: use sizes, + - and *`);
    sum += sign === "+" ? product() : -product();
  }
  return sum;
}

/** The file's sizes, each with its value. */
export function sizesIn(data: Readonly<Record<string, number | string>> = {}): Sizes {
  const sizes = new Map<string, number>();
  for (const [name, size] of Object.entries(data)) {
    if (!NAME.test(name) || WORDS.includes(name) || /^m$/i.test(name)) throw new Error(`sizes: "${name}" can't be a name: use letters, digits and _, but not ${WORDS.join(", ")} or M`);
    try { sizes.set(name, sizeOf(size, sizes)); } catch (e) {
      const { message } = e as Error, later = /^there is no size "(.+)"$/.exec(message)?.[1];
      throw new Error(`sizes: ${name}: ${later && later in data ? `"${later}" has to be written before it` : message}`);
    }
  }
  return sizes;
}

/** A line of a letter with every size and sum in it as a number. */
export function sized(line: string, sizes: Sizes): string {
  // An SVG path's letters are commands.
  if (/^(cut +)?m *-?[0-9.]/i.test(line.trim())) return line;
  const half = /(?:^|[ ,(])([^ ,(]*[A-Za-z_][^ ,(/]*)[/]([2-4])(?=[ ,]|$)/.exec(line);
  if (half) throw new Error(`"${half[1]}/${half[2]}" is a corner at ${half[1]} with a radius of ${half[2]}; a part of ${half[1]} is ${half[1]}*${{ 2: ".5", 3: ".333", 4: ".25" }[half[2] as "2" | "3" | "4"]}`);
  const words = line.trim().split(/ +/);
  const start = words[0] === "cut" ? 1 : 0;
  let thickness = /^(stroke|ring|arch|bowl)$/.test(words[start] ?? "") ? start + 1 : -1;
  return words.map((word, i) => {
    if (word === "to" && i !== thickness) thickness = i + 1;
    return (WORDS.includes(word) || (ENDINGS.includes(word) && i !== thickness) || /^@|^-?[0-9.]+deg$/.test(word) ? word : word.replace(/[^,/~()]+/g, (part) => (/^-?[0-9.]+$/.test(part) || !SUM.test(part) ? part : String(Math.round(sizeOf(part, sizes) * 1000) / 1000))));
  }).join(" ");
}
