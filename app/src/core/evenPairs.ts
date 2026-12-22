/**
 * Pair spacing worked out from the letters' own edges. The room between two letters is measured in level bands over
 * the height they share; where it is well over the room between two straight stems (A beside V, T over o) the pair
 * moves closer, but never so close that the ink comes nearer than two round letters do.
 */
import type { Drawings } from "./draw";
import type { Kerns } from "./kern";
import { kitDrawings, kitText, type Kit } from "./kit";
import type { Outline } from "./svg";

const BAND = 20, LOW = -240, BANDS = 60;
/** Shares of the room between two stems: how far in the eye still reads the gap, how near ink may come when a pair closes up, and how near is touching. */
const DEEP = 2.5, CLOSEST = 0.68, TOUCHING = 0.12;
/** How much of the spare room a pair gives up, and the most, as a share of the room between two stems: a point stays clear of the P before it. */
const SHARE = 0.75, MOST = 0.6;
/** Numbers keep their figures and points evenly apart. */
const NUMBER = /^[0-9.,:]{2}$/;
/** A move smaller than this is not seen. */
const SEEN = 8;

type Edges = { readonly left: Float64Array; readonly right: Float64Array; readonly from: number; readonly to: number };

/** The empty room at each side of the letter in every band, Infinity where it has no ink. */
function edges({ d, advance }: Outline): Edges {
  const min = new Float64Array(BANDS).fill(Infinity), max = new Float64Array(BANDS).fill(-Infinity);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const a = (Math.min(y0, y1) - LOW) / BAND, b = (Math.max(y0, y1) - LOW) / BAND;
    // An edge that only touches the next band's start does not count as ink in it.
    for (let i = Math.max(0, Math.floor(a)); i < Math.min(BANDS, Math.max(Math.ceil(b), Math.floor(a) + 1)); i++) {
      const at = (y: number) => (y1 === y0 ? x0 : x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      const low = LOW + Math.max(a, i) * BAND, high = LOW + Math.min(b, i + 1) * BAND, ends = y1 === y0 ? [x0, x1] : [at(low), at(high)];
      min[i] = Math.min(min[i]!, ...ends);
      max[i] = Math.max(max[i]!, ...ends);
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
  return { left: min, right: max.map((m) => advance - m), from: inked[0] ?? 0, to: inked.at(-1) ?? -1 };
}

/** The pairs of `letters` that need to move, and by how much. `stem`: a letter with a straight stem at both sides, whose room beside itself is the measure. */
export function evenPairs(letters: Readonly<Record<string, Outline>>, stem = "H"): Kerns {
  const measure = letters[stem];
  if (!measure) return {};
  const all = Object.entries(letters).filter(([, o]) => o.d).map(([c, o]) => [c, edges(o)] as const);
  const own = edges(measure), usual = Math.min(...own.left) + Math.min(...own.right);
  const deep = usual * DEEP, out: Record<string, number> = {};
  for (const [a, A] of all) for (const [b, B] of all) {
    if (NUMBER.test(a + b)) continue;
    const from = Math.max(A.from, B.from), to = Math.min(A.to, B.to);
    let nearest = Infinity;
    // Ink a band above or below is near too, so a corner does not run into a slope.
    for (let i = A.from; i <= A.to; i++) for (let j = Math.max(B.from, i - 2); j <= Math.min(B.to, i + 2); j++) nearest = Math.min(nearest, A.right[i]! + B.left[j]!);
    let sum = 0, bands = 0;
    for (let i = from; i <= to; i++) { sum += Math.min(deep, A.right[i]! + B.left[i]!); bands++; }
    const room = bands ? sum / bands : deep, closer = Math.max(0, room - usual * 1.15) * SHARE;
    const move = Math.round(nearest < usual * TOUCHING ? usual * TOUCHING * 2 - nearest : -Math.min(usual * MOST, closer, Math.max(0, nearest - usual * CLOSEST)));
    if (nearest !== Infinity && Math.abs(move) >= SEEN) out[a + b] = move;
  }
  return out;
}

let last: { readonly kit: string; readonly own: Drawings; readonly pairs: Kerns } | null = null;
/** The pairs of an alphabet made from numbers, the letters drawn by hand among them; the last answer is kept. */
export function kitPairs(kit: Kit, own: Drawings): Kerns {
  const key = kitText(kit);
  if (last?.kit !== key || last.own !== own) last = { kit: key, own, pairs: evenPairs({ ...kitDrawings(kit, own), ...own }) };
  return last.pairs;
}

/** Both lists of pairs as one, a pair in both moved by the sum. */
export const addPairs = (a: Kerns, b: Kerns): Kerns => ({ ...a, ...Object.fromEntries(Object.entries(b).map(([pair, room]) => [pair, room + (a[pair] ?? 0)])) });
