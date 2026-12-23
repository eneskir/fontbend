/** Pair spacing by groups of glyphs, as a GPOS table for a font without one: a group's pairs are written once, however many glyphs it has. */
import { table } from "./blank";
import { writeGsub } from "./gsub";
import { EMPTY, pairSubtable } from "./kern";
import { withEmptyStore } from "./seed";
import { readTables, writeFont } from "./sfnt";

/** The room between two glyphs or groups of glyphs; `first` and `second` list the groups by name. */
export type PairGroups = {
  readonly first: ReadonlyMap<string, readonly string[]>;
  readonly second: ReadonlyMap<string, readonly string[]>;
  readonly pairs: readonly (readonly [first: string, second: string, room: number])[];
};

const PAIR = 2, X_ADVANCE = 4, GPOS_EXTENSION = 9;
/** The most bytes a pair table may hold and still reach its own parts. */
const SUBTABLE_MAX = 60000;

/** GPOS with the pairs in `k`, or null where there are none. `gids`: the glyph of each name. */
export function pairTable(k: PairGroups, gids: ReadonlyMap<string, number>): Uint8Array | null {
  const has = (names: readonly string[] | undefined) => (names ?? []).flatMap((n) => gids.get(n) ?? []);
  const members = (side: ReadonlyMap<string, readonly string[]>) => new Map([...side].map(([name, glyphs]) => [name, has(glyphs)] as const));
  const first = members(k.first), second = members(k.second);
  // Pairs that name a glyph win over pairs of two groups; among them the first glyph counts for more, as UFO orders them.
  const single = new Map<number, Map<number, number>>(), grouped: [string, string, number][] = [];
  const exact = k.pairs.map(([a, b, room]) => ({ a, b, room: Math.round(room), rank: (first.has(a) ? 0 : 2) + (second.has(b) ? 0 : 1) })).sort((p, q) => p.rank - q.rank);
  for (const { a, b, room, rank } of exact) {
    if (Math.abs(room) > 32767) continue;
    if (rank === 0) { grouped.push([a, b, room]); continue; }
    for (const g of first.get(a) ?? has([a])) for (const r of second.get(b) ?? has([b])) single.set(g, (single.get(g) ?? new Map<number, number>()).set(r, room));
  }
  const data: Uint8Array[] = [];
  let batch = new Map<number, Map<number, number>>(), size = 0;
  const flush = () => { if (batch.size) data.push(pairSubtable(batch)); batch = new Map(); size = 0; };
  for (const [g, row] of [...single].sort((p, q) => p[0] - q[0])) {
    const own = 6 + row.size * 4;
    if (size + own > SUBTABLE_MAX) flush();
    if (own <= SUBTABLE_MAX) { batch.set(g, row); size += own; }
  }
  flush();

  // A glyph in two groups of one side stays in the first.
  const firsts = [...new Set(grouped.map(([a]) => a))], seconds = [...new Set(grouped.map(([, b]) => b))].filter((b) => second.get(b)!.length);
  const seen = new Set<number>(), owned = new Map(firsts.map((a) => [a, first.get(a)!.filter((g) => !seen.has(g) && !!seen.add(g))] as const));
  const room = new Map(grouped.map(([a, b, n]) => [`${a}\n${b}`, n])), perTable = Math.max(1, Math.floor(SUBTABLE_MAX / 2 / ((seconds.length + 1) * 2)));
  const live = firsts.filter((a) => owned.get(a)!.length);
  const classDef = (groups: readonly (readonly number[])[]): number[] => {
    const at = new Map<number, number>();
    groups.forEach((g, i) => { for (const gid of g) if (!at.has(gid)) at.set(gid, i + 1); });
    const rows = [...at].sort((p, q) => p[0] - q[0]);
    return [2, rows.length, ...rows.flatMap(([gid, c]) => [gid, gid, c])];
  };
  for (let i = 0; i < live.length && seconds.length; i += perTable) {
    const some = live.slice(i, i + perTable), covered = some.flatMap((a) => owned.get(a)!).sort((a, b) => a - b);
    const one = classDef(some.map((a) => owned.get(a)!)), two = classDef(seconds.map((b) => second.get(b)!)), matrix = (some.length + 1) * (seconds.length + 1);
    const coverageAt = 16 + matrix * 2, oneAt = coverageAt + 4 + covered.length * 2, twoAt = oneAt + one.length * 2;
    if (twoAt + two.length * 2 > 0xffff) throw new RangeError("the kerning has more groups than a font can hold");
    const words = [2, coverageAt, X_ADVANCE, 0, oneAt, twoAt, some.length + 1, seconds.length + 1,
      ...["", ...some].flatMap((a) => ["", ...seconds].map((b) => (a && b ? room.get(`${a}\n${b}`) ?? 0 : 0))), 1, covered.length, ...covered, ...one, ...two];
    data.push(table(words.length * 2, (w) => words.forEach((n, k2) => w.setUint16(k2 * 2, n & 0xffff))));
  }
  if (!data.length) return null;
  return writeGsub({ ...EMPTY, scripts: ["DFLT", "latn"].map((tag) => ({ tag, base: { required: 0xffff, features: [0] }, langs: [] })),
    features: [{ tag: "kern", lookups: [0], params: null }], lookups: [{ type: PAIR, flag: 0, markSet: null, data }] }, GPOS_EXTENSION);
}

/** `font`, which has no pair spacing yet, with the pairs in `k`. */
export function withPairs(font: Uint8Array, k: PairGroups, gids: ReadonlyMap<string, number>): Uint8Array {
  const tables = readTables(font), gpos = tables.has("GPOS") ? null : pairTable(k, gids);
  if (!gpos) return font;
  const out = new Map(tables).set("GPOS", gpos);
  // A variable font needs GDEF's variation store for Serifs and Softness to move the pairs (core/synth).
  if (tables.has("fvar")) out.set("GDEF", withEmptyStore(tables.get("GDEF") ?? null));
  return writeFont(font, out);
}
