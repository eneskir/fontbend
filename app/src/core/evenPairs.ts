/**
 * Pair spacing worked out from the letters' own edges. The room between two letters is measured in level bands over
 * the height they share; where it is well over the room between two straight stems (A beside V, T over o) the pair
 * moves closer, but never so close that the ink comes nearer than two round letters do.
 */
import { glyphMap } from "./cmap";
import type { Drawings } from "./draw";
import type { Kerns } from "./kern";
import { kitDrawings, kitKin, kitText, type Kit } from "./kit";
import { withPairs } from "./pairGroups";
import type { Moves } from "./seed";
import { readTables } from "./sfnt";
import type { Outline } from "./svg";

const BAND = 20, LOW = -240, BANDS = 60;
/** Shares of the room between two stems: how far in the eye still reads the gap, how near ink may come when a pair closes up, and how near is touching. */
const DEEP = 2.5, CLOSEST = 0.68, TOUCHING = 0.12;
/** How much of the spare room a pair gives up, and the most, as a share of the room between two stems: a point stays clear of the P before it. */
const SHARE = 0.75, MOST = 0.6;
/** Numbers keep their figures and points evenly apart. */
const NUMBER = /^[0-9.,:]{2}$/;
/** Sums, raised figures and the like stand evenly in any text. */
const PAIRED = /^(?![ªº])[\p{L}0-9.,:;!?'"‘’“”‚„‹›«»()&…·–—-]$/u;
/** How near an accent may come to the letter beside it, as a share of the room between two stems. */
const CLEAR = 0.4;
/** A move smaller than this is not seen. */
const SEEN = 8;

/** `near`: the least room at the left within two bands, so a corner does not run into a slope just above or below it. */
type Edges = { readonly left: Float64Array; readonly right: Float64Array; readonly near: Float64Array; readonly from: number; readonly to: number };

/** The empty room at each side of the letter in every band, Infinity where it has no ink. */
function edges({ d, advance }: Outline): Edges {
  const min = new Float64Array(BANDS).fill(Infinity), max = new Float64Array(BANDS).fill(-Infinity);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = (Math.min(y0, y1) - LOW) / BAND, b = (Math.max(y0, y1) - LOW) / BAND;
    // An edge that only touches the next band's start does not count as ink in it.
    for (let i = Math.max(0, Math.floor(a)); i < Math.min(BANDS, Math.max(Math.ceil(b), Math.floor(a) + 1)); i++) {
      let one = x0, two = x1;
      if (y1 !== y0) {
        const slope = (x1 - x0) / (y1 - y0);
        one = x0 + (LOW + Math.max(a, i) * BAND - y0) * slope;
        two = x0 + (LOW + Math.min(b, i + 1) * BAND - y0) * slope;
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

/** Accented letter → the letter whose pairs it shares. */
export type Kin = ReadonlyMap<string, string>;

/**
 * The pairs of `letters` that need to move, and by how much. `stem`: a letter with a straight stem at both sides, whose
 * room beside itself is the measure. A letter in `kin` shares its base's pairs, and is in the answer only where its
 * accent would run into the letter beside it.
 */
export function evenPairs(letters: Readonly<Record<string, Outline>>, kin: Kin = new Map(), stem = "H"): Kerns {
  const measure = letters[stem];
  if (!measure) return {};
  const sides = Object.entries(letters).filter(([c, o]) => o.d && PAIRED.test(c)).map(([c, o]) => [c, edges(o)] as const);
  const all = sides.filter(([c]) => !kin.has(c)), edge = new Map(sides);
  const own = edges(measure), usual = Math.min(...own.left) + Math.min(...own.right);
  const deep = usual * DEEP, out: Record<string, number> = {};
  for (const [a, A] of all) for (const [b, B] of all) {
    if (NUMBER.test(a + b)) continue;
    const from = Math.max(A.from, B.from), to = Math.min(A.to, B.to);
    let nearest = Infinity;
    for (let i = A.from; i <= A.to; i++) { const room = A.right[i]! + B.near[i]!; if (room < nearest) nearest = room; }
    let sum = 0, bands = 0;
    for (let i = from; i <= to; i++) { sum += Math.min(deep, A.right[i]! + B.left[i]!); bands++; }
    const room = bands ? sum / bands : deep, closer = Math.max(0, room - usual * 1.15) * SHARE;
    const move = Math.round(nearest < usual * TOUCHING ? usual * TOUCHING * 2 - nearest : -Math.min(usual * MOST, closer, Math.max(0, nearest - usual * CLOSEST)));
    if (nearest !== Infinity && Math.abs(move) >= SEEN) out[a + b] = move;
  }
  for (const [c, base] of kin) {
    const C = edge.get(c), under = edge.get(base);
    if (!C || !under) continue;
    // Only the accent is looked at: the ink above and below the letter's own.
    const bands = [...C.left.keys()].filter((i) => C.left[i] !== Infinity && (i < under.from || i > under.to));
    for (const [x, X] of all) {
      let before = Infinity, after = Infinity;
      for (const i of bands) for (let j = Math.max(X.from, i - 2); j <= Math.min(X.to, i + 2); j++) {
        before = Math.min(before, X.right[j]! + C.left[i]!);
        after = Math.min(after, C.right[i]! + X.left[j]!);
      }
      for (const [pair, shared, near] of [[x + c, x + base, before], [c + x, base + x, after]] as const) {
        const move = Math.round(usual * CLEAR - near);
        if (move - (out[shared] ?? 0) >= SEEN) out[pair] = move;
      }
    }
  }
  return out;
}

/** An alphabet's pairs, and the letters that share another's. */
export type KitPairs = { readonly pairs: Kerns; readonly kin: Kin };

let last: { readonly kit: string; readonly own: Drawings; readonly made: KitPairs } | null = null;
/** The pairs of an alphabet made from numbers, the letters drawn by hand among them; the last answer is kept. `letters`: its drawings, where they are at hand. */
export function kitPairs(kit: Kit, own: Drawings, letters?: Drawings): KitPairs {
  const key = kitText(kit);
  if (last?.kit !== key || last.own !== own) {
    const kin = kitKin(own);
    last = { kit: key, own, made: { kin, pairs: evenPairs(letters ?? { ...kitDrawings(kit, own), ...own }, kin) } };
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
