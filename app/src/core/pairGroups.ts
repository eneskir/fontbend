/** Pair spacing by groups of glyphs, as a GPOS table for a font without one: a group's pairs are written once, however many glyphs it has. */
import { table } from "./blank";
import { writeGsub } from "./gsub";
import { addPairs, EMPTY, moveOf, pairSubtables, SUBTABLE_MAX, X_ADVANCE_MOVES } from "./kern";
import type { Moves } from "./seed";

/** The room between two glyphs or groups of glyphs; `first` and `second` list the groups by name. */
export type PairGroups = {
  readonly first: ReadonlyMap<string, readonly string[]>;
  readonly second: ReadonlyMap<string, readonly string[]>;
  /** `moves`: how much the room grows in each of `regions`. */
  readonly pairs: readonly (readonly [first: string, second: string, room: number, moves?: readonly number[] | undefined])[];
  readonly regions?: Moves["regions"] | undefined;
};

const PAIR = 2, X_ADVANCE = 4, GPOS_EXTENSION = 9;
/** Groups in one subtable where that makes the table smaller: neighbours tend to meet the same letters, and only the letters met are written. */
const GROUPS = 40;

/** PairPos subtables of the pairs in `k`. `gids`: the glyph of each name; `rows` takes how the pairs move, for GDEF's variation store. */
function pairData(k: PairGroups, gids: ReadonlyMap<string, number>, rows: (readonly number[])[] = []): Uint8Array[] {
  const known = new Map<string, number>(), cell = k.regions ? 4 : 2;
  /** The row `moves` has in the store, null for a pair that stays. */
  const rowFor = (moves: readonly number[] | undefined): number | null => {
    if (!moves?.some((n) => n)) return null;
    const key = moves.join(), row = known.get(key) ?? rows.push(moves) - 1;
    known.set(key, row);
    return row;
  };
  const has = (names: readonly string[] | undefined) => (names ?? []).flatMap((n) => gids.get(n) ?? []);
  const members = (side: ReadonlyMap<string, readonly string[]>) => new Map([...side].map(([name, glyphs]) => [name, has(glyphs)] as const));
  const first = members(k.first), second = members(k.second);
  // Pairs that name a glyph win over pairs of two groups; among them the first glyph counts for more, as UFO orders them.
  const single = new Map<number, Map<number, number>>(), singleRow = new Map<string, number | null>(), grouped: [string, string, number, number | null][] = [];
  const exact = k.pairs.map(([a, b, room, moves]) => ({ a, b, room: Math.round(room), row: rowFor(moves), rank: (first.has(a) ? 0 : 2) + (second.has(b) ? 0 : 1) })).sort((p, q) => p.rank - q.rank);
  for (const { a, b, room, row, rank } of exact) {
    if (Math.abs(room) > 32767) continue;
    if (rank === 0) { grouped.push([a, b, room, row]); continue; }
    for (const g of first.get(a) ?? has([a])) for (const r of second.get(b) ?? has([b])) { single.set(g, (single.get(g) ?? new Map<number, number>()).set(r, room)); singleRow.set(`${g} ${r}`, row); }
  }
  const data = pairSubtables(single, k.regions && ((g, r) => singleRow.get(`${g} ${r}`) ?? null));

  // A glyph in two groups of one side stays in the first.
  const firsts = [...new Set(grouped.map(([a]) => a))], seconds = [...new Set(grouped.map(([, b]) => b))].filter((b) => second.get(b)!.length);
  const seen = new Set<number>(), owned = new Map(firsts.map((a) => [a, first.get(a)!.filter((g) => !seen.has(g) && !!seen.add(g))] as const));
  const room = new Map(grouped.map(([a, b, n, row]) => [`${a}\n${b}`, { n, row }])), perTable = Math.max(1, Math.floor(SUBTABLE_MAX / 2 / ((seconds.length + 1) * (k.regions ? 10 : 2))));
  const live = firsts.filter((a) => owned.get(a)!.length);
  const classDef = (groups: readonly (readonly number[])[]): number[] => {
    const at = new Map<number, number>();
    groups.forEach((g, i) => { for (const gid of g) if (!at.has(gid)) at.set(gid, i + 1); });
    const rows = [...at].sort((p, q) => p[0] - q[0]);
    return [2, rows.length, ...rows.flatMap(([gid, c]) => [gid, gid, c])];
  };
  /** The groups' pairs with `most` first groups in each subtable. */
  const build = (most: number): Uint8Array[] => Array.from({ length: seconds.length && Math.ceil(live.length / most) }, (_, n) => {
    const some = live.slice(n * most, (n + 1) * most), met = seconds.filter((b) => some.some((a) => room.has(`${a}\n${b}`))), covered = some.flatMap((a) => owned.get(a)!).sort((a, b) => a - b);
    const one = classDef(some.map((a) => owned.get(a)!)), two = classDef(met.map((b) => second.get(b)!)), matrix = (some.length + 1) * (met.length + 1);
    const coverageAt = 16 + matrix * cell, oneAt = coverageAt + 4 + covered.length * 2, twoAt = oneAt + one.length * 2, movesAt = twoAt + two.length * 2, used = new Map<number, number>();
    /** Where in this subtable the move by a row of the store is written, once however many pairs share it. */
    const placeOf = (row: number | null) => { if (row === null) return 0; const at = used.get(row) ?? used.size * 6; used.set(row, at); return movesAt + at; };
    const values = ["", ...some].flatMap((a) => ["", ...met].flatMap((b) => { const p = (a && b && room.get(`${a}\n${b}`)) || { n: 0, row: null }; return k.regions ? [p.n, placeOf(p.row)] : [p.n]; }));
    if (movesAt + used.size * 6 > 0xffff) throw new RangeError("the kerning has more groups than a font can hold");
    const words = [2, coverageAt, X_ADVANCE | (k.regions ? X_ADVANCE_MOVES : 0), 0, oneAt, twoAt, some.length + 1, met.length + 1,
      ...values, 1, covered.length, ...covered, ...one, ...two, ...[...used.keys()].flatMap(moveOf)];
    return table(words.length * 2, (w) => words.forEach((word, i) => w.setUint16(i * 2, word & 0xffff)));
  });
  const bytes = (tables: readonly Uint8Array[]) => tables.reduce((n, t) => n + t.length, 0), whole = build(perTable), cut = build(Math.min(GROUPS, perTable));
  data.push(...(bytes(cut) < bytes(whole) ? cut : whole));
  return data;
}

/** GPOS with the pairs in `k`, or null where there are none. `gids`: the glyph of each name. */
export function pairTable(k: PairGroups, gids: ReadonlyMap<string, number>): Uint8Array | null {
  const data = pairData(k, gids);
  return !data.length ? null : writeGsub({ ...EMPTY, scripts: ["DFLT", "latn"].map((tag) => ({ tag, base: { required: 0xffff, features: [0] }, langs: [] })),
    features: [{ tag: "kern", lookups: [0], params: null }], lookups: [{ type: PAIR, flag: 0, markSet: null, data }] }, GPOS_EXTENSION);
}

/** `font` with the pairs in `k`. */
export function withPairs(font: Uint8Array, k: PairGroups, gids: ReadonlyMap<string, number>): Uint8Array {
  const rows: (readonly number[])[] = [], data = pairData(k, gids, rows);
  return data.length ? addPairs(font, data, k.regions ? { regions: k.regions, rows } : null) : font;
}
