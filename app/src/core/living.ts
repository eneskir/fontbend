/**
 * Letters that change as they repeat. Each letter gets a few shapes, and a rule every program that knows contextual
 * alternates runs by itself (`calt`) goes through them letter by letter, so the two l of "all" differ and a word looks
 * written, not stamped. By hand: each shape is the letter itself, or one of the other shapes drawn for it
 * (core/variants), turned, leaned and sized a little. From another font: every so many letters one comes from there.
 *
 * The rule only looks at the letter before, past up to two spaces or signs: after shape 1 comes shape 2. A shape is a
 * composite of its letter, so it follows every slider the letter follows.
 */
import { glyphMap } from "./cmap";
import { classDef, covered, withAlike } from "./alike";
import { ID } from "./catalog";
import { glyphData, outline } from "./glyf";
import { glyphNames } from "./glyphNames";
import { addLookup, coverage, EMPTY, readGsub, singleTarget, swapped, writeGsub, writeSingles, type Gsub, type Lookup } from "./gsub";
import { widenGvar, type Written } from "./gvar";
import { mixLetters } from "./mix";
import { moreGlyphs } from "./moreGlyphs";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeComposite, fullDeltas, MY_METRICS, pointCount, readSource } from "./transform";
import { readTuples } from "./variation";

export type Living =
  /** `amount`: how much the shapes differ, out of 100. */
  | { readonly kind: "hand"; readonly amount: number }
  /** `from`: a catalog font's id; `every`: how many letters until the next one from there. */
  | { readonly kind: "font"; readonly from: string; readonly every: number };

export const AMOUNT = { min: 10, default: 50, max: 100 } as const, EVERY = { min: 2, default: 4, max: 10 } as const;

/** "hand.50" or "font.fraunces.4". */
export const livingText = (l: Living): string => (l.kind === "hand" ? `hand.${l.amount}` : `font.${l.from}.${l.every}`);

/** What `text` says, or null when it says nothing Fontbend writes. */
export function readLiving(text: string): Living | null {
  const [kind, ...rest] = text.split("."), number = rest.at(-1) ?? "", n = /^\d{1,3}$/.test(number) ? Number(number) : NaN;
  if (kind === "hand" && rest.length === 1 && n >= AMOUNT.min && n <= AMOUNT.max) return { kind, amount: n };
  if (kind === "font" && rest.length === 2 && ID.test(rest[0]!) && n >= EVERY.min && n <= EVERY.max) return { kind, from: rest[0]!, every: n };
  return null;
}

/** Shapes a letter goes through by hand, its own among them: a prime number, so words of any usual rhythm do not fall in step with it. */
const SHAPES = 5;
/** The letters and figures that change: the Latin (Vietnamese too), Greek and Cyrillic ones most texts use, not a font's every rare one, as each adds its shapes. */
const CHANGES = /^(?:(?=[\u0041-\u04ff\u1e00-\u1eff])(?=\p{L})[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]|[0-9])$/u;
/** How far each shape goes at the most: turned and leaned (degrees), wider and taller (shares), up and with more room (thousandths of an em). */
const TURN = [1, -0.8, 0.5, -1], LEAN = [-0.6, 1, -1, 0.4], WIDE = [0.6, -1, 0.3, 1], TALL = [-1, 0.5, 1, -0.4], UP = [1, -0.7, -1, 0.6], ROOM = [-0.5, 1, 0.3, -1];
const MOST = { turn: 5, lean: 6, wide: 0.09, tall: 0.06, up: 28, room: 16 };

const XY_VALUES = 2, ROUND_XY = 4, UNSCALED_OFFSET = 0x1000, CHAINED = 6, IGNORE_MARKS = 8;

/** Whether `c` is among the characters that change. Figures of another font may hang below the line or stand lower, so a number keeps its own. */
const changes = (c: string, { kind }: Living): boolean => CHANGES.test(c) && (kind === "hand" || !/[0-9]/.test(c));

/** `font` with letters that change; `donor`: the other font's file, for that kind. */
export function livingFont(font: Uint8Array, living: Living, since: number, donor: Uint8Array | null): Uint8Array {
  if (!donor) return withLiving(font, living, since);
  const chars = [...glyphMap(readTables(font).get("cmap")!).keys()].map((c) => String.fromCodePoint(c)).filter((c) => changes(c, living)).join("");
  return withLiving(font, living, since, mixLetters(font, [{ bytes: donor, chars }]));
}

/**
 * `font`'s letters with their shapes and the rule that goes through them. `since`: the first glyph the user added, so
 * the shapes they drew are told from the font's own. `other`: `font` with every letter it can take from the other font, for that kind.
 */
export function withLiving(font: Uint8Array, living: Living, since: number, other: Uint8Array | null = null): Uint8Array {
  const tables = readTables(font), cmap = tables.get("cmap"), head = tables.get("head"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), gvar = tables.get("gvar");
  if (!cmap || !head || !hhea || !hmtx) throw new Error("withLiving: a table is missing");
  const em = view(head).getUint16(18), gsub = tables.has("GSUB") ? readGsub(tables.get("GSUB")!) : EMPTY, others = swapped(gsub);
  const source = (t: Map<string, Uint8Array>, g: number) => readSource(glyphData(t, g));
  // A letter some axis values swap for another drawing (an s for large sizes) changes in both.
  const letters = [...new Set([...glyphMap(cmap)].filter(([c]) => changes(String.fromCodePoint(c), living)).flatMap(([, g]) => [g, ...(others.get(g) ?? [])]))]
    .filter((g) => source(tables, g).kind !== "empty").sort((a, b) => a - b);
  const count = living.kind === "hand" ? SHAPES : living.every, fixed = !!tables.get("post") && view(tables.get("post")!).getUint32(12) !== 0;
  if (!letters.length) return font;
  const drawn = drawnShapes(gsub, since);

  type Made = { readonly data: Uint8Array; readonly advance: number; readonly tuples: readonly Written[]; readonly box: Box };
  const outer = other && readTables(other);
  const advanceOf = (t: Map<string, Uint8Array>, g: number) => view(t.get("hmtx")!).getUint16(advanceOffset(t.get("hhea")!, g));
  const xHeight = heightOfX(tables) ?? em / 2;
  const make = (g: number, shape: number): Made => {
    if (outer && shape === count - 1) return taken(outer, g);
    const from = [g, ...(drawn.get(g) ?? [])], glyph = from[shape % from.length]!, amount = living.kind === "hand" ? living.amount / 100 : 0;
    // Which way this letter goes first: two letters side by side should not lean alike.
    const turn = Math.imul(g + 1, 0x9e3779b1) >>> 16, k = (shape - 1 + turn) % TURN.length, flip = turn & 64 ? -1 : 1;
    const by = (list: readonly number[], most: number) => list[k]! * most * amount;
    return changed(glyph, { turn: flip * by(TURN, MOST.turn), lean: flip * by(LEAN, MOST.lean), wide: 1 + by(WIDE, MOST.wide), tall: 1 + by(TALL, MOST.tall), up: (by(UP, MOST.up) * em) / 1000, room: fixed ? 0 : (by(ROOM, MOST.room) * em) / 1000 });
  };
  /** The other font's letter as it is. */
  const taken = (t: Map<string, Uint8Array>, g: number): Made => {
    const s = source(t, g), n = pointCount(s) + 4, data = glyphData(t, g)!;
    return { data, advance: advanceOf(t, g), tuples: gvarOf(t, g, n), box: boxOf(data) };
  };
  const gvarOf = (t: Map<string, Uint8Array>, g: number, n: number) => { const all = t.get("gvar"); return all ? readTuples(all, g, n) : []; };
  /** The glyph whose width `g` has: itself, or the part an accented letter borrows it from. */
  const widthFrom = (g: number): number => {
    const s = source(tables, g), part = s.kind === "composite" ? s.parts.find((p) => p.flags & MY_METRICS) : undefined;
    return part ? widthFrom(part.gid) : g;
  };
  /** A letter turned about the middle of its small letters' height, on its own feet. */
  const changed = (g: number, by: { turn: number; lean: number; wide: number; tall: number; up: number; room: number }): Made => {
    const a = (by.turn * Math.PI) / 180, l = Math.tan((by.lean * Math.PI) / 180), cos = Math.cos(a), sin = Math.sin(a), width = advanceOf(tables, g);
    // x' = m0·x + m2·y, y' = m1·x + m3·y: sized, then leaned, then turned.
    const m = [cos * by.wide, sin * by.wide, (cos * l - sin) * by.tall, (sin * l + cos) * by.tall] as const;
    const cx = width / 2, cy = xHeight / 2, advance = fixed ? width : Math.round(width * by.wide + by.room);
    const dx = Math.round(advance / 2 - (m[0] * cx + m[2] * cy)), dy = Math.round(cy - (m[1] * cx + m[3] * cy) + by.up);
    const data = encodeComposite([{ flags: XY_VALUES | ROUND_XY | UNSCALED_OFFSET, gid: g, dx, dy, m }]);
    const points = outline(tables, g)?.points ?? [], xs = points.map((p) => m[0] * p.x + m[2] * p.y + dx), ys = points.map((p) => m[1] * p.x + m[3] * p.y + dy);
    const box: Box = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))];
    box.forEach((n, i) => view(data).setInt16(2 + i * 2, n));
    // The letter inside moves with the axes by itself; its box and its width do not.
    const wide = widthFrom(g), s = source(tables, wide), n = pointCount(s);
    const tuples = gvarOf(tables, wide, n + 4).flatMap((u): Written[] => {
      const [x] = fullDeltas(u, s), left = x[n]!, right = x[n + 1]!;
      return left || right ? [{ peak: u.peak, start: u.start, end: u.end, points: null, dx: [0, Math.round(left * m[0]), Math.round(right * (fixed ? 1 : m[0])), 0, 0], dy: [0, 0, 0, 0, 0] }] : [];
    });
    return { data, advance, tuples, box };
  };

  // A letter's shapes stand side by side, so tables that treat them alike name them as one range.
  const made = letters.flatMap((g) => Array.from({ length: count - 1 }, (_, i) => make(g, i + 1)));
  const total = view(tables.get("maxp")!).getUint16(4), gid = (shape: number, k: number) => total + k * (count - 1) + shape - 1;
  // Named after their letter, so text copied out of a PDF still reads.
  const named = glyphNames(tables);
  const { grown, out } = moreGlyphs(tables, made.map((_, i) => `${named[letters[Math.floor(i / (count - 1))]!]!}.shape${(i % (count - 1)) + 1}`));
  writeGlyphs(grown, out, new Map(made.map((d, i) => [total + i, { data: d.data, lsb: d.box[0] }])));
  const wide = view(out.get("hmtx")!), top = view(out.get("hhea")!);
  made.forEach((d, i) => { wide.setUint16(advanceOffset(out.get("hhea")!, total + i), d.advance); top.setUint16(10, Math.max(top.getUint16(10), d.advance)); });
  if (gvar) out.set("gvar", widenGvar(gvar, 0, new Map(), new Map(made.map((d, i) => [total + i, d.tuples])), total + made.length));
  out.delete("HVAR");
  deeper(out);

  const shapes = Array.from({ length: count - 1 }, (_, i) => letters.map((g, k) => [g, gid(i + 1, k)] as const));
  const first = gsub.lookups.length, inner = shapes.map((swaps): Lookup => ({ type: 1, flag: 0, markSet: null, data: [writeSingles(swaps)] }));
  const rule: Lookup = { type: CHAINED, flag: IGNORE_MARKS, markSet: null, data: [turns(letters, shapes, first)] };
  out.set("GSUB", writeGsub(addLookup({ ...gsub, lookups: [...gsub.lookups, ...inner] }, "calt", rule)));
  const alike = new Map(letters.map((g, k) => [g, Array.from({ length: count - 1 }, (_, i) => gid(i + 1, k))]));
  const gpos = tables.get("GPOS");
  if (gpos) out.set("GPOS", withAlike(gpos, alike));
  return writeFont(font, out);
}

/** The other shapes the user drew for each letter: what the stylistic sets put in its place, from glyph `since` on. */
function drawnShapes(g: Gsub, since: number): ReadonlyMap<number, readonly number[]> {
  const v = view(g.bytes), out = new Map<number, number[]>();
  for (const i of new Set(g.features.filter((f) => /^ss\d\d$/.test(f.tag)).flatMap((f) => f.lookups))) {
    const l = g.lookups[i];
    if (l?.type !== 1 || !("at" in l)) continue;
    for (const at of l.at) coverage(v, at + v.getUint16(at + 2)).forEach((gid, k) => { const to = singleTarget(v, at, gid, k); if (to >= since) out.set(gid, [...(out.get(gid) ?? []), to]); });
  }
  return out;
}

type Box = [number, number, number, number];
const boxOf = (data: Uint8Array): Box => [2, 4, 6, 8].map((k) => view(data).getInt16(k)) as Box;

/** A chained rule by classes: a letter right after shape `n` of any letter, or with one or two glyphs of no shape between, takes shape `n + 1`; after the last shape it stays its own. */
function turns(letters: readonly number[], shapes: readonly (readonly (readonly [number, number])[])[], first: number): Uint8Array {
  const own = classDef(letters.map((g) => [g, 1] as const));
  const before = classDef([...letters.map((g) => [g, 1] as const), ...shapes.flatMap((swaps, i) => swaps.map(([, to]) => [to, i + 2] as const))].sort((a, b) => a[0] - b[0]));
  const cover = covered(letters);
  const out: number[] = [];
  const u16 = (...ns: number[]) => { for (const n of ns) { if (n < 0 || n > 0xffff) throw new RangeError(`${n} does not fit 16 bits`); out.push(n >> 8, n & 0xff); } };
  // Header: format, coverage, the three class tables, then the rules of input class 0 (none) and 1.
  const HEAD = 16, coverAt = HEAD, ownAt = coverAt + cover.length, beforeAt = ownAt + own.length, setAt = beforeAt + before.length;
  u16(2, coverAt, beforeAt, ownAt, 0, 2, 0, setAt);
  out.push(...cover, ...own, ...before);
  // The glyph right before comes first in a backtrack; class 0 is every glyph without a shape.
  const rules = [0, 1, 2].flatMap((gap) => shapes.map((_, i) => [...Array.from({ length: gap }, () => 0), i + 1]).map((back, i) => ({ back, call: first + i })));
  u16(rules.length);
  const size = (r: (typeof rules)[number]) => 2 + r.back.length * 2 + 2 + 2 + 2 + 4;
  let at = 2 + rules.length * 2;
  for (const r of rules) { u16(at); at += size(r); }
  for (const { back, call } of rules) u16(back.length, ...back, 1, 0, 1, 0, call);
  return Uint8Array.from(out);
}

/** maxp for composites of glyphs that may be composites themselves. */
function deeper(tables: Map<string, Uint8Array>): void {
  const maxp = tables.get("maxp")!;
  if (maxp.length < 32) return;
  const o = maxp.slice(), v = view(o);
  v.setUint16(28, Math.max(1, v.getUint16(28)));
  v.setUint16(30, v.getUint16(30) + 1);
  tables.set("maxp", o);
}

function heightOfX(t: ReadonlyMap<string, Uint8Array>): number | null {
  const os2 = t.get("OS/2");
  return os2 && os2.length >= 90 && view(os2).getInt16(86) > 0 ? view(os2).getInt16(86) : null;
}
