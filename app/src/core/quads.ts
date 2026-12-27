/**
 * Curves drawn with two handles as the quadratic ones TrueType has. The pieces of one curve share their joins: each
 * goes over into the next halfway between their two handles, so the edge never kinks there, and a font need not even
 * write that point.
 */
import type { Point } from "./glyf";

type Pt = { x: number; y: number };
export type Cubic = readonly [Pt, Pt, Pt, Pt];

const mix = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const same = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
export const middle = (a: Pt, b: Pt): Pt => mix(a, b, 0.5);

/** The part of a cubic from `a` to `b` of its way; backwards when `b` comes first. */
export function part([p0, p1, p2, p3]: Cubic, a: number, b: number): Cubic {
  const blossom = (r: number, s: number, t: number) => { const q0 = mix(p0, p1, r), q1 = mix(p1, p2, r), q2 = mix(p2, p3, r); return mix(mix(q0, q1, s), mix(q1, q2, s), t); };
  return [blossom(a, a, a), blossom(a, a, b), blossom(a, b, b), blossom(b, b, b)];
}

/** Where the lines through the two handles meet ahead of both ends; null where they do not. */
function meeting([a, b, c, d]: Cubic): Pt | null {
  const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - d.x, y: c.y - d.y }, cross = u.x * v.y - u.y * v.x;
  if (Math.abs(cross) < 1e-6) return null;
  const s = ((d.x - a.x) * v.y - (d.y - a.y) * v.x) / cross, t = ((d.x - a.x) * u.y - (d.y - a.y) * u.x) / cross;
  return s > 0 && t > 0 ? { x: a.x + u.x * s, y: a.y + u.y * s } : null;
}

/** The handles of the `count` quadratic pieces that draw the cubic: the first on the line it leaves along, the last on the one it arrives by. */
export function handles(cubic: Cubic, count: number): Pt[] {
  const [p0, p1, p2, p3] = cubic, between = ([a, b, c, d]: Cubic) => ({ x: (3 * (b.x + c.x) - a.x - d.x) / 4, y: (3 * (b.y + c.y) - a.y - d.y) / 4 });
  if (count === 1) return [meeting(cubic) ?? between(cubic)];
  return Array.from({ length: count }, (_, i) => {
    const [a, b, c, d] = part(cubic, i / count, (i + 1) / count);
    // A curve without a handle at one end has no line there to keep to.
    if ((i === 0 && same(p0, p1)) || (i === count - 1 && same(p2, p3))) return between([a, b, c, d]);
    return mix(mix(a, b, 1.5), mix(d, c, 1.5), i / (count - 1));
  });
}

/** Whether the pieces with these handles stray further than `most` to the side of the cubic; a place that only comes sooner or later on the same edge is no stray. */
function strays(cubic: Cubic, hs: readonly Pt[], most: number): boolean {
  return hs.some((h, i) => {
    const [a, b, c, d] = part(cubic, i / hs.length, (i + 1) / hs.length), from = i ? middle(hs[i - 1]!, h) : a, to = i < hs.length - 1 ? middle(h, hs[i + 1]!) : d;
    // Both as cubics, so their difference is one too.
    const off = [{ x: from.x - a.x, y: from.y - a.y }, { x: mix(from, h, 2 / 3).x - b.x, y: mix(from, h, 2 / 3).y - b.y }, { x: mix(to, h, 2 / 3).x - c.x, y: mix(to, h, 2 / 3).y - c.y }, { x: to.x - d.x, y: to.y - d.y }] as const;
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, u = 1 - t, p = part(off, t, t)[0], ahead = (m: "x" | "y") => u * u * (b[m] - a[m]) + 2 * u * t * (c[m] - b[m]) + t * t * (d[m] - c[m]);
      const x = ahead("x"), y = ahead("y"), long = Math.hypot(x, y);
      if ((long > 1e-6 ? Math.abs(p.x * y - p.y * x) / long : Math.hypot(p.x, p.y)) > most) return true;
    }
    return false;
  });
}

const MOST = 32;
/** The fewest pieces that draw every one of these cubics within `tolerance`. */
export function piecesFor(cubics: readonly Cubic[], tolerance: number): number {
  let count = 1;
  while (count < MOST && cubics.some((c) => strays(c, handles(c, count), tolerance))) count++;
  return count;
}

/** How far a point may lie from the middle of the two handles beside it, on either axis, and still be that middle: half a unit for its own rounding, half for theirs. */
const ROUNDED = 1;

type Edges<P extends Pt> = { readonly on: readonly boolean[]; readonly ends: readonly number[]; readonly at: readonly (readonly P[])[] };

/**
 * A letter's points at one weight or several (`at`, the same points in each) without the kinks that rounding to whole
 * units leaves. A point in the middle of the handles beside it goes: TrueType goes through that middle by itself. One
 * elsewhere between them moves to the whole unit next to the line they make. A point on a straight edge goes too.
 * `unit`: how many of the font's units the rounding was to; `loose`: how far off a middle may be at the weights after
 * the first, whose points were moved one by one.
 */
export function withoutKinks<P extends Pt>({ on, ends, at }: Edges<P>, unit = 1, loose = ROUNDED * unit): Edges<P> {
  const keep: number[] = [], ending: number[] = [], places = at.map((ps) => [...ps]);
  let start = 0;
  for (const end of ends) {
    const beside = (i: number) => [i === start ? end : i - 1, i === end ? start : i + 1] as const, curved = (i: number) => on[i] && beside(i).every((k) => !on[k]);
    const middles = (i: number) => {
      const [a, b] = beside(i);
      return curved(i) && at.every((ps, w) => { const m = middle(ps[a]!, ps[b]!), slack = w ? loose : ROUNDED * unit; return Math.abs(ps[i]!.x - m.x) <= slack && Math.abs(ps[i]!.y - m.y) <= slack; })
        && at.some((ps) => aside(ps[i]!, ps[a]!, ps[b]!) !== 0);
    };
    const stay = straight(Array.from({ length: end - start + 1 }, (_, i) => start + i).filter((i) => !middles(i)), on, at, unit), first = stay.findIndex((i) => on[i]);
    for (const i of stay) if (curved(i)) { const [a, b] = beside(i); for (const ps of places) ps[i] = onLine(ps[i]!, ps[a]!, ps[b]!, unit); }
    // A contour starts at a point it goes through: one of these is left of any that has a corner or a straight side.
    keep.push(...(first < 0 ? [start, ...stay.filter((i) => i !== start)] : [...stay.slice(first), ...stay.slice(0, first)]));
    ending.push(keep.length - 1);
    start = end + 1;
  }
  return { on: keep.map((i) => on[i]!), ends: ending, at: places.map((ps) => keep.map((i) => ps[i]!)) };
}

/** How far a point may lie from the straight edge that is left without it: what rounding to whole units leaves of a point between two others. */
const BESIDE = 1;

/**
 * The points without those that lie on a straight edge at every weight, where shapes that were joined met. The one
 * nearest its line goes first, and every point that went stays within reach of the edge that is left.
 */
function straight(points: readonly number[], on: readonly boolean[], at: readonly (readonly Pt[])[], unit: number): number[] {
  const left = points.map((i) => ({ i, gone: [] as number[] }));
  /** How far the points that would then be gone lie from the edge without this one; Infinity where it has to stay. */
  const without = (k: number) => {
    const n = left.length, before = left[(k + n - 1) % n]!, here = left[k]!, after = left[(k + 1) % n]!;
    if (n < 4 || !on[before.i] || !on[here.i] || !on[after.i]) return Infinity;
    return Math.max(...at.flatMap((ps) => [...before.gone, here.i, ...here.gone].map((i) => off(ps[i]!, ps[before.i]!, ps[after.i]!))));
  };
  for (;;) {
    let best = -1, least = BESIDE * unit;
    left.forEach((_, k) => { const far = without(k); if (far < least) { best = k; least = far; } });
    if (best < 0) return left.map(({ i }) => i);
    const [went] = left.splice(best, 1), before = left[(best + left.length - 1) % left.length]!;
    before.gone.push(went!.i, ...went!.gone);
  }
}

/** How far `p` lies from the straight edge between `a` and `b`. */
const off = (p: Pt, a: Pt, b: Pt) => {
  const x = b.x - a.x, y = b.y - a.y, t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)));
  return Math.hypot(a.x + x * t - p.x, a.y + y * t - p.y);
};

/** How far `p` lies to the side of the line from `a` to `b`. */
const aside = (p: Pt, a: Pt, b: Pt) => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);

/** A point that rounding moved off the line between its handles, on the whole unit beside it that lies nearest that line; one at a corner, or level or upright with a handle, as it is. */
function onLine<P extends Pt>(p: P, a: Pt, b: Pt, unit: number): P {
  const between = (p.x - a.x) * (b.x - p.x) > 0 && (p.y - a.y) * (b.y - p.y) > 0;
  if (!between || aside(p, a, b) > unit) return p;
  const near = [-unit, 0, unit].flatMap((dx) => [-unit, 0, unit].map((dy) => ({ ...p, x: p.x + dx, y: p.y + dy }))).filter((q) => (q.x - a.x) * (b.x - q.x) > 0 && (q.y - a.y) * (b.y - q.y) > 0);
  const far = (q: Pt) => aside(q, a, b) + 0.05 * Math.hypot(q.x - p.x, q.y - p.y);
  return near.reduce((best, q) => (far(q) < far(best) - 1e-9 ? q : best), p);
}

/** One glyph's points without its kinks. */
export function smooth(points: readonly Point[], ends: readonly number[], unit = 1): { points: Point[]; ends: number[] } {
  const edge = withoutKinks({ on: points.map((p) => p.on), ends, at: [points] }, unit);
  return { points: [...edge.at[0]!], ends: [...edge.ends] };
}
