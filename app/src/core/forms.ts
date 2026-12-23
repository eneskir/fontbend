/**
 * Letters and figures in another form a program asks for by name: small capitals (smcp, c2sc), figures under a
 * fraction's line and in columns (dnom, tnum), and with the raised and lowered figures a font has, fractions of any
 * size (frac) and raised and lowered ones (sups, subs). Each is a glyph without a code point.
 */
import { addForLanguages, addLookup, readGsub, EMPTY, singleOf, writeGsub, writeSingles, type Gsub, type Lookup } from "./gsub";

/** Behind its character, a variation selector says which form of it a drawing is. */
const MARKS = { small: "\u{FE08}", under: "\u{FE09}", column: "\u{FE0A}" } as const;
const SUFFIX = { small: "sc", under: "dnom", column: "tf" } as const, TAG = { small: "c2sc", under: "dnom", column: "tnum" } as const;
export type Form = keyof typeof MARKS;

export const formKey = (char: string, form: Form): string => char + MARKS[form];
export function formOf(key: string): { readonly char: string; readonly form: Form; readonly suffix: string } | null {
  const [char, mark] = [...key], form = (Object.keys(MARKS) as Form[]).find((f) => MARKS[f] === mark);
  return char && form ? { char, form, suffix: SUFFIX[form] } : null;
}

/** The glyph of a form in a font that has it (`gsub`: its rules, `map`: its characters). */
export function formGlyph(gsub: Gsub, map: ReadonlyMap<number, number>, key: string): number | undefined {
  const f = formOf(key), from = f ? map.get(f.char.codePointAt(0)!) : undefined;
  return f && from !== undefined ? singleOf(gsub, TAG[f.form], from) : undefined;
}

const SINGLE = 1, CHAIN = 6, TURKISH = ["TRK ", "AZE ", "CRT "];
const single = (swaps: readonly (readonly [number, number])[]): Lookup => ({ type: SINGLE, flag: 0, markSet: null, data: [writeSingles(swaps)] });

/** A rule for one glyph of `inputs` after one of `before`: the lookup `then` runs on it. */
function after(before: readonly number[], inputs: readonly number[], then: number): Lookup {
  const cover = (g: readonly number[]) => [1, g.length, ...[...g].sort((a, b) => a - b)], one = cover(before), two = cover(inputs), head = 10;
  const words = [3, 1, head * 2, 1, (head + one.length) * 2, 0, 1, 0, then, 0, ...one, ...two], out = new Uint8Array(words.length * 2);
  words.forEach((w, i) => { out[i * 2] = w >> 8; out[i * 2 + 1] = w & 0xff; });
  return { type: CHAIN, flag: 0, markSet: null, data: [out] };
}

/** GSUB with the rules that ask for each of `forms`, key to glyph. `map`: the font's characters, to find the raised and lowered figures too. */
export function withForms(gsub: Uint8Array | undefined, map: ReadonlyMap<number, number>, forms: ReadonlyMap<string, number>): Uint8Array {
  let g = gsub ? readGsub(gsub) : EMPTY;
  const glyph = (c: string) => map.get(c.codePointAt(0)!), of = (form: Form) => [...forms].flatMap(([key, to]) => { const f = formOf(key); return f?.form === form ? [[f.char, to] as const] : []; });
  const swaps = (list: readonly (readonly [string, number | undefined])[]) => list.flatMap(([c, to]) => { const from = glyph(c); return from !== undefined && to !== undefined ? [[from, to] as const] : []; });
  const small = new Map(of("small"));
  if (small.size) {
    // A small letter takes its capital's small form: the dotless i too, and ß that of ẞ.
    const lower = [...map.keys()].map((code) => String.fromCodePoint(code)).filter((c) => c.toUpperCase() !== c || c === "ß").map((c) => [c, small.get(c === "ß" ? "ẞ" : c.toUpperCase())] as const);
    g = addLookup(addLookup(g, "c2sc", single(swaps([...small])), 0), "smcp", single(swaps(lower)), 0);
    if (small.has("İ") && glyph("i") !== undefined) g = addForLanguages(g, TURKISH, "smcp", single(swaps([["i", small.get("İ")]])), 0);
  }
  const digits = [..."0123456789"], row = (figures: string) => swaps([...figures].map((c, i) => [digits[i]!, glyph(c)] as const));
  const raised = row("⁰¹²³⁴⁵⁶⁷⁸⁹"), lowered = row("₀₁₂₃₄₅₆₇₈₉"), under = swaps(of("under")), column = swaps(of("column")), slash = glyph("/"), line = glyph("⁄");
  if (column.length) g = addLookup(g, "tnum", single(column));
  if (raised.length) g = addLookup(g, "sups", single(raised));
  if (lowered.length) g = addLookup(g, "subs", single(lowered));
  if (under.length) g = addLookup(g, "dnom", single(under));
  if (raised.length === 10 && under.length === 10 && line !== undefined) {
    g = addLookup(g, "numr", single(raised));
    // Every figure goes up, the slash becomes a fraction's line, and the figures behind the line come down again.
    const down = new Map(under), pairs = raised.map(([digit, up]) => [up, down.get(digit)!] as const);
    g = addLookup(g, "frac", single([...raised, ...(slash === undefined ? [] : [[slash, line] as const])]));
    const then = g.lookups.length;
    g = { ...g, lookups: [...g.lookups, single(pairs)] };
    g = addLookup(g, "frac", after([line, ...pairs.map(([, to]) => to)], pairs.map(([up]) => up), then));
  }
  return writeGsub(g);
}
