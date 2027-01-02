/**
 * Pair spacing worked out from the letters' own edges. The room between two letters is measured in level bands over
 * the height they share; where it is well over the room between two straight stems (A beside V, T over o) the pair
 * moves closer, but never so close that the ink comes nearer than two round letters do.
 */
import { glyphMap } from "./cmap";
import type { Drawings } from "./draw";
import { outline } from "./glyf";
import { hasPairs, plainOf, TICKED, type Kerns } from "./kern";
import { kitDrawings, kitKin, kitText, type Kit } from "./kit";
import { lettersOf } from "./letters";
import { withPairs } from "./pairGroups";
import type { Moves } from "./seed";
import { advanceOffset } from "./newaxes";
import { readTables, view } from "./sfnt";
import { outlineOf } from "./shapes";
import type { Outline } from "./svg";

const BAND = 20, LOW = -240, BANDS = 60;
/** Shares of the room between two stems: how far in the eye still reads the gap, how near ink may come when a pair closes up, and how near is touching. */
const DEEP = 2.5, CLOSEST = 0.68, TOUCHING = 0.12;
/** How much of the spare room a pair gives up, and the most, as a share of the room between two stems: what 29 open fonts give AV, AT, To and the like on average. */
const SHARE = 0.75, MOST = 0.42;
/**
 * Two letters stand as two stems do, and stay, where they are hardly further apart (in thousandths of an em) over this
 * share of the height they have in common: the white over the arch of h beside l is h's own, as over n. With this and
 * the middle room below, what 37 open fonts are asked for is 7 thousandths of an em from what their makers gave them
 * on average, not 20.
 */
const STRAIGHT = 0.35, HARDLY = 20;
/** Numbers keep their figures, points and dashes evenly apart. */
const NUMBER = /^[0-9.,:–-]{2}$/;
/** Sums, raised figures and the like stand evenly in any text. */
const PAIRED = /^(?![ªº])[\p{L}0-9.,:;!?'"‘’“”‚„‹›«»()&…·–—-]$/u;
/** How near an accent may come to the letter beside it, as a share of the room between two stems. */
const CLEAR = 0.4;
/** A move smaller than this is not seen. */
const SEEN = 8;

/** `near`: the least room at the left within two bands, so a corner does not run into a slope just above or below it. */
export type Edges = { readonly left: Float64Array; readonly right: Float64Array; readonly near: Float64Array; readonly from: number; readonly to: number };

const known = new WeakMap<Outline, Edges>();
/** The empty room at each side of the letter in every band, Infinity where it has no ink; measured once for each outline. */
export function edges(letter: Outline): Edges {
  const has = known.get(letter) ?? measured(letter);
  known.set(letter, has);
  return has;
}

function measured({ d, advance }: Outline): Edges {
  const min = new Float64Array(BANDS).fill(Infinity), max = new Float64Array(BANDS).fill(-Infinity);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = (Math.min(y0, y1) - LOW) / BAND, b = (Math.max(y0, y1) - LOW) / BAND;
    // An edge that only touches the next band's start does not count as ink in it.
    for (let i = Math.max(0, Math.floor(a)); i < Math.min(BANDS, Math.max(Math.ceil(b), Math.floor(a) + 1)); i++) {
      let one = x0, two = x1;
      if (y1 !== y0) {
        // Kept between the ends: on an edge that is all but level the slope is too steep to count with.
        const at = (y: number) => x0 + Math.min(1, Math.max(0, (y - y0) / (y1 - y0))) * (x1 - x0);
        one = at(LOW + Math.max(a, i) * BAND);
        two = at(LOW + Math.min(b, i + 1) * BAND);
      }
      const l = one < two ? one : two, r = one < two ? two : one;
      if (l < min[i]!) min[i] = l;
      if (r > max[i]!) max[i] = r;
    }
  };
  let x = 0, y = 0, sx = 0, sy = 0;
  for (const [, cmd, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const p = (args!.match(/-?[0-9.]+/g) ?? []).map(Number);
    if (cmd === "M") [sx, sy] = [x, y] = [p[0]!, p[1]!];
    else if (cmd === "L") { line(x, y, p[0]!, p[1]!); [x, y] = [p[0]!, p[1]!]; }
    else if (cmd === "Q") {
      const [cx, cy, ex, ey] = p as [number, number, number, number];
      let px = x, py = y;
      for (let i = 1; i <= 6; i++) {
        const t = i / 6, u = 1 - t, qx = u * u * x + 2 * u * t * cx + t * t * ex, qy = u * u * y + 2 * u * t * cy + t * t * ey;
        line(px, py, qx, qy);
        [px, py] = [qx, qy];
      }
      [x, y] = [ex, ey];
    } else { line(x, y, sx, sy); [x, y] = [sx, sy]; }
  }
  const inked = [...min.keys()].filter((i) => min[i] !== Infinity);
  const near = new Float64Array(BANDS).fill(Infinity);
  for (let i = 0; i < BANDS; i++) for (let j = Math.max(0, i - 2); j <= Math.min(BANDS - 1, i + 2); j++) if (min[j]! < near[i]!) near[i] = min[j]!;
  return { left: min, right: max.map((m) => advance - m), near, from: inked[0] ?? 0, to: inked.at(-1) ?? -1 };
}

/** The room a stem leaves beside another of its kind: at one height, as the stems of an italic lean; the least, between serifs if it has them, and the one in the middle, between the stems themselves. */
export type StemRoom = { readonly least: number; readonly middle: number };
export function roomOf({ left, right, from, to }: Edges): StemRoom {
  const rooms: number[] = [];
  for (let i = from; i <= to; i++) if (left[i] !== Infinity) rooms.push(left[i]! + right[i]!);
  rooms.sort((a, b) => a - b);
  return { least: rooms[0]!, middle: rooms[rooms.length >> 1]! };
}

/** Letters of two scripts hardly ever meet in a word. */
const SCRIPTS = [/\p{Script=Latin}/u, /\p{Script=Greek}/u, /\p{Script=Cyrillic}/u, /\p{L}/u];
export const scriptOf = (c: string) => SCRIPTS.findIndex((s) => s.test(c));

/** The least room between the ink of two letters side by side; Infinity when they share no height. */
export function nearest(A: Edges, B: Edges): number {
  let least = Infinity;
  for (let i = A.from; i <= A.to; i++) { const room = A.right[i]! + B.near[i]!; if (room < least) least = room; }
  return least;
}

/** How far two letters move to stand as evenly as two stems with `usual` between them: closer (negative), or apart where they touch. */
export function evened(A: Edges, B: Edges, { least, middle: usual }: StemRoom): number {
  const near = nearest(A, B), deep = usual * DEEP;
  if (near === Infinity) return 0;
  if (near < least * TOUCHING) return Math.round(least * TOUCHING * 2 - near);
  // Letters with serifs come as near as halfway between what their serifs and their stems leave.
  const closest = ((usual + least) / 2) * CLOSEST;
  let sum = 0, bands = 0, narrow = 0;
  for (let i = Math.max(A.from, B.from); i <= Math.min(A.to, B.to); i++) { const room = A.right[i]! + B.left[i]!; sum += Math.min(deep, room); bands++; if (room <= usual + HARDLY) narrow++; }
  if (narrow > bands * STRAIGHT) return 0;
  return -Math.round(Math.min(usual * MOST, Math.max(0, (bands ? sum / bands : deep) - usual * 1.15) * SHARE, Math.max(0, near - closest)));
}

/** Accented letter → the letter whose pairs it shares. */
export type Kin = ReadonlyMap<string, string>;

/**
 * The pairs of `letters` that need to move, and by how much; the room beside a straight stem is the measure. A letter
 * in `kin` shares its base's pairs, and is in the answer only where its accent would run into the letter beside it.
 */
export function evenPairs(letters: Readonly<Record<string, Outline>>, kin: Kin = new Map(), yours: Drawings = {}): Kerns {
  const measure = STEMS.map((c) => letters[c]).find((o) => o?.d);
  if (!measure) return {};
  const sides = Object.entries(letters).filter(([c, o]) => o.d && PAIRED.test(c)).map(([c, o]) => [c, edges(o)] as const);
  const all = sides.filter(([c]) => !kin.has(c)).map(([c, e]) => [c, e, scriptOf(c)] as const), edge = new Map(sides);
  const usual = roomOf(edges(measure));
  const out: Record<string, number> = {};
  for (const [a, A, one] of all) for (const [b, B, two] of all) {
    if ((one >= 0 && two >= 0 ? one !== two : NUMBER.test(a + b)) || (yours[a] && yours[b])) continue;
    const move = evened(A, B, usual);
    if (Math.abs(move) >= SEEN) out[a + b] = move;
  }
  for (const [c, base] of kin) {
    const C = edge.get(c), under = edge.get(base);
    if (!C || !under) continue;
    // Only the accent is looked at: the ink above and below the letter's own.
    const bands = [...C.left.keys()].filter((i) => C.left[i] !== Infinity && (i < under.from || i > under.to));
    for (const [x, X] of sides) {
      if (yours[c] && yours[x]) continue;
      const plain = kin.get(x) ?? x;
      let before = Infinity, after = Infinity;
      for (const i of bands) for (let j = Math.max(X.from, i - 2); j <= Math.min(X.to, i + 2); j++) {
        before = Math.min(before, X.right[j]! + C.left[i]!);
        after = Math.min(after, C.right[i]! + X.left[j]!);
      }
      for (const [pair, shared, near] of [[x + c, plain + base, before], [c + x, base + plain, after]] as const) {
        const move = Math.round(usual.least * CLEAR - near);
        if (move - (out[shared] ?? 0) >= SEEN) out[pair] = Math.max(move, out[pair] ?? -Infinity);
      }
    }
  }
  // The tick beside ď and ľ makes them wider: what stands lower goes in under it, as near as it stands to d and l.
  for (const c of TICKED) {
    const C = edge.get(c), base = plainOf(c), under = edge.get(base), wider = C && under ? letters[c]!.advance - letters[base]!.advance : 0;
    if (!C || !under || wider < SEEN) continue;
    const tick = [...C.right.keys()].filter((i) => C.right[i]! - wider < under.right[i]! - 1);
    for (const [x, X] of sides) {
      if ((yours[c] && yours[x]) || (scriptOf(x) >= 0 && scriptOf(x) !== scriptOf(c))) continue;
      const shared = out[base + x] ?? out[base + (kin.get(x) ?? x)] ?? 0;
      let clear = Infinity;
      for (const i of tick) for (let j = Math.max(X.from, i - 2); j <= Math.min(X.to, i + 2); j++) clear = Math.min(clear, C.right[i]! + X.left[j]!);
      out[c + x] = Math.round(Math.max(shared - wider, usual.least * CLEAR - clear));
    }
  }
  return out;
}

/** Letters a font's usual room is measured at, the first it has: one without a capital H has others with a straight stem at both sides. */
export const STEMS = [..."HIНПNnlпн1"];
/** The letters and marks measured in one font at most: every two of them are looked at. */
const MEASURED = 400;

/** Letters of a script with capitals, whose pairs are evened out; digits stand evenly as they are, and a script without capitals is spaced in its own way. */
const CASED = /^[\p{Lu}\p{Ll}]$/u;

/** Whether every pair of the font can be evened out: it has two letters or more and no pair spacing of its own, and its letters are not all as wide as each other on purpose. */
export function canEven(font: Uint8Array): boolean {
  if (hasPairs(font)) return false;
  // Asked as every font opens, so only the letters' own numbers are read.
  const tables = readTables(font), cmap = tables.get("cmap"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), head = tables.get("head");
  if (!cmap || !hhea || !hmtx || !head) return true;
  const map = glyphMap(cmap);
  if ([...map.keys()].filter((c) => CASED.test(String.fromCodePoint(c))).length < 2) return false;
  const em = view(head).getUint16(18), widths = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"].flatMap((c) => { const g = map.get(c.charCodeAt(0)); return g !== undefined && outline(tables, g)?.points.length ? [Math.round((view(hmtx).getUint16(advanceOffset(hhea, g)) * 1000) / em)] : []; });
  return widths.length < 3 || new Set(widths).size > 1;
}

/** `font` with every pair evened out, where it can be. `own`: in the empty alphabet, the letters it has been given; the rest are only places to draw in. */
export function evenFont(font: Uint8Array, own?: ReadonlySet<string>): Uint8Array {
  if (own ? !own.size : !canEven(font)) return font;
  const look = lettersOf(font, false), chars = [...glyphMap(readTables(font).get("cmap")!).keys()].map((c) => String.fromCodePoint(c));
  // Scripts of a case or of plain signs; in one of thousands of characters every sign has a square of its own.
  const paired = chars.filter((c) => PAIRED.test(c) && (!own || own.has(c) || own.has(plainOf(c))) && (!/\p{L}/u.test(c) || CASED.test(c)));
  const kin = accentKin(paired), plain = paired.filter((c) => !kin.has(c)).slice(0, MEASURED), kept = new Set(plain);
  const letters = Object.fromEntries(paired.filter((c) => kept.has(kin.get(c) ?? c)).flatMap((c): [string, Outline][] => {
    const letter = look(c, {});
    return letter ? [[c, { d: outlineOf(letter.ink), advance: Math.round(letter.advance) }]] : [];
  }));
  return withKitPairs(font, { kin, pairs: evenPairs(letters, kin) });
}

/** The accented letters among `chars` whose plain letter is there too, each with it. */
export function accentKin(chars: readonly string[]): Kin {
  const has = new Set(chars);
  return new Map(chars.flatMap((c) => { const base = plainOf(c); return base !== c && has.has(base) ? [[c, base] as const] : []; }));
}

/**
 * `kerns` with each pair of plain letters given to their accented letters among `chars` too, unless such a pair has
 * room of its own. A pair closes up only as far as its accents stay clear of the letter beside them: Ti may, Tï less.
 */
export function followed(kerns: Kerns, chars: readonly string[], letter: (c: string) => Outline | null): Kerns {
  const out: Record<string, number> = { ...kerns }, by = new Map<string, string[]>(), seen = new Map<string, Edges | null>();
  for (const [c, base] of accentKin(chars)) by.set(base, [...(by.get(base) ?? []), c]);
  const edge = (c: string) => { if (!seen.has(c)) { const o = letter(c); seen.set(c, o?.d ? edges(o) : null); } return seen.get(c)!; };
  for (const [pair, room] of Object.entries(kerns)) {
    const [a, b] = [...pair] as [string, string];
    for (const x of [a, ...(by.get(a) ?? [])]) for (const y of [b, ...(by.get(b) ?? [])]) {
      if (x + y in kerns) continue;
      const X = edge(x), Y = edge(y), A = edge(a), B = edge(b), stem = STEMS.map(edge).find((e) => e);
      if (!X || !Y || !A || !B || !stem || room >= 0) { out[x + y] = room; continue; }
      let near = Infinity;
      for (let i = X.from; i <= X.to; i++) for (let j = Math.max(Y.from, i - 2); j <= Math.min(Y.to, i + 2); j++) {
        // Only what the accent adds is looked at: the plain letters' own room is the user's.
        if (X.right[i]! < A.right[i]! - 1 || Y.left[j]! < B.left[j]! - 1) near = Math.min(near, X.right[i]! + Y.left[j]!);
      }
      const most = Math.round(roomOf(stem).least * CLEAR - near);
      if (Math.max(room, Math.min(0, most)) !== 0) out[x + y] = Math.max(room, Math.min(0, most));
    }
  }
  return out;
}

/** `kerns` as `font`'s accented letters follow them. */
export function followedIn(font: Uint8Array, kerns: Kerns): Kerns {
  if (!Object.keys(kerns).length) return kerns;
  const look = lettersOf(font, false), chars = [...glyphMap(readTables(font).get("cmap")!).keys()].map((c) => String.fromCodePoint(c));
  return followed(kerns, chars, (c) => { const l = look(c, {}); return l && { d: outlineOf(l.ink), advance: Math.round(l.advance) }; });
}

/** An alphabet's pairs, and the letters that share another's. */
export type KitPairs = { readonly pairs: Kerns; readonly kin: Kin };

let last: { readonly kit: string; readonly own: Drawings; readonly every: boolean; readonly made: KitPairs } | null = null;
/** The pairs of an alphabet made from numbers, the letters drawn by hand among them, but two of those side by side only with `every`, as their room is the user's own; the last answer is kept. `letters`: its drawings, where they are at hand. */
export function kitPairs(kit: Kit, own: Drawings, letters?: Drawings, every = false): KitPairs {
  const key = kitText(kit);
  if (last?.kit !== key || last.own !== own || last.every !== every) {
    const kin = kitKin(own);
    last = { kit: key, own, every, made: { kin, pairs: evenPairs(letters ?? { ...kitDrawings(kit, own), ...own }, kin, every ? {} : own) } };
  }
  return last.made;
}

/** The room an alphabet's pairs and the user's own give two letters. */
export const pairRoom = ({ pairs, kin }: KitPairs, kerns: Kerns, a: string, b: string): number =>
  (pairs[a + b] ?? pairs[(kin.get(a) ?? a) + (kin.get(b) ?? b)] ?? 0) + (kerns[a + b] ?? 0);

/** An alphabet's pairs at the other weights its font runs through, and the region of its Weight axis each belongs to. */
export type OtherPairs = { readonly regions: Moves["regions"]; readonly pairs: readonly Kerns[] };

/** `font`, the alphabet's letters in it, with its pairs. `others`: for a font with a Weight axis, so its pairs move along it too. */
export function withKitPairs(font: Uint8Array, made: KitPairs, others?: OtherPairs): Uint8Array {
  const { pairs, kin } = made, all = new Set([pairs, ...(others?.pairs ?? [])].flatMap((p) => Object.keys(p)));
  const gids = new Map([...glyphMap(readTables(font).get("cmap")!)].map(([code, gid]) => [String.fromCodePoint(code), gid]));
  // A group is named after its letter, with a mark so the letter alone can still be meant.
  const groups = new Map<string, string[]>(), group = (c: string) => `@${c}`;
  for (const pair of all) for (const c of pair) if (!kin.has(c)) groups.set(group(c), [c]);
  for (const [c, base] of kin) groups.get(group(base))?.push(c);
  return withPairs(font, { first: groups, second: groups, regions: others?.regions, pairs: [...all].map((pair) => {
    const [a, b] = [...pair] as [string, string], alone = kin.has(a) || kin.has(b), room = pairRoom(made, {}, a, b);
    return [alone ? a : group(a), alone ? b : group(b), room, others?.pairs.map((p) => pairRoom({ pairs: p, kin }, {}, a, b) - room)] as const;
  }) }, gids);
}
