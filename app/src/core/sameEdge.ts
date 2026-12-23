/**
 * An alphabet's letters at several weights with the same points, so one variable font can run between them. Each
 * weight's ink is joined as for a font of its own (core/shapes), then every piece of its edge is traced back to the
 * side of the shape it lies on. Sides come in the same order at every weight; one that another stroke hides at some
 * weight is there a point where its neighbours meet.
 */
import type { Segment } from "./glyf";
import { inkOf, type Drawn, type Shape } from "./shapes";
import type { Pt } from "./svg";

/** A letter's edge as a TrueType glyph's points: `on` and `ends` are every weight's, `at` holds each weight's places. */
export type Weights = { readonly on: readonly boolean[]; readonly ends: readonly number[]; readonly at: readonly (readonly Pt[])[]; readonly advances: readonly number[] };

/** A side of a shape; `along`: places on its curve, from which the search for the nearest one starts. */
type Side = { readonly id: number; readonly curve: boolean; readonly p: readonly [Pt, Pt, Pt, Pt]; readonly box: readonly [number, number, number, number]; readonly along: readonly Pt[] };
const ALONG = 24;
/** A stretch of a side that is part of the edge: from `a` to `b` of its way, and the places it starts and ends at. */
type Stretch = { readonly side: Side; readonly a: number; readonly b: number; readonly from: Pt; readonly to: Pt };

/** How far a joined edge may lie from the side it came from: curves are drawn as quadratics before they are joined. */
const NEAR = 0.7;
/** The finest a curve is drawn, in thousandths of an em. */
const TOLERANCE = 0.3;

const sidesOf = (shapes: readonly Shape[]): Side[] => shapes.flatMap((s, i) => s.nodes.map((a, k): Side => {
  const b = s.nodes[(k + 1) % s.nodes.length]!;
  const p: Side["p"] = [a, a.out ?? a, b.in ?? b, b], curve = !!(a.out || b.in), xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  return { id: i * 1000 + k, curve, p, box: [Math.min(...xs) - NEAR, Math.max(...xs) + NEAR, Math.min(...ys) - NEAR, Math.max(...ys) + NEAR], along: curve ? Array.from({ length: ALONG + 1 }, (_, t) => part(p, t / ALONG, t / ALONG)[0]) : [] };
}));

const mix = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
/** The part of a cubic from `a` to `b` of its way; backwards when `b` comes first. */
function part([p0, p1, p2, p3]: Side["p"], a: number, b: number): Side["p"] {
  const blossom = (r: number, s: number, t: number) => { const q0 = mix(p0, p1, r), q1 = mix(p1, p2, r), q2 = mix(p2, p3, r); return mix(mix(q0, q1, s), mix(q1, q2, s), t); };
  return [blossom(a, a, a), blossom(a, a, b), blossom(a, b, b), blossom(b, b, b)];
}
const place = ({ curve, p: [a, b, c, d] }: Side, t: number): Pt => {
  const u = 1 - t, q = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const;
  return curve ? { x: q[0] * a.x + q[1] * b.x + q[2] * c.x + q[3] * d.x, y: q[0] * a.y + q[1] * b.y + q[2] * c.y + q[3] * d.y } : mix(a, d, t);
};

/** Where on the side `p` lies nearest, and how far from it. */
function nearest(side: Side, p: Pt): { t: number; far: number } {
  const [a, , , b] = side.p, far = (t: number) => { const q = place(side, t); return Math.hypot(q.x - p.x, q.y - p.y); };
  if (!side.curve) { const x = b.x - a.x, y = b.y - a.y, len = x * x + y * y, t = len ? Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / len)) : 0; return { t, far: far(t) }; }
  let best = 0, least = Infinity;
  side.along.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < least) { best = i / ALONG; least = d; } });
  for (let step = 0.5 / ALONG; step > 1e-5; step /= 2) for (const t of [best - step, best + step]) if (t >= 0 && t <= 1) { const d = far(t); if (d < least) { best = t; least = d; } }
  return { t: best, far: least };
}

/** The side a piece of the edge lies on; the side before it when both do, else the one drawn last. */
function sideOf(s: Segment, sides: readonly Side[], before: Side | null): Stretch | null {
  const from = { x: s.x0, y: s.y0 }, to = { x: s.x1, y: s.y1 }, mid = s.cx === null ? mix(from, to, 0.5) : mix(mix(from, { x: s.cx, y: s.cy! }, 0.5), mix({ x: s.cx, y: s.cy! }, to, 0.5), 0.5);
  let found: Stretch | null = null;
  for (const side of sides) {
    const [l, r, b0, t0] = side.box;
    if (mid.x < l || mid.x > r || mid.y < b0 || mid.y > t0) continue;
    if (nearest(side, mid).far > NEAR) continue;
    const a = nearest(side, from), b = nearest(side, to);
    if (a.far > NEAR || b.far > NEAR || a.t === b.t) continue;
    found = { side, a: a.t, b: b.t, from, to };
    if (side.id === before?.id) break;
  }
  return found;
}

/** The edge as stretches of the sides it follows; null when a piece of it lies on none. */
function stretches(contour: readonly Segment[], sides: readonly Side[]): Stretch[] | null {
  const out: Stretch[] = [];
  for (const s of contour) {
    const last = out.at(-1), next = sideOf(s, sides, last?.side ?? null);
    if (!next) { if (Math.hypot(s.x1 - s.x0, s.y1 - s.y0) > 3) return null; if (last) out[out.length - 1] = { ...last, to: { x: s.x1, y: s.y1 } }; continue; }
    if (last && last.side.id === next.side.id && last.b > last.a === next.b > next.a) out[out.length - 1] = { ...last, b: next.b, to: next.to };
    else out.push(next);
  }
  const first = out[0], last = out.at(-1);
  if (first && last && first !== last && first.side.id === last.side.id && first.b > first.a === last.b > last.a) { out[0] = { ...first, a: last.a, from: last.from }; out.pop(); }
  return out.length ? out : null;
}

const turned = <T>(xs: readonly T[], by: number): T[] => [...xs.slice(by), ...xs.slice(0, by)];

/** The shortest order that holds both, each in its own order. */
function together(a: readonly number[], b: readonly number[]): number[] {
  const len = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i]![j] = a[i] === b[j] ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out: number[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push(a[i]!); i++; j++; }
    else if (len[i + 1]![j]! >= len[i]![j + 1]!) out.push(a[i++]!);
    else out.push(b[j++]!);
  }
  return [...out, ...a.slice(i), ...b.slice(j)];
}

/** The places of `order` that `ids` take, each after the one before. */
function seats(order: readonly number[], ids: readonly number[]): number[] {
  // From the end back, so a side that comes twice takes the seat its followers leave room for.
  const out: number[] = [];
  let k = order.length;
  for (const id of [...ids].reverse()) { k = order.lastIndexOf(id, k - 1); if (k < 0) return []; out.unshift(k); }
  return out;
}

/** How many quadratics draw a cubic closely enough. */
const pieces = ([a, b, c, d]: Side["p"]) => Math.ceil(Math.cbrt((Math.sqrt(3) / 36) * Math.hypot(d.x - 3 * c.x + 3 * b.x - a.x, d.y - 3 * c.y + 3 * b.y - a.y) / TOLERANCE));

/** A closed sliver where two strokes only just meet: nothing to see, and not there at other weights. */
const sliver = (c: readonly Segment[]) => Math.abs(c.reduce((n, s) => n + s.x0 * s.y1 - s.x1 * s.y0, 0)) < 2 * c.reduce((n, s) => n + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0);

/**
 * The letter at every weight with the same points, the one at `own` as it is. A weight whose edge runs another way
 * (a counter that closes there) takes the places of the one next to it on the way to `own`.
 */
export function atWeights(letters: readonly Drawn[], own: number): Weights | null {
  const others = letters.map((_, i) => i).filter((i) => i !== own);
  // Every choice of the others, the fullest first.
  const choices = Array.from({ length: 2 ** others.length - 1 }, (_, bits) => others.filter((_, k) => !(bits & (1 << k)))).sort((a, b) => b.length - a.length);
  const traced = letters.map(trace);
  for (const chosen of choices) {
    const kept = [own, ...chosen].sort((a, b) => a - b), edge = sameEdge(kept.map((i) => traced[i]!));
    if (!edge) continue;
    const from = letters.map((_, i) => kept.reduce((a, b) => ((i < own ? b >= i && b <= own : b <= i && b >= own) && Math.abs(b - i) < Math.abs(a - i) ? b : a), own));
    return { ...edge, at: from.map((i) => edge.at[kept.indexOf(i)]!), advances: from.map((i) => letters[i]!.advance) };
  }
  return null;
}

type Traced = readonly (readonly Stretch[])[] | null;
function trace({ shapes }: Drawn): Traced {
  const ink = inkOf(shapes), sides = sidesOf(shapes), traced = ink?.filter((c) => !sliver(c)).map((c) => stretches(c, sides));
  return traced?.length && traced.every((c) => c !== null) ? traced as Stretch[][] : null;
}

const ids = (c: readonly Stretch[]) => c.map((s) => s.side.id);

/**
 * Each contour of the weight that has the most, with the one that follows the same sides at every other weight: the
 * two that share the most first. Null where a weight has none (a counter that closes there).
 */
function matched(all: readonly (readonly (readonly Stretch[])[])[]): (readonly Stretch[] | null)[][] | null {
  const most = all.reduce((a, b) => (b.length > a.length ? b : a)), rows = most.map(() => all.map((): readonly Stretch[] | null => null));
  for (const [w, contours] of all.entries()) {
    const pairs = most.flatMap((m, k) => { const have = new Set(ids(m)); return contours.map((c) => ({ k, c, shared: ids(c).filter((id) => have.has(id)).length })); }).filter((p) => p.shared).sort((a, b) => b.shared - a.shared);
    const taken = new Set<unknown>();
    for (const { k, c } of pairs) if (!rows[k]![w] && !taken.has(c)) { rows[k]![w] = c; taken.add(c); }
    if (taken.size !== contours.length) return null;
  }
  return rows;
}

/** A contour a weight does not have: a point in the middle of where the nearest weight has it. */
function closed(rows: readonly (readonly Stretch[] | null)[], row: readonly (readonly Stretch[] | null)[], w: number): Stretch[] {
  const near = row.map((c, i) => (c ? i : -1)).filter((i) => i >= 0).reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
  const there = rows[row.slice(0, near).filter((c) => c).length]!, xs = there.map((s) => s.from.x), ys = there.map((s) => s.from.y);
  const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return there.map((s) => ({ ...s, a: 0, b: 0, from: middle, to: middle }));
}

function sameEdge(traced: readonly Traced[]): Omit<Weights, "advances"> | null {
  if (traced.some((t) => !t)) return null;
  const all = traced as (readonly (readonly Stretch[])[])[], on: boolean[] = [], ends: number[] = [], at = all.map((): Pt[] => []), rowsOf = matched(all);
  if (!rowsOf) return null;
  for (const row of rowsOf) {
    const own = row.filter((c) => c !== null), first = own[0]!;
    // Every weight starts at a side all of them show once.
    const once = ids(first).find((id) => own.every((c) => ids(c).filter((x) => x === id).length === 1));
    if (once === undefined) return null;
    const round = own.map((c) => turned(c, ids(c).indexOf(once)));
    const order = round.map(ids).reduce(together);
    const rows = round.map((c): Stretch[] | null => {
      const taken = seats(order, ids(c));
      if (taken.length !== c.length) return null;
      const bySeat = new Map(taken.map((k, i) => [k, c[i]!]));
      let now = c[0]!.from;
      return order.map((_, k) => { const s = bySeat.get(k); if (s) now = s.to; return s ?? { side: null as never, a: 0, b: 0, from: now, to: now }; });
    });
    if (rows.some((r) => !r)) return null;
    const drawnRows = row.map((c, w) => (c ? rows[own.indexOf(c)]! : closed(rows, row, w)));
    order.forEach((_, k) => {
      const here = drawnRows.map((r) => r[k]!), curve = here.some((s) => s.side?.curve);
      const drawn = here.map((s): Side["p"] => (s.side && s.a !== s.b ? part(s.side.p, s.a, s.b) : [s.from, s.from, s.from, s.from]));
      const count = curve ? Math.max(1, ...drawn.map(pieces)) : 0;
      here.forEach((s, w) => {
        at[w]!.push(s.from);
        for (let i = 0; i < count; i++) {
          const [a, b, c, d] = part(drawn[w]!, i / count, (i + 1) / count);
          at[w]!.push({ x: (3 * (b.x + c.x) - a.x - d.x) / 4, y: (3 * (b.y + c.y) - a.y - d.y) / 4 });
          if (i < count - 1) at[w]!.push(d);
        }
      });
      on.push(true);
      for (let i = 0; i < count; i++) { on.push(false); if (i < count - 1) on.push(true); }
    });
    ends.push(on.length - 1);
  }
  return { on, ends, at: at.map((ps) => ps.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))) };
}
