/**
 * Pair spacing: the user's own kerning, the room between two characters made wider or narrower. It is
 * written for every form the font may draw a character in (its alternates and language forms, from GSUB)
 * as one more pair positioning lookup in GPOS's kern feature, after the font's own, so it adds to
 * the font's kerning for that pair; a language system without a kern feature gets one. A value has no
 * variations, so the pair moves by the same amount at every axis value.
 */
import { glyphMap } from "./cmap";
import { addLookup, EMPTY, readGsub, readLigatures, substitutes, writeGsub } from "./gsub";
import { marks } from "./spacing";
import { addStore, type Moves } from "./seed";
import { readTables, view, writeFont } from "./sfnt";

/** Two characters → the room added between them, in thousandths of an em (negative: closer). */
export type Kerns = Readonly<Record<string, number>>;

export const KERN_RANGE = { min: -300, max: 300 } as const;

const GPOS_EXTENSION = 9, PAIR = 2, X_ADVANCE = 4;

/** How pairs reach further than the ones the user set. */
export type Pairing = {
  /** A pair of plain letters holds for their accented letters too: AV for ÁV and ÀV. */
  readonly accents: boolean;
  /** Every pair is evened out from the letters' own shapes, for a font without pair spacing and for letters drawn by hand in an alphabet (core/evenPairs). */
  readonly even: boolean;
};
export const PAIRING: Pairing = { accents: true, even: false };

/** Letters whose caron stands beside them, as a small comma. */
export const TICKED = "ďľĽť";
/** The letter without its accents; the letter itself when it has none. */
export function plainOf(c: string): string {
  const [base, ...marks] = [...c.normalize("NFD")];
  return marks.length && marks.every((m) => /\p{M}/u.test(m)) ? base! : c;
}

/** Whether a pair would follow another one, so that no room is something to say about it. */
export const accented = (pair: string): boolean => [...pair].some((c) => plainOf(c) !== c);

/** The room between two characters: the pair's own, else the plain letters' when they hold for accented ones. */
export const kernRoom = (kerns: Kerns, accents: boolean, a: string, b: string): number => kerns[a + b] ?? (accents ? kerns[plainOf(a) + plainOf(b)] : undefined) ?? 0;

/** The two characters of a pair, or null when `pair` is not two characters that are neither spaces nor controls. */
export function pairChars(pair: string): [string, string] | null {
  const chars = [...pair];
  return chars.length === 2 && chars.every((c) => /^[^\p{Z}\p{C}]$|^[\u{E000}-\u{F8FF}]$/u.test(c)) ? [chars[0]!, chars[1]!] : null;
}

/** What someone says of the room between two characters, for an AI that writes the font's file (cli/source); `room` is the pair's own now. */
export const pairAsk = (pair: string, room: number, words: string): string => {
  const [a, b] = pairChars(pair)!;
  return `The space between ${a} and ${b}: ${words.trim()}\nChange only this pair, "pairs": { ${JSON.stringify(pair)}: ... }. It is ${room} now, thousandths of an em on top of the font's own; below 0 is closer, above 0 wider.`;
};

const hex = (c: string) => c.codePointAt(0)!.toString(16);

/** "41-56.-60,54-6f.-40": each pair's code points (hex) and its room, in code order; "" for none. */
export const kernText = (kerns: Kerns): string =>
  Object.keys(kerns).filter((p) => kerns[p] !== 0 || accented(p)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((p) => { const [a, b] = pairChars(p)!; return `${hex(a)}-${hex(b)}.${kerns[p]}`; }).join(",");

/** The pairs in `text`, or null when any part is not two characters with a whole room inside KERN_RANGE. */
export function readKerns(text: string): Kerns | null {
  if (!text) return {};
  const out: Record<string, number> = {};
  for (const part of text.split(",")) {
    const m = /^([0-9a-f]{1,6})-([0-9a-f]{1,6})\.(-?\d{1,3})$/.exec(part);
    if (!m) return null;
    const [a, b] = [m[1]!, m[2]!].map((h) => parseInt(h, 16));
    if (a! > 0x10ffff || b! > 0x10ffff) return null;
    const pair = String.fromCodePoint(a!, b!), room = Number(m[3]);
    if (!pairChars(pair) || (room === 0 && !accented(pair)) || room < KERN_RANGE.min || room > KERN_RANGE.max || pair in out) return null;
    out[pair] = room;
  }
  return out;
}

/** A value that moves with the font's axes says where its row is in GDEF's variation store. */
export const X_ADVANCE_MOVES = 0x40, moveOf = (row: number) => [0, row, 0x8000];

/**
 * A PairPos format 1 subtable moving the first glyph's advance by `room` units for each pair. `rowOf`: the row of
 * GDEF's variation store a pair moves by with the font's axes, null for one that stays.
 */
function pairSubtable(pairs: ReadonlyMap<number, ReadonlyMap<number, number>>, rowOf?: (first: number, second: number) => number | null): Uint8Array {
  const firsts = [...pairs.keys()].sort((a, b) => a - b);
  const parts: number[] = [];
  const u16 = (n: number) => parts.push((n >> 8) & 0xff, n & 0xff);
  const sets = firsts.map((g) => [...pairs.get(g)!].sort((a, b) => a[0] - b[0]));
  const rows = sets.map((s, i) => s.map(([second]) => rowOf?.(firsts[i]!, second) ?? null)), each = rowOf ? 6 : 4;
  const sizes = sets.map((s, i) => 2 + s.length * each + rows[i]!.filter((r) => r !== null).length * 6), setsSize = sizes.reduce((n, s) => n + s, 0);
  const coverageAt = 10 + firsts.length * 2 + setsSize;
  u16(1); u16(coverageAt); u16(X_ADVANCE | (rowOf ? X_ADVANCE_MOVES : 0)); u16(0); u16(firsts.length);
  let at = 10 + firsts.length * 2;
  for (const size of sizes) { u16(at); at += size; }
  sets.forEach((s, i) => {
    u16(s.length);
    let moves = 2 + s.length * each;
    s.forEach(([second, room], k) => {
      u16(second); u16(room & 0xffff);
      if (!rowOf) return;
      const moving = rows[i]![k] !== null;
      u16(moving ? moves : 0);
      if (moving) moves += 6;
    });
    for (const r of rows[i]!) if (r !== null) moveOf(r).forEach(u16);
  });
  u16(1); u16(firsts.length);
  for (const g of firsts) u16(g);
  if (parts.length > 0xffff) throw new RangeError("kernLetters: too many pairs for one subtable");
  return Uint8Array.from(parts);
}

/** The most bytes a pair table may hold and still reach its own parts. */
export const SUBTABLE_MAX = 60000;

/** `pairs` in as many subtables as they need; a first glyph's pairs stay together where they fit. */
export function pairSubtables(pairs: ReadonlyMap<number, ReadonlyMap<number, number>>, rowOf?: (first: number, second: number) => number | null): Uint8Array[] {
  const data: Uint8Array[] = [];
  let batch = new Map<number, ReadonlyMap<number, number>>(), size = 0;
  const flush = () => { if (batch.size) data.push(pairSubtable(batch, rowOf)); batch = new Map(); size = 0; };
  for (const [g, row] of [...pairs].sort((p, q) => p[0] - q[0])) {
    const each = rowOf ? 12 : 4, most = Math.floor((SUBTABLE_MAX - 6) / each), all = [...row];
    for (let i = 0; i < all.length; i += most) {
      const some = new Map(all.slice(i, i + most)), own = 6 + some.size * each;
      if (size + own > SUBTABLE_MAX) flush();
      batch.set(g, some);
      size += own;
    }
  }
  flush();
  return data;
}

/** `font` with the pairs in `kerns` moved; pairs with a character the font lacks are left out. */
export function kernLetters(font: Uint8Array, kerns: Kerns): Uint8Array {
  if (!Object.keys(kerns).length) return font;
  const tables = readTables(font);
  const cmap = tables.get("cmap"), head = tables.get("head");
  if (!cmap || !head) throw new Error("kernLetters: no cmap or head table");
  const em = view(head).getUint16(18), map = glyphMap(cmap), table = tables.get("GSUB"), gsub = table && readGsub(table), seen = new Map<string, readonly number[]>();
  const forms = (c: string): readonly number[] => {
    const known = seen.get(c), gid = map.get(c.codePointAt(0)!);
    if (known) return known;
    // Not the letter's own capital, which an option may put in its place: that one has pairs of its own.
    const other = [c.toUpperCase(), c.toLowerCase()].filter((o) => o !== c && [...o].length === 1).map((o) => map.get(o.codePointAt(0)!));
    const all = !gid ? [] : gsub ? [...substitutes(gsub, [gid])].filter((g) => g === gid || !other.includes(g)) : [gid];
    seen.set(c, all);
    return all;
  };
  const starts = new Map<number, number[]>(), ends = new Map<number, number[]>();
  if (gsub) {
    const v = view(gsub.bytes);
    for (const i of new Set(gsub.features.filter((f) => f.tag === "liga" || f.tag === "clig").flatMap((f) => f.lookups))) {
      const l = gsub.lookups[i];
      if (l?.type !== 4 || !("at" in l)) continue;
      for (const at of l.at) for (const { parts, glyph } of readLigatures(v, at)) {
        const first = parts[0]!, last = parts.at(-1)!;
        starts.set(first, [...(starts.get(first) ?? []), glyph]);
        ends.set(last, [...(ends.get(last) ?? []), glyph]);
      }
    }
  }
  const edge = (ids: readonly number[], joins: Map<number, number[]>) => [...ids, ...ids.flatMap((id) => joins.get(id) ?? [])];
  const mark = marks(tables.get("GDEF"));
  const pairs = new Map<number, Map<number, number>>(), explicit = new Map<number, Map<number, number>>();
  for (const [pair, room] of Object.entries(kerns)) {
    const [a, b] = pairChars(pair) ?? [];
    const units = Math.round((room * em) / 1000);
    if (!a || !b || !units) continue;
    const left = forms(a), right = forms(b), seconds = edge(right, starts);
    for (const first of edge(left, ends)) for (const second of seconds) {
      const into = mark.has(first) || mark.has(second) ? explicit : pairs;
      if (into.get(first)?.has(second) && (!left.includes(first) || !right.includes(second))) continue;
      into.set(first, (into.get(first) ?? new Map()).set(second, units));
    }
  }
  const withMarks = explicit.size ? addPairs(font, pairSubtables(explicit)) : font;
  return pairs.size ? addPairs(withMarks, pairSubtables(pairs), null, mark.size > 0) : withMarks;
}

/** The pairs of a font that keeps them in a kern table alone, as old TrueType fonts do: first glyph, second glyph, room. Of its tables, the plain lists. */
export function oldPairs(tables: ReadonlyMap<string, Uint8Array>): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>(), kern = tables.get("kern"), gpos = tables.get("GPOS");
  if (!kern || kern.length < 4 || (gpos && readGsub(gpos, GPOS_EXTENSION).features.some((f) => f.tag === "kern"))) return out;
  const v = view(kern);
  if (v.getUint16(0) !== 0) return out;
  for (let k = v.getUint16(2), at = 4; k > 0 && at + 14 <= kern.length; k--) {
    const length = v.getUint16(at + 2), coverage = v.getUint16(at + 4), n = v.getUint16(at + 6), end = at + 14 + n * 6;
    // Along the line, neither a least room nor across it; the high byte is the format.
    if (coverage >> 8 === 0 && (coverage & 0b111) === 1 && end <= kern.length) {
      for (let p = at + 14; p < end; p += 6) {
        const row = out.get(v.getUint16(p)) ?? new Map<number, number>(), right = v.getUint16(p + 2);
        out.set(v.getUint16(p), row.set(right, (coverage & 0b1000 ? 0 : row.get(right) ?? 0) + v.getInt16(p + 4)));
      }
    }
    // A long list overflows its own length.
    at = k === 1 ? kern.length : at + Math.max(length, 14);
  }
  return out;
}

/** Whether the font brings pair spacing of its own. */
export function hasPairs(font: Uint8Array): boolean {
  const tables = readTables(font), gpos = tables.get("GPOS");
  return tables.has("kern") || (!!gpos && readGsub(gpos, GPOS_EXTENSION).features.some((f) => f.tag === "kern"));
}

/** `font` with `data` (PairPos subtables) as one more lookup of its kern feature. `moves`: how those pairs move with its axes. */
export function addPairs(font: Uint8Array, data: readonly Uint8Array[], moves: Moves | null = null, ignoreMarks = false): Uint8Array {
  const tables = readTables(font), old = tables.get("GPOS");
  const from = old ? readGsub(old, GPOS_EXTENSION) : EMPTY, before = oldPairs(tables);
  // Programs leave a kern table unread once GPOS has pairs, so the old ones come along.
  const g = before.size ? addLookup(from, "kern", { type: PAIR, flag: 0, markSet: null, data: pairSubtables(before) }) : from;
  const out = new Map(tables);
  out.set("GPOS", writeGsub(addLookup(g, "kern", { type: PAIR, flag: ignoreMarks ? 8 : 0, markSet: null, data }), GPOS_EXTENSION));
  addStore(out, moves);
  return writeFont(font, out);
}
