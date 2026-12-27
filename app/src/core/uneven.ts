/**
 * The pairs that stand out in a font that has pair spacing already. Each written pair's own room is compared with
 * what the letters' edges ask for (core/evenPairs); a font that is loose or tight as a whole, or around one letter,
 * was made so, and only what is left of a pair after that is a slip.
 */
import { edges, evened, roomOf, scriptOf, STEMS, type Edges } from "./evenPairs";
import { glyphMap } from "./cmap";
import { called, coverage, readGsub, readLigatures } from "./gsub";
import { readTables, view } from "./sfnt";
import type { Outline } from "./svg";

/** `move`: the room that puts the pair right, in thousandths of an em. */
export type Uneven = { readonly pair: string; readonly move: number; readonly why: "far" | "touching" };

/** Marks that stand after a letter in any text, and those that stand before one too. */
const MARKS = /^[.,'’-]$/u, BEFORE = /^['’-]$/u;
/** The least a pair stands out by to be told of, in thousandths of an em, and as a multiple of what the font's pairs differ by. */
const LEAST = 35, TIMES = 4;
/** Ink nearer than this runs into the next letter (serifs that only meet do not), in thousandths of an em; such a pair moves as far apart as this share of the room between two stems. */
const TOUCH = -10, APART = 0.25;
/** Where more pairs of small letters than this touch, the letters are joined on purpose. */
const JOINED = 0.1;
/** The bars of f and t run into each other on purpose. */
const BARS = /^[ft]{2}$/;
/** How much a pair weighs in the order of the list: capitals side by side, marks and the rarest letters are read less often. */
const CAPITALS = 0.8, MARKED = 0.7, RARE = 0.6;
/** A hyphen is a small thing to judge by: it moves a part of the way. */
const HYPHEN = 0.7;
/** The most pairs told of. */
const MOST = 60;

const middle = (ns: readonly number[]): number => (ns.length ? [...ns].sort((a, b) => a - b)[ns.length >> 1]! : 0);
/** Whether two characters meet in written words: no small letter before a capital, no two scripts, no two marks. */
export const written = (a: string, b: string): boolean =>
  MARKS.test(a) ? BEFORE.test(a) && !MARKS.test(b) : MARKS.test(b) || (scriptOf(a) === scriptOf(b) && !(/\p{Ll}/u.test(a) && /\p{Lu}/u.test(b)));

/** The least room between two letters' ink at one height. */
const gap = (A: Edges, B: Edges): number => {
  let least = Infinity;
  for (let i = Math.max(A.from, B.from); i <= Math.min(A.to, B.to); i++) least = Math.min(least, A.right[i]! + B.left[i]!);
  return least;
};

/** Features a page turns on by itself. */
const ALWAYS = new Set(["ccmp", "liga", "rlig", "clig", "calt", "rclt"]);
const CONTEXT = [5, 6], LIGATURE = 4, SINGLE = 1;

/** Whether the font draws a pair in a way of its own, as one joined glyph or with a letter that changes beside others: then its letters never meet as they are. */
export function ownWay(font: Uint8Array): (a: string, b: string) => boolean {
  const tables = readTables(font), table = tables.get("GSUB"), gids = glyphMap(tables.get("cmap")!), gid = (c: string) => gids.get(c.codePointAt(0)!);
  if (!table) return () => false;
  const g = readGsub(table), v = view(g.bytes), joined = new Set<string>(), changed = new Set<number>();
  for (const i of new Set(g.features.filter((f) => ALWAYS.has(f.tag)).flatMap((f) => f.lookups))) {
    const l = g.lookups[i];
    if (!l || !("at" in l)) continue;
    if (l.type === LIGATURE) for (const at of l.at) for (const { parts } of readLigatures(v, at)) joined.add(`${parts[0]} ${parts[1]}`);
    if (!CONTEXT.includes(l.type)) continue;
    for (const k of called(v, l)) {
      const inner = g.lookups[k];
      if (inner?.type === SINGLE && "at" in inner) for (const at of inner.at) for (const id of coverage(v, at + v.getUint16(at + 2))) changed.add(id);
    }
  }
  return (a, b) => { const x = gid(a), y = gid(b); return x === undefined || y === undefined || changed.has(x) || changed.has(y) || joined.has(`${x} ${y}`); };
}

/** The least room between two letters' ink at one height as they stand side by side, below 0 where they run into each other. */
export const roomBetween = (a: Outline, b: Outline): number => gap(edges(a), edges(b));

/**
 * The pairs of `letters` that stand out most, the worst first. `room`: what the font, and the user, give a pair already.
 * `meets`: whether two letters that run into each other are a slip; in handwriting, and where the font joins the pair itself, they are not.
 */
export function unevenPairs(letters: Readonly<Record<string, Outline>>, room: (a: string, b: string) => number, meets: (a: string, b: string) => boolean): Uneven[] {
  const stem = STEMS.map((c) => letters[c]).find((o) => o?.d);
  if (!stem) return [];
  const usual = roomOf(edges(stem));
  const all = Object.entries(letters).filter(([c, o]) => o.d && (MARKS.test(c) || /\p{L}/u.test(c))).map(([c, o]) => [c, edges(o)] as const);
  const rows = all.flatMap(([a, A]) => all.filter(([b]) => written(a, b)).map(([b, B]) => {
    const asked = evened(A, B, usual), own = room(a, b);
    return { a, b, asked, own, near: gap(A, B) + own, over: own - asked };
  }));
  const before = new Map<string, number>(), after = new Map<string, number>();
  const group = (key: "a" | "b") => { const out = new Map<string, typeof rows>(); for (const r of rows) out.set(r[key], [...(out.get(r[key]) ?? []), r]); return out; };
  const byA = group("a"), byB = group("b");
  for (let round = 0; round < 3; round++) {
    for (const [c, rs] of byA) before.set(c, middle(rs.map((r) => r.over - (after.get(r.b) ?? 0))));
    for (const [c, rs] of byB) after.set(c, middle(rs.map((r) => r.over - (before.get(r.a) ?? 0))));
  }
  const left = rows.map((r) => ({ ...r, by: r.over - before.get(r.a)! - after.get(r.b)! }));
  const limit = Math.max(LEAST, middle(left.map((r) => Math.abs(r.by))) * TIMES);
  const small = left.filter((r) => /^\p{Ll}{2}$/u.test(r.a + r.b)), joined = small.filter((r) => r.near < TOUCH).length > small.length * JOINED;
  const weight = (pair: string) => (/[^\p{L}]/u.test(pair) ? MARKED : /^\p{Lu}{2}$/u.test(pair) ? CAPITALS : 1) * (/[jqx]/i.test(pair) ? RARE : 1);
  return left.flatMap((r): (Uneven & { size: number })[] => {
    if (r.near < TOUCH) return joined || BARS.test(r.a + r.b) || !meets(r.a, r.b) ? [] : [{ pair: r.a + r.b, why: "touching", move: Math.round(usual.least * APART - r.near), size: 200 * weight(r.a + r.b) }];
    const closer = Math.min(r.by, r.over) * (/-/.test(r.a + r.b) ? HYPHEN : 1);
    return r.asked < 0 && closer >= limit ? [{ pair: r.a + r.b, why: "far", move: -Math.round(closer / 5) * 5, size: closer * weight(r.a + r.b) }] : [];
  }).sort((x, y) => y.size - x.size).slice(0, MOST).map(({ pair, move, why }) => ({ pair, move, why }));
}
