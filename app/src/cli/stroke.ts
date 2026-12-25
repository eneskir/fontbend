/**
 * A stroke of even thickness as closed outlines. The thickness is what an oval nib gives: one number where the edge
 * runs upright, another where it runs level, and what lies between them on a slope or around a curve. An end is cut
 * level where the stroke runs more upright than level, else upright, as the letters of most alphabets are.
 */
import type { Node, Shape } from "../core/shapes";
import type { Pt } from "../core/svg";

/** `upright` and `level`: how thick; `inside`: the radius of a corner left where a curve is tighter than the stroke is thick. */
export type Pen = { readonly upright: number; readonly level: number; readonly inside: number };
/** Where a stroke's ink lies: inside the turns its way makes, so that the way is its outer edge, or on one side of it. */
export const SIDES = ["outside", "left", "right"] as const;
/** Without any of these words its way runs along its middle. */
export type Side = "middle" | (typeof SIDES)[number];

/** A straight or curved piece of an edge, with the ways it leaves and arrives and how far its handles reach along them. */
type Piece = { readonly from: Pt; readonly to: Pt; readonly leaves: Pt; readonly arrives: Pt; readonly reach: readonly [number, number] | null };

const add = (a: Pt, b: Pt, k = 1): Pt => ({ x: a.x + b.x * k, y: a.y + b.y * k }), sub = (a: Pt, b: Pt): Pt => add(a, b, -1);
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y, cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x, unit = (a: Pt): Pt => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
const pair = (p: Pt) => `${Math.round(p.x)},${Math.round(p.y)}`;

/** Where the line from `p` along `u` meets the one from `q` along `v`; null where they run side by side. */
function meet(p: Pt, u: Pt, q: Pt, v: Pt): Pt | null {
  const c = cross(u, v);
  return Math.abs(c) < 1e-4 ? null : add(p, u, cross(sub(q, p), v) / c);
}

/** Across the whole stroke, from its right edge to its left, where it goes along `way`. */
function across({ upright: s, level: b }: Pen, way: Pt): Pt {
  const n = { x: -way.y, y: way.x }, l = Math.hypot(s * n.x, b * n.y) || 1;
  return { x: (s * s * n.x) / l, y: (b * b * n.y) / l };
}

const pointsOf = ({ from, to, leaves, arrives, reach }: Piece): readonly [Pt, Pt, Pt, Pt] => [from, add(from, leaves, reach?.[0] ?? 0), add(to, arrives, -(reach?.[1] ?? 0)), to];
function at(piece: Piece, t: number): { readonly p: Pt; readonly way: Pt } {
  if (!piece.reach) return { p: add(piece.from, sub(piece.to, piece.from), t), way: piece.leaves };
  const [a, b, c, d] = pointsOf(piece), u = 1 - t, mix = (i: number, j: number, k: number, l: number): Pt => ({ x: i * a.x + j * b.x + k * c.x + l * d.x, y: i * a.y + j * b.y + k * c.y + l * d.y });
  return { p: mix(u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t), way: unit(mix(-u * u, u * u - 2 * u * t, 2 * u * t - t * t, t * t)) };
}
/** A curve's two halves. */
function halves(piece: Piece): [Piece, Piece] {
  const [a, b, c, d] = pointsOf(piece), mid = (p: Pt, q: Pt) => add(p, sub(q, p), 0.5), ab = mid(a, b), bc = mid(b, c), cd = mid(c, d), l = mid(ab, bc), r = mid(bc, cd), m = mid(l, r), way = unit(sub(r, l)), long = (p: Pt, q: Pt) => Math.hypot(q.x - p.x, q.y - p.y);
  return [{ from: a, to: m, leaves: piece.leaves, arrives: way, reach: [long(a, ab), long(l, m)] }, { from: m, to: d, leaves: way, arrives: piece.arrives, reach: [long(m, r), long(cd, d)] }];
}

/** The way the points give, as pieces; its handles lie on the lines it leaves and arrives by. */
function piecesOf(nodes: readonly Node[], closed: boolean): Piece[] {
  return nodes.slice(0, closed ? nodes.length : -1).flatMap((a, i): Piece[] => {
    const b = nodes[(i + 1) % nodes.length]!, straight = unit(sub(b, a));
    if (a.x === b.x && a.y === b.y) return [];
    if (!a.out && !b.in) return [{ from: a, to: b, leaves: straight, arrives: straight, reach: null }];
    const one = a.out ?? b.in!, two = b.in ?? a.out!;
    return [{ from: a, to: b, leaves: unit(sub(one, a)), arrives: unit(sub(b, two)), reach: [a.out ? Math.hypot(one.x - a.x, one.y - a.y) : 0, b.in ? Math.hypot(b.x - two.x, b.y - two.y) : 0] }];
  });
}

/** How far a stroke's edge may lie from where the nib leaves it, in thousandths of an em. */
const OFF = 0.6;
const PLACES = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9];

/** The curve from `from` to `to` that lies closest to the edge of the nib beside `piece`; two where one can't follow it. */
function beside(piece: Piece, pen: Pen, by: number, from: Pt, to: Pt, deep = 0): Piece[] {
  const along = PLACES.map((t) => { const { p, way } = at(piece, t); return { q: add(p, across(pen, way), by), normal: { x: -way.y, y: way.x }, t }; });
  if (along.some(({ q, normal }, i) => i && cross(normal, sub(q, along[i - 1]!.q)) > 0)) throw new Error(`the curve from ${pair(piece.from)} to ${pair(piece.to)} is tighter than the stroke is thick`);
  const { leaves, arrives } = piece, grown = (Math.hypot(to.x - from.x, to.y - from.y) || 1) / (Math.hypot(piece.to.x - piece.from.x, piece.to.y - piece.from.y) || 1);
  let reach: [number, number] = [piece.reach![0] * grown, piece.reach![1] * grown], off = Infinity;
  for (let round = 0; round < 12; round++) {
    const now: Piece = { from, to, leaves, arrives, reach };
    let aa = 0, ab = 0, bb = 0, ar = 0, br = 0;
    off = 0;
    for (const s of along) {
      // The place on the curve that lies across from this one, then how far it is off to the side.
      for (let k = 0; k < 4; k++) { const { p, way } = at(now, s.t), ahead = at(now, Math.min(1, s.t + 0.01)).p, speed = Math.hypot(ahead.x - p.x, ahead.y - p.y) / 0.01 || 1; s.t = Math.min(0.98, Math.max(0.02, s.t + dot(sub(s.q, p), way) / speed)); }
      const { p } = at(now, s.t), r = dot(sub(s.q, p), s.normal), u = 1 - s.t, a = 3 * u * u * s.t * dot(leaves, s.normal), b = -3 * u * s.t * s.t * dot(arrives, s.normal);
      off = Math.max(off, Math.abs(r)); aa += a * a; ab += a * b; bb += b * b; ar += a * r; br += b * r;
    }
    const d = aa * bb - ab * ab;
    if (Math.abs(d) < 1e-9) break;
    reach = [Math.max(0.5, reach[0] + (ar * bb - br * ab) / d), Math.max(0.5, reach[1] + (br * aa - ar * ab) / d)];
  }
  if (off <= OFF || deep > 2) return [{ from, to, leaves, arrives, reach }];
  const [one, two] = halves(piece), middle = add(one.to, across(pen, one.arrives), by);
  return [...beside(one, pen, by, from, middle, deep + 1), ...beside(two, pen, by, middle, to, deep + 1)];
}

/** How far a corner may stick out, as a share of the stroke's thickness, before it is cut off. */
const POINTED = 3;

/** One edge of the stroke: every piece moved `by` its thickness to the left, and joined again. */
function edge(way: readonly Piece[], pen: Pen, by: number, closed: boolean): Node[] {
  const N = way.length, ends = way.map((piece, i) => {
    const place = (p: Pt, along: Pt, end: boolean): Pt => {
      const o = across(pen, along), q = add(p, o, by);
      if (!end) return q;
      return Math.abs(along.y) >= Math.abs(along.x) ? add(q, along, (p.y - q.y) / along.y) : add(q, along, (p.x - q.x) / along.x);
    };
    return { from: place(piece.from, piece.leaves, !closed && i === 0), to: place(piece.to, piece.arrives, !closed && i === N - 1) };
  });
  const out: Piece[] = [];
  way.forEach((piece, i) => {
    const { from, to } = ends[i]!;
    if (!piece.reach) { out.push({ ...piece, from, to }); return; }
    if (!by) { out.push(piece); return; }
    // A curve that rounds one corner does so on every edge, with handles that reach as far to it: as even as the nib, and without its folds.
    const reaches = (p: Pt, q: Pt): readonly [Pt, number, number] | null => { const c = meet(p, piece.leaves, q, piece.arrives); return c && [c, dot(sub(c, p), piece.leaves), dot(sub(q, c), piece.arrives)]; };
    const was = reaches(piece.from, piece.to), is = reaches(from, to);
    if (!was || !is || was[1] <= 0 || was[2] <= 0) { out.push(...beside(piece, pen, by, from, to)); return; }
    const [corner, one, two] = is;
    if (one > pen.inside && two > pen.inside) { out.push({ ...piece, from, to, reach: [(piece.reach[0] / was[1]) * one, (piece.reach[1] / was[2]) * two] }); return; }
    // Tighter than the stroke is thick: its inner edge is the corner itself, rounded a little where that is asked for.
    const r = pen.inside, a = add(corner, piece.leaves, -r), b = add(corner, piece.arrives, r);
    if (r) out.push({ from: a, to: b, leaves: piece.leaves, arrives: piece.arrives, reach: [r * 0.55, r * 0.55] });
    else out.push({ from: corner, to: corner, leaves: piece.leaves, arrives: piece.arrives, reach: null });
  });

  const straight = (p: Piece) => !p.reach && p.from !== p.to, joined = [...out], bevels = new Map<number, Pt>();
  for (let i = 0; i < joined.length - (closed ? 0 : 1); i++) {
    const k = (i + 1) % joined.length, a = joined[i]!, b = joined[k]!;
    if (Math.hypot(a.to.x - b.from.x, a.to.y - b.from.y) < 0.05) continue;
    const m = meet(a.to, a.arrives, b.from, b.leaves), far = m && Math.hypot(m.x - a.to.x, m.y - a.to.y);
    if (dot(a.arrives, b.leaves) > 0.9998) {
      // One goes on in the other.
      if (straight(a)) joined[i] = { ...a, to: b.from }; else if (straight(b)) joined[k] = { ...b, from: a.to };
      else throw new Error(`at ${pair(a.to)} a curve is tighter than the stroke is thick, right beside another curve: give it more room`);
      continue;
    }
    // A corner too sharp to run to its point is cut off.
    if (!m || far! > POINTED * Math.max(pen.upright, pen.level)) { bevels.set(i, b.from); continue; }
    if ((a.reach && dot(sub(m, a.to), a.arrives) < -1) || (b.reach && dot(sub(b.from, m), b.leaves) < -1)) throw new Error(`at ${pair(a.to)} a corner lies right beside a curve, on the inside: write them as two strokes`);
    if (a.reach) bevels.set(i, m); else joined[i] = { ...a, to: m };
    if (b.reach) bevels.set(i, m); else joined[k] = { ...joined[k]!, from: m };
  }

  const nodes: { -readonly [K in keyof Node]: Node[K] }[] = [], put = (p: Pt, handles: Partial<Node>) => { const last = nodes.at(-1), q = { x: Math.round(p.x), y: Math.round(p.y) }; if (last && last.x === q.x && last.y === q.y) Object.assign(last, handles); else nodes.push({ ...q, ...handles }); };
  joined.forEach((p, i) => {
    const [, one, two] = pointsOf(p), round = (q: Pt) => ({ x: Math.round(q.x), y: Math.round(q.y) });
    // A piece that a thick stroke leaves nothing of on its inner side.
    if (!p.reach && dot(sub(p.to, p.from), p.leaves) < -1) throw new Error(`between ${pair(p.from)} and ${pair(p.to)} the stroke is thicker than there is room for`);
    put(p.from, p.reach ? { out: round(one) } : {});
    put(p.to, p.reach ? { in: round(two) } : {});
    const bevel = bevels.get(i);
    if (bevel) put(bevel, {});
  });
  const first = nodes[0]!, last = nodes.at(-1)!;
  if (closed && first !== last && first.x === last.x && first.y === last.y) { if (last.in) first.in = last.in; nodes.pop(); }
  return nodes;
}

const turned = (nodes: readonly Node[]): Node[] => [...nodes].reverse().map(({ in: a, out: b, ...p }) => ({ ...p, ...(b && { in: b }), ...(a && { out: a }) }));
const area = (nodes: readonly Pt[]) => nodes.reduce((n, p, i) => { const q = nodes[(i + 1) % nodes.length]!; return n + p.x * q.y - q.x * p.y; }, 0);

/** The side a way turns to; an error where it turns to both, or to none. */
function inward(way: readonly Piece[], closed: boolean): "left" | "right" {
  const turn = (a: Pt, b: Pt) => Math.atan2(cross(a, b), dot(a, b)), bends = way.flatMap((p, i) => { const next = way[i + 1] ?? (closed ? way[0] : undefined); return [turn(p.leaves, p.arrives), ...(next ? [turn(p.arrives, next.leaves)] : [])]; });
  const left = bends.some((t) => t > 0.05), right = bends.some((t) => t < -0.05);
  if (left === right) throw new Error(left ? "it turns both ways, so it has no outside: write its middle, without the word" : "a straight stroke has no outside: write its middle, or left or right for the side its ink lies on");
  return left ? "left" : "right";
}

/** The ink a pen leaves along the way through `nodes`. */
export function strokeOf(nodes: readonly Node[], pen: Pen, where: Side, closed: boolean): Shape[] {
  const way = piecesOf(nodes, closed);
  if (!way.length) throw new Error("a stroke needs two points");
  const side = where === "outside" ? inward(way, closed) : where;
  const left = edge(way, pen, side === "middle" ? 0.5 : side === "left" ? 1 : 0, closed), right = edge(way, pen, side === "middle" ? -0.5 : side === "left" ? 0 : -1, closed);
  if (!closed) return [{ ink: "add", nodes: [...left, ...turned(right)] }];
  const [outer, inner] = Math.abs(area(left)) > Math.abs(area(right)) ? [left, right] : [right, left];
  if (inner.length < 2 || area(outer) * area(inner) <= 0) throw new Error("the stroke is so thick that nothing is open inside");
  return [{ ink: "add", nodes: outer }, { ink: "cut", nodes: inner }];
}

/** A closed outline with its inside taken out, so that a stroke of even thickness is left. */
export const ringOf = (nodes: readonly Node[], pen: Pen): Shape[] => strokeOf(nodes, pen, area(nodes) > 0 ? "left" : "right", true);
