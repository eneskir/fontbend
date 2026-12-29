/**
 * As many points as an edge needs and none more: a point stays at a corner, at a furthest place, and where the edge
 * would stray without it. The same rule holds for a font's letter taken apart, a letter traced from a picture and a
 * brush's stroke.
 */
import { along, turn, type Curve } from "./fit";
import type { Segment } from "./glyf";
import { part, pointAt } from "./planar";
import type { Node } from "./shapes";
import type { Pt } from "./svg";

/** A stretch of the edge, places along it with both its ends, and the line or curve that draws it. */
export type Piece = { readonly points: readonly Pt[]; readonly curve: Curve; /** It starts at a corner, whatever its curves say. */ readonly corner?: boolean };
/** `loose`: how far the edge may stray from where it was; `size`: the letter's, against which a straight line is long; both in thousandths of an em. */
export type Room = { readonly loose: number; readonly size: number; /** How rough a traced edge is, as a pixel of the picture it came from; 0 for a drawn one. */ readonly grain?: number; /** How far the edge may stray where two points stand so close that they look like one. */ readonly tiny?: number };

/** Edges that meet at a sharper angle than this, in radians, meet at a corner, which stays. */
const KINK = 0.2;
/** A traced corner blunter than this may be a shake of the hand: it goes where the edge hardly moves without it. */
const BLUNT = 0.7;
/** A furthest place that lies less than this beyond its neighbours, in thousandths of an em, needs no point of its own. */
export const SLIGHT = 3;
/** A straight line longer than this share of the letter was drawn straight; level or upright ones are so from a shorter length on. */
const LONG = 0.22, LEVEL = 0.12;
/** Whether a line that long along that way was drawn straight. */
export const meantStraight = (long: number, way: Pt, size: number) => long > (Math.min(Math.abs(way.x), Math.abs(way.y)) < 0.03 ? LEVEL : LONG) * size;

const minus = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const whole = (p: Pt): Pt => ({ x: Math.round(p.x), y: Math.round(p.y) });
const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (p: Pt): Pt => { const n = Math.hypot(p.x, p.y) || 1; return { x: p.x / n, y: p.y / n }; };
/** The way a curve leaves its start and reaches its end. */
export const leaves = ({ from, out, in: back, to }: Curve): Pt => unit(minus(out && far(out, from) > 0 ? out : back ?? to, from));
export const arrives = ({ from, out, in: back, to }: Curve): Pt => unit(minus(to, back && far(back, to) > 0 ? back : out ?? from));

/** How far the places lie from the straight line between their ends. */
const beside = (points: readonly Pt[]) => {
  const a = points[0]!, d = points.at(-1)!, way = unit(minus(d, a)), long = far(a, d);
  return points.reduce((most, p) => {
    const t = (p.x - a.x) * way.x + (p.y - a.y) * way.y;
    return Math.max(most, Math.abs((p.x - a.x) * way.y - (p.y - a.y) * way.x), -t, t - long);
  }, 0);
};

/** How far a curve goes past both its ends in height or width: a furthest place without a point there. */
function past({ from, out, in: back, to }: Curve): number {
  if (!out || !back) return 0;
  let most = 0;
  for (const k of ["x", "y"] as const) {
    const a = from[k], b = out[k], c = back[k], d = to[k], low = Math.min(a, d), high = Math.max(a, d);
    if (Math.min(b, c) >= low && Math.max(b, c) <= high) continue;
    for (let i = 1; i < 24; i++) { const t = i / 24, u = 1 - t, v = u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; most = Math.max(most, low - v, v - high); }
  }
  return most;
}

/** The line or curve along the places that leaves and arrives in one of the given ways and strays least; null when each strays further than `loose`. */
export function single(points: readonly Pt[], outs: readonly Pt[], backs: readonly Pt[], loose: number, slight = Math.max(SLIGHT, loose)): { readonly curve: Curve; readonly off: number } | null {
  const from = points[0]!, to = points.at(-1)!, flat = beside(points);
  // A line needs no handles, so it wins where it is about as near.
  if (flat <= loose / 2) return { curve: { from, out: null, in: null, to }, off: flat };
  const inner = points.slice(1, -1);
  let best: { readonly curve: Curve; readonly off: number } | null = null;
  for (const out of outs) for (const back of backs) {
    const { curve, off } = along(inner, from, out, to, back);
    if (curve && off <= loose && off < (best?.off ?? Infinity) && past(curve) <= slight) best = { curve, off };
  }
  return best;
}

/** Level or upright ways an edge may run at a point of its own. */
const LEVELS: readonly Pt[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];

/**
 * The points where a hand would put them: one that is neither a corner nor a furthest place moves to where the edge runs
 * level or upright, if both curves beside it can follow the edge from there. Says whether any moved.
 */
function settle(pieces: Piece[], loose: number, stays: (i: number) => boolean): boolean {
  let moved = false;
  for (let i = 0; i < pieces.length; i++) {
    const h = (i + pieces.length - 1) % pieces.length, a = pieces[h]!, b = pieces[i]!, on = leaves(b.curve);
    if (stays(i) || !a.curve.out || !b.curve.out || Math.min(Math.abs(on.x), Math.abs(on.y)) < 0.02) continue;
    const places = [...a.points, ...b.points.slice(1)], first = places[0]!, last = places.at(-1)!;
    let best: { readonly one: Curve; readonly two: Curve; readonly at: number; readonly off: number } | null = null;
    for (const k of ["x", "y"] as const) for (const end of [first, last]) {
      // The far end of the straight stretch that the edge starts or ends with there.
      let at = end === first ? 0 : places.length - 1;
      const step = end === first ? 1 : -1;
      while (places[at + step] && Math.abs(places[at + step]![k] - end[k]) < 0.5) at += step;
      if (at < 2 || at > places.length - 3 || Math.min(far(places[at]!, first), far(places[at]!, last)) < 4 * SLIGHT) continue;
      const near = unit(minus(places[at + 1]!, places[at - 1]!)), way = LEVELS.find((w) => w[k] === 0 && w.x * near.x + w.y * near.y > 0.9);
      if (!way) continue;
      const one = single(places.slice(0, at + 1), [leaves(a.curve)], [way], loose), two = one && single(places.slice(at), [way], [arrives(b.curve)], loose);
      if (one && two && Math.max(one.off, two.off) < (best?.off ?? Infinity)) best = { one: one.curve, two: two.curve, at, off: Math.max(one.off, two.off) };
    }
    if (!best) continue;
    pieces[h] = { points: places.slice(0, best.at + 1), curve: best.one, ...(a.corner && { corner: true }) };
    pieces[i] = { points: places.slice(best.at), curve: best.two };
    moved = true;
  }
  // A short level or upright stretch between two rounds needs one point, in its middle, where both rounds can reach it.
  for (let i = 0; i < pieces.length && pieces.length > 3; i++) {
    const at = pieces[i]!, h = (i + pieces.length - 1) % pieces.length, j = (i + 1) % pieces.length, a = pieces[h]!, b = pieces[j]!, way = leaves(at.curve);
    if (at.curve.out || at.corner || b.corner || !a.curve.out || !b.curve.out || Math.min(Math.abs(way.x), Math.abs(way.y)) > 0.01) continue;
    if (turn(arrives(a.curve), way) > KINK || turn(way, leaves(b.curve)) > KINK) continue;
    const between = (p: Pt, q: Pt) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }), { from, to } = at.curve, middle = between(from, to);
    const first = [...a.points, between(from, middle), middle], last = [middle, between(middle, to), ...b.points];
    const one = single(first, [leaves(a.curve)], [way], loose), two = one && single(last, [way], [arrives(b.curve)], loose);
    if (!one?.curve.out || !two?.curve.out) continue;
    pieces[h] = { points: first, curve: one.curve, ...(a.corner && { corner: true }) };
    pieces[j] = { points: last, curve: two.curve };
    pieces.splice(i, 1);
    moved = true;
    i = -1;
  }
  return moved;
}

/** The closed edge with every point taken out that it can do without, the one whose loss shows least first. */
export function fewest(pieces: readonly Piece[], { loose, size, grain = 0, tiny = 0 }: Room): Piece[] {
  const slight = Math.max(SLIGHT, loose), still = Math.max(loose / 6, 0.55 * grain);
  const now = [...pieces], next = (i: number) => (i + 1) % now.length, before = (i: number) => (i + now.length - 1) % now.length;
  const turnAt = (i: number) => turn(arrives(now[before(i)]!.curve), leaves(now[i]!.curve));
  // A traced edge's corners are known by its places; a turn between two of its curves is only how they were drawn.
  const isCorner = (i: number) => now[i]!.corner || (!grain && turnAt(i) > KINK);
  /** Whether the edge reaches further at piece `i`'s start than anywhere on both sides of it. */
  const isFurthest = (i: number) => {
    const at = now[i]!.points[0]!, sides = [now[before(i)]!.points, now[i]!.points];
    return (["x", "y"] as const).some((k) => [1, -1].some((s) => sides.every((points) => Math.max(...points.map((p) => s * (at[k] - p[k]))) > slight && points.every((p) => s * (at[k] - p[k]) >= -0.5))));
  };
  // A long straight line that goes on in a round one was drawn straight; bent along with it, it would bulge.
  const isLine = ({ points, curve }: Piece) => !curve.out && meantStraight(far(curve.from, curve.to), leaves(curve), size) && beside(points) < still;
  /** The ways an edge may leave a corner: as it does now, and as longer stretches of it say. */
  const ways = (own: Pt, points: readonly Pt[]) => {
    const long = far(points[0]!, points.at(-1)!), out = [own];
    for (const share of [0.12, 0.25]) { const p = points.find((q) => far(q, points[0]!) >= share * long); if (p) out.push(unit(minus(p, points[0]!))); }
    return out;
  };
  type Join = { readonly piece: Piece; readonly off: number } | null;
  /** Pieces `i` and the one after it as one. */
  const join = (i: number): Join => {
    const j = next(i), a = now[i]!, b = now[j]!;
    const shaken = !!b.corner && turnAt(j) < BLUNT;
    if (now.length < 3 || (isCorner(j) && !shaken) || isFurthest(j)) return null;
    const points = [...a.points, ...b.points.slice(1)], bent = !!a.curve.out || !!b.curve.out;
    const outs = isCorner(i) ? ways(leaves(a.curve), points) : [leaves(a.curve)];
    const backs = isCorner(next(j)) ? ways(minus({ x: 0, y: 0 }, arrives(b.curve)), [...points].reverse()).map((p) => ({ x: -p.x, y: -p.y })) : [arrives(b.curve)];
    const one = single(points, outs, backs, bent && (isLine(a) || isLine(b)) ? loose / (grain ? 5 : 3) : shaken ? loose / 2 : loose);
    return one && { piece: { points, curve: one.curve, ...(a.corner && { corner: true }) }, off: one.off };
  };
  const thin = () => {
    const joins: Join[] = now.map((_, i) => join(i));
    for (;;) {
      let best = -1;
      joins.forEach((one, i) => { if (one && (best < 0 || one.off < joins[best]!.off)) best = i; });
      if (best < 0) return;
      const gone = next(best);
      now[best] = joins[best]!.piece;
      now.splice(gone, 1);
      joins.splice(gone, 1);
      const at = gone < best ? best - 1 : best;
      // The pieces on both sides of the new one may join otherwise now.
      for (const i of new Set([before(before(at)), before(at), at, next(at)])) joins[i] = join(i);
    }
  };
  thin();
  // A point in its better place may leave one beside it with nothing to hold.
  if (settle(now, loose, (i) => isCorner(i) || isFurthest(i))) thin();
  if (tiny) paired(now, tiny, [...pieces.flatMap((p) => p.points), pieces[0]!.points[0]!]);
  return now;
}

/** A stretch shorter than this, in thousandths of an em, is too small to be seen as a side of its own. */
const TINY = 45;

/** Where the straight way on from `a` meets the straight way back from `b`; null when it lies behind either. */
function meeting(a: Curve, b: Curve): Pt | null {
  const p = a.to, u = arrives(a), q = b.from, v = leaves(b), across = u.x * v.y - u.y * v.x;
  if (Math.abs(across) < 0.05) return null;
  const t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / across, w = ((q.x - p.x) * u.y - (q.y - p.y) * u.x) / across;
  return t >= -0.01 && w <= 0.01 ? { x: p.x + u.x * t, y: p.y + u.y * t } : null;
}

/** Places along a curve, its ends among them. */
const places = ({ from, out, in: back, to }: Curve): Pt[] => Array.from({ length: 33 }, (_, i) => {
  const t = i / 32, u = 1 - t, b = out ?? from, c = back ?? to, at = (k: "x" | "y") => out || back ? u * u * u * from[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * to[k] : from[k] * u + to[k] * t;
  return { x: at("x"), y: at("y") };
});

/** The curve as it ends up, on whole units. */
const set = ({ from, out, in: back, to }: Curve): Curve => ({ from: whole(from), out: out && whole(out), in: back && whole(back), to: whole(to) });

/** How far a place lies from the nearest stretch between the places. */
const near = (q: Pt, points: readonly Pt[]) => Math.min(...points.slice(1).map((b, i) => {
  const a = points[i]!, way = minus(b, a), long = way.x ** 2 + way.y ** 2, k = long ? Math.max(0, Math.min(1, ((q.x - a.x) * way.x + (q.y - a.y) * way.y) / long)) : 0;
  return far(q, { x: a.x + k * way.x, y: a.y + k * way.y });
}));

/**
 * Two points that stand so close that they look like one become one where the edge moves by `loose` or less: a corner
 * a little rounded or cut, a short straight stretch before a curve or between two rounds.
 */
function paired(now: Piece[], loose: number, old: readonly Pt[]): void {
  for (let i = 0; i < now.length && now.length > 3; i++) {
    const h = (i + now.length - 1) % now.length, j = (i + 1) % now.length, a = now[h]!, at = now[i]!, b = now[j]!;
    if (far(at.curve.from, at.curve.to) > TINY) continue;
    type Way = { readonly set: readonly (readonly [number, Piece])[]; readonly off: number };
    const ways: Way[] = [];
    const first = a.corner ? { corner: true as const } : {}, own = at.corner ? { corner: true as const } : {};
    const x = meeting(a.curve, b.curve);
    if (x) {
      const off = near(x, at.points), before = [...a.points, x], after = [x, ...b.points];
      const one = single(before, [leaves(a.curve)], [arrives(a.curve)], loose), two = single(after, [leaves(b.curve)], [arrives(b.curve)], loose);
      if (off <= loose && one && two) ways.push({ off: Math.max(off, one.off, two.off), set: [[h, { points: before, curve: one.curve, ...first }], [j, { points: after, curve: two.curve }]] });
    }
    // Drawn on into the curve after it or before it, from the corner at its other end.
    if (!at.curve.out && b.curve.out && turn(arrives(at.curve), leaves(b.curve)) < BLUNT) {
      const points = [...at.points, ...b.points.slice(1)], one = single(points, slopes(points), [arrives(b.curve)], loose);
      if (one) ways.push({ off: one.off, set: [[j, { points, curve: one.curve, ...own }]] });
    }
    if (!at.curve.out && a.curve.out && turn(arrives(a.curve), leaves(at.curve)) < BLUNT) {
      const points = [...a.points, ...at.points.slice(1)], one = single(points, [leaves(a.curve)], slopes([...points].reverse()).map((p) => ({ x: -p.x, y: -p.y })), loose);
      if (one) ways.push({ off: one.off, set: [[h, { points, curve: one.curve, ...first }]] });
    }
    // One point in the middle of a level or upright stretch between two rounds.
    const way = leaves(at.curve);
    if (!at.curve.out && a.curve.out && b.curve.out && Math.min(Math.abs(way.x), Math.abs(way.y)) < 0.01 && turn(arrives(a.curve), way) < KINK && turn(way, leaves(b.curve)) < KINK) {
      for (const share of [0.5, 0.3, 0.7]) {
        const { from, to } = at.curve, middle = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
        const before = [...a.points, middle], after = [middle, ...b.points], one = single(before, [leaves(a.curve)], [way], loose), two = one && single(after, [way], [arrives(b.curve)], loose);
        if (one?.curve.out && two?.curve.out) ways.push({ off: Math.max(one.off, two.off), set: [[h, { points: before, curve: one.curve, ...first }], [j, { points: after, curve: two.curve }]] });
      }
    }
    // Several such steps in a row must not add up: each is measured against the edge as it came.
    const best = ways.sort((p, q) => p.off - q.off).find((way) => way.set.every(([, { points, curve }]) => {
      const line = places(set(curve));
      return line.every((p) => near(p, old) <= loose) && points.every((p) => near(p, line) <= loose);
    }));
    if (!best) continue;
    for (const [k, piece] of best.set) now[k] = piece;
    now.splice(i, 1);
    i = -1;
  }
}

/** The ways an edge may leave its start, as shorter and longer stretches of it say. */
const slopes = (points: readonly Pt[]): Pt[] => {
  const long = far(points[0]!, points.at(-1)!);
  return [0.12, 0.18, 0.25, 0.32, 0.4, 0.5].flatMap((share) => { const p = points.find((q) => far(q, points[0]!) >= share * long); return p ? [unit(minus(p, points[0]!))] : []; });
};

/** The curves of a closed edge as a shape's points, on whole units; handles that meet at less than `bend` radians run through their point in one line. */
export function nodesOn(curves: readonly Curve[], bend: number): Node[] {
  return curves.map(({ from, out, to }, i): Node => {
    const before = curves.at(i - 1)!, a = before.in ?? before.from, b = out ?? to, at = whole(from);
    const smooth = (before.in || out) && turn(minus(from, a), minus(b, from)) < bend;
    // A handle a unit or less off level or upright is meant level or upright.
    const along = (p: Pt): Pt => { const h = whole(p), x = Math.abs(h.x - at.x), y = Math.abs(h.y - at.y); return !smooth ? h : y <= 1 && x > 8 ? { x: h.x, y: at.y } : x <= 1 && y > 8 ? { x: at.x, y: h.y } : h; };
    return { ...at, ...(before.in && { in: along(before.in) }), ...(out && { out: along(out) }), ...(smooth && { smooth: true }) };
  });
}

/** How far a font's letter may stray from its edge when it is taken apart, in thousandths of an em. Nearer costs points that show nowhere; further saves few more. */
const FONT = 1.5;
/** The same where two points stand so close that they look like one. */
const SEEN = 2;

/** The segment in parts that each only rise or fall, and only go left or right. */
function parted(s: Segment): Segment[] {
  if (s.cx === null || s.cy === null) return [s];
  const turns = ([[s.x0, s.cx, s.x1], [s.y0, s.cy, s.y1]] as const).flatMap(([a, c, d]) => {
    const t = (a - c) / (a - 2 * c + d);
    return t > 0.02 && t < 0.98 ? [t] : [];
  });
  const at = [0, ...turns.sort((a, b) => a - b), 1];
  return at.slice(1).map((t, i) => part(s, at[i]!, t));
}

/** The closed contour of a font's letter, each of its segments a piece, and its size. */
export function parts(contour: readonly Segment[]): { readonly pieces: Piece[]; readonly size: number } {
  const xs = contour.flatMap((s) => [s.x0, s.x1]), ys = contour.flatMap((s) => [s.y0, s.y1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // Lines that go on the same way are one.
  const runs: Segment[] = [];
  for (const s of contour) {
    const p = runs.at(-1), x = p ? p.x1 - p.x0 : 0, y = p ? p.y1 - p.y0 : 0, u = s.x1 - s.x0, v = s.y1 - s.y0;
    if (p && p.cx === null && s.cx === null && x * v === y * u && x * u + y * v > 0) runs[runs.length - 1] = { ...p, x1: s.x1, y1: s.y1 };
    else runs.push(s);
  }
  const pieces = runs.flatMap(parted).map((s): Piece => {
    const from = { x: s.x0, y: s.y0 }, to = { x: s.x1, y: s.y1 }, third = (c: number, p: number) => p + (2 / 3) * (c - p);
    const curve = s.cx === null || s.cy === null ? { from, out: null, in: null, to } : { from, out: { x: third(s.cx, s.x0), y: third(s.cy, s.y0) }, in: { x: third(s.cx, s.x1), y: third(s.cy, s.y1) }, to };
    return { curve, points: [from, ...[1, 2, 3, 4, 5].map((k) => pointAt(s, k / 6)), to] };
  });
  return { pieces, size };
}

/** How many points draw the contour without its edge moving by anything that shows: two that stand near each other on purpose, as in letters with small round corners, both count. */
export const needed = (contour: readonly Segment[]): number => { const { pieces, size } = parts(contour); return fewest(pieces, { loose: UNSEEN, size }).length; };
/** In thousandths of an em. */
const UNSEEN = 0.7;

/** The closed contour of a font's letter as lines and as few cubic curves as its form needs. */
export const fewer = (contour: readonly Segment[]): Curve[] => { const { pieces, size } = parts(contour); return fewest(pieces, { loose: FONT, size, tiny: SEEN }).map((p) => p.curve); };
