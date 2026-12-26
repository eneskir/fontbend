/**
 * A stroke of even thickness as closed outlines. The thickness is what an oval nib gives: one number where the edge
 * runs upright, another where it runs level, and what lies between them on a slope or around a curve. An end is cut
 * level where the stroke runs more upright than level, else upright, as the letters of most alphabets are; so is the
 * point of a sharp turn, which would run far past the place it was written at. Or both ends are round.
 */
import { along } from "../core/fit";
import type { Node, Shape } from "../core/shapes";
import type { Pt } from "../core/svg";

/** `upright` and `level`: how thick; `inside`: the radius of a corner left where a curve is tighter than the stroke is thick. */
export type Pen = { readonly upright: number; readonly level: number; readonly inside: number };
/** Where a stroke's ink lies: inside the turns its way makes, so that the way is its outer edge, or on one side of it. */
export const SIDES = ["outside", "left", "right"] as const;
/** How a stroke ends: in half circles that reach as far as its way does, cut level, upright, or straight across its way. */
export const ENDS = ["round", "level", "upright", "across"] as const;
/** Without any of these words an end is cut level or upright, whichever is nearer to across. */
export type Ends = "nearer" | (typeof ENDS)[number];
/** Without any of these words its way runs along its middle. */
export type Side = "middle" | (typeof SIDES)[number];

/** A straight or curved piece of an edge, with the ways it leaves and arrives and how far its handles reach along them. */
export type Piece = { readonly from: Pt; readonly to: Pt; readonly leaves: Pt; readonly arrives: Pt; readonly reach: readonly [number, number] | null };
/** A place on an edge, and the way the stroke goes there. */
export type Spot = { readonly p: Pt; readonly way: Pt };

export const sub = (a: Pt, b: Pt): Pt => add(a, b, -1);
const add = (a: Pt, b: Pt, k = 1): Pt => ({ x: a.x + b.x * k, y: a.y + b.y * k }), mix = (a: Pt, b: Pt, t: number): Pt => add(a, sub(b, a), t);
export const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y, cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
export const long = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y), unit = (a: Pt): Pt => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };

/** Where the line from `p` along `u` meets the one from `q` along `v`; null where they run side by side. */
function meet(p: Pt, u: Pt, q: Pt, v: Pt): Pt | null {
  const c = cross(u, v);
  return Math.abs(c) < 1e-4 ? null : add(p, u, cross(sub(q, p), v) / c);
}

/** Across the whole stroke, from its right edge to its left, where it goes along `way`. */
export function across({ upright: s, level: b }: Pen, way: Pt): Pt {
  const n = { x: -way.y, y: way.x }, l = Math.hypot(s * n.x, b * n.y) || 1;
  return { x: (s * s * n.x) / l, y: (b * b * n.y) / l };
}

const pointsOf = ({ from, to, leaves, arrives, reach }: Piece): readonly [Pt, Pt, Pt, Pt] => [from, add(from, leaves, reach?.[0] ?? 0), add(to, arrives, -(reach?.[1] ?? 0)), to];
export function at(piece: Piece, t: number): Spot {
  if (!piece.reach) return { p: mix(piece.from, piece.to, t), way: piece.leaves };
  const [a, b, c, d] = pointsOf(piece), u = 1 - t, sum = (i: number, j: number, k: number, l: number): Pt => ({ x: i * a.x + j * b.x + k * c.x + l * d.x, y: i * a.y + j * b.y + k * c.y + l * d.y });
  const way = sum(-u * u, u * u - 2 * u * t, 2 * u * t - t * t, t * t);
  return { p: sum(u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t), way: t <= 0 || Math.hypot(way.x, way.y) < 1e-6 ? piece.leaves : t >= 1 ? piece.arrives : unit(way) };
}
/** A piece's two parts, before and after `t` of its way. */
function parted(piece: Piece, t: number): [Piece, Piece] {
  if (!piece.reach) { const m = mix(piece.from, piece.to, t); return [{ ...piece, to: m }, { ...piece, from: m }]; }
  const [a, b, c, d] = pointsOf(piece), ab = mix(a, b, t), bc = mix(b, c, t), cd = mix(c, d, t), l = mix(ab, bc, t), r = mix(bc, cd, t), m = mix(l, r, t), way = unit(sub(r, l));
  return [{ from: a, to: m, leaves: piece.leaves, arrives: way, reach: [long(a, ab), long(l, m)] }, { from: m, to: d, leaves: way, arrives: piece.arrives, reach: [long(m, r), long(cd, d)] }];
}

/** The way the points give, as pieces; its handles lie on the lines it leaves and arrives by. */
export function piecesOf(nodes: readonly Node[], closed: boolean): Piece[] {
  return nodes.slice(0, closed ? nodes.length : -1).flatMap((a, i): Piece[] => {
    const b = nodes[(i + 1) % nodes.length]!, straight = unit(sub(b, a));
    if (a.x === b.x && a.y === b.y) return [];
    if (!a.out && !b.in) return [{ from: a, to: b, leaves: straight, arrives: straight, reach: null }];
    const one = a.out ?? b.in!, two = b.in ?? a.out!;
    return [{ from: a, to: b, leaves: unit(sub(one, a)), arrives: unit(sub(b, two)), reach: [a.out ? long(a, one) : 0, b.in ? long(two, b) : 0] }];
  });
}

/** Where the lines a curve leaves and arrives by meet, with how far that lies ahead of its start and behind its end. */
const cornerOf = (p: Pt, u: Pt, q: Pt, v: Pt): readonly [Pt, number, number] | null => { const c = meet(p, u, q, v); return c && [c, dot(sub(c, p), u), dot(sub(q, c), v)]; };

/** The corner a curve rounds: the one its handles reach well towards; null for a curve that rounds none. */
function rounded(piece: Piece): readonly [Pt, number, number] | null {
  const c = piece.reach && cornerOf(piece.from, piece.leaves, piece.to, piece.arrives);
  return c && c[1] > 0 && c[2] > 0 && piece.reach![0] > c[1] * 0.3 && piece.reach![1] > c[2] * 0.3 ? c : null;
}

/** The places of an edge, as the nib leaves them along a piece. */
const STEPS = 48;
const beside = (piece: Piece, pen: Pen, by: number): Spot[] => Array.from({ length: (piece.reach ? STEPS : 1) + 1 }, (_, k, n = piece.reach ? STEPS : 1) => { const { p, way } = at(piece, k / n); return { p: add(p, across(pen, way), by), way }; });
/** Whether the edge runs back after each place: a curve tighter than the stroke is thick. */
const foldsOf = (spots: readonly Spot[]) => spots.slice(1).map(({ p, way }, i) => dot(sub(p, spots[i]!.p), way) < -1e-6);

/** A place measured in the pen's thicknesses. */
const nib = ({ upright, level }: Pen, p: Pt): Pt => ({ x: p.x / upright, y: p.y / level });

/** How far a place lies from the line through the others, and beside which of them. */
function nearest(line: readonly Pt[], q: Pt): readonly [number, number] {
  let best = Infinity, which = 0;
  line.forEach((a, i) => { const b = line[i + 1] ?? a, v = sub(b, a), t = Math.min(1, Math.max(0, dot(sub(q, a), v) / (dot(v, v) || 1))), d = long(q, add(a, v, t)); if (d < best) { best = d; which = i; } });
  return [best, which];
}
/** How far the places lie from the line, as a share of the stroke's thickness. */
const strays = (line: readonly Pt[], places: readonly Pt[], pen: Pen) => { const on = line.map((p) => nib(pen, p)); return Math.max(0, ...places.map((p) => nearest(on, nib(pen, p))[0])); };

/**
 * The edge beside a curve that rounds one corner, drawn as that curve is: around its own corner, with handles that reach
 * as far to it. Null where that is too far from the edge the nib leaves.
 */
function alike(piece: Piece, spots: readonly Spot[], pen: Pen): Piece | null {
  const a = spots[0]!, d = spots.at(-1)!, was = rounded(piece), is = cornerOf(a.p, a.way, d.p, d.way);
  if (!was || !is || is[1] <= pen.inside || is[2] <= pen.inside) return null;
  const back = foldsOf(spots), [, one, two] = is;
  const like: Piece = { from: a.p, to: d.p, leaves: a.way, arrives: d.way, reach: [(piece.reach![0] / was[1]) * one, (piece.reach![1] / was[2]) * two] };
  const line = Array.from({ length: 65 }, (_, i) => at(like, i / 64).p), sure = spots.filter((_, i) => !back[i - 1] && !back[i]).map(({ p }) => p);
  // From a level place to an upright one both ends are as thick as the pen, and so it is what every round letter has inside; the edge a nib of strong contrast leaves there comes to a point.
  const quarter = [a.way, d.way].every((w) => Math.min(Math.abs(w.x), Math.abs(w.y)) < 0.01);
  return quarter || Math.max(strays(line, sure, pen), strays(sure, line, pen)) <= (back.some((b) => b) ? FOLDED : NEARLY) ? like : null;
}

/**
 * The inner edge of a curve that is tighter than the stroke is thick: the corner itself, rounded a little where that is
 * asked for. `open`: whether the stroke starts or ends there.
 */
function cornered(piece: Piece, spots: readonly Spot[], pen: Pen, open: readonly [boolean, boolean]): Piece[] | null {
  const a = spots[0]!, d = spots.at(-1)!, r = pen.inside, is = cornerOf(a.p, a.way, d.p, d.way);
  if (!is || !rounded(piece)) return null;
  const line = (from: Pt, to: Pt, way: Pt): Piece => ({ from, to, leaves: way, arrives: way, reach: null }), [corner, one, two] = is;
  const turn: Piece[] = r ? [{ from: add(corner, a.way, -r), to: add(corner, d.way, r), leaves: a.way, arrives: d.way, reach: [r * 0.55, r * 0.55] }] : [];
  if (one > r && two > r) return [line(a.p, turn[0]?.from ?? corner, a.way), ...turn, line(turn[0]?.to ?? corner, d.p, d.way)];
  const rest = r ? turn : [{ from: corner, to: corner, leaves: a.way, arrives: d.way, reach: null }];
  return [...(open[0] ? [line(a.p, rest[0]!.from, a.way)] : []), ...rest, ...(open[1] ? [line(rest[0]!.to, d.p, d.way)] : [])];
}

/** A curve parted where it runs level or upright on its way, as the points of a letter lie. */
export function atTurns(piece: Piece): Piece[] {
  if (!piece.reach) return [piece];
  const ps = pointsOf(piece), turns = (["x", "y"] as const).flatMap((k) => {
    // Where the curve's slope along this axis is zero.
    const [a, b, c] = [ps[1][k] - ps[0][k], ps[2][k] - ps[1][k], ps[3][k] - ps[2][k]] as const, q = a - 2 * b + c, h = b - a, d = h * h - q * a;
    if (Math.abs(q) < 1e-9) return Math.abs(h) < 1e-9 ? [] : [-a / (2 * h)];
    return d <= 0 ? [] : [(-h + Math.sqrt(d)) / q, (-h - Math.sqrt(d)) / q];
  }).filter((t) => t > 0.06 && t < 0.94).sort((a, b) => a - b);
  let rest = piece, from = 0;
  const out: Piece[] = [];
  for (const t of turns) {
    if (t - from < 0.06) continue;
    const [one, two] = parted(rest, (t - from) / (1 - from)), l = one.arrives, way = Math.abs(l.x) > Math.abs(l.y) ? { x: Math.sign(l.x), y: 0 } : { x: 0, y: Math.sign(l.y) };
    out.push({ ...one, arrives: way });
    rest = { ...two, leaves: way };
    from = t;
  }
  return [...out, rest];
}

/** How far a stroke's edge may lie from where the nib leaves it, in thousandths of an em. */
const OFF = 1;
/** The same as a share of its thickness for an inner edge drawn like the outer one; and that where the nib itself makes a fold. */
const NEARLY = 0.04, FOLDED = 0.15;
/** A way that turns less than this goes on, in radians. */
const ON = 0.05;

/** Told what is wrong where; gives the error. */
type Wrong = (what: string, a: Pt, b?: Pt) => Error;

/** The few curves along an edge's places; `piece` is the way beside it. */
function drawn(spots: readonly Spot[], piece: Piece, pen: Pen, wrong: Wrong, open: readonly [boolean, boolean], deep = 0): Piece[] {
  const a = spots[0]!, d = spots.at(-1)!, inner = spots.slice(1, -1).map(({ p }) => p), straight = (from: Pt, to: Pt): Piece => ({ from, to, leaves: a.way, arrives: d.way, reach: null });
  const folds = foldsOf(spots).some((b) => b), like = deep ? null : alike(piece, spots, pen), corner = !deep && !like && folds ? cornered(piece, spots, pen, open) : null;
  if (like || corner) return corner ?? [like!];
  if (!folds) {
    const { curve, off } = along(inner, a.p, a.way, d.p, d.way);
    if (curve && off <= OFF) return [{ from: a.p, to: d.p, leaves: a.way, arrives: d.way, reach: [long(curve.from, curve.out!), long(curve.in!, curve.to)] }];
  }
  if (folds) throw wrong("the curve is tighter than the stroke is thick", piece.from, piece.to);
  if (deep > 2) return [straight(a.p, d.p)];
  const half = spots.length >> 1;
  return [...drawn(spots.slice(0, half + 1), piece, pen, wrong, open, deep + 1), ...drawn(spots.slice(half), piece, pen, wrong, open, deep + 1)];
}

/** Whether an end is cut level. An end cut the way the stroke runs would never come to a close. */
function levelCut(way: Pt, ends: Ends): boolean {
  if (ends !== "level" && ends !== "upright") return Math.abs(way.y) >= Math.abs(way.x);
  if (Math.abs(ends === "level" ? way.y : way.x) < 0.25) throw new Error(`the stroke runs nearly ${ends} where it ends, so it can't be cut ${ends} there`);
  return ends === "level";
}

/** The places up to where they reach the level or upright line through `through`, or on along their last way until they do; null where all of them lie past it. */
export function cutOff(spots: readonly Spot[], through: Pt, way: Pt, ends: Ends = "nearer"): Spot[] | null {
  const k = levelCut(way, ends) ? "y" as const : "x" as const, past = (p: Pt) => (p[k] - through[k]) * Math.sign(way[k]);
  if (past(spots[0]!.p) > 0) return null;
  const out = [...spots];
  while (out.length > 2 && past(out.at(-2)!.p) >= 0) out.pop();
  const end = out.pop()!, before = out.at(-1)!, over = past(end.p);
  if (over > 1e-9 && past(before.p) < 0) { const t = past(before.p) / (past(before.p) - over); return [...out, { p: { ...mix(before.p, end.p, t), [k]: through[k] }, way: unit(mix(before.way, end.way, t)) }]; }
  const more = -over / Math.abs(end.way[k]), n = Math.ceil(more / 8);
  return [...out, end, ...Array.from({ length: n }, (_, i) => ({ p: add(end.p, end.way, (more * (i + 1)) / n), way: end.way }))];
}
const other = (spots: readonly Spot[]): Spot[] => [...spots].reverse().map(({ p, way }) => ({ p, way: { x: -way.x, y: -way.y } }));

/** How far a corner may stick out, as a share of the stroke's thickness, before it is cut off. */
const POINTED = 3;

/** The straight edge from a place on to an end of the stroke that lies less far past a turn than it is thick: there the stroke is cut across the way it has at that place. */
function stub({ p, way }: Spot, end: Pt, ends: Ends = "nearer"): Piece[] | null {
  const to = meet(end, levelCut(way, ends) ? { x: 1, y: 0 } : { x: 0, y: 1 }, p, way);
  return to && dot(sub(to, p), way) > 0 ? [{ from: p, to, leaves: way, arrives: way, reach: null }] : null;
}

/** What a way does between two of its pieces. */
type Turn = "on" | "corner" | "back";
export function turnOf(a: Pt, b: Pt): Turn {
  if (Math.abs(Math.atan2(cross(a, b), dot(a, b))) < ON) return "on";
  const upright = (w: Pt) => Math.abs(w.y) >= Math.abs(w.x);
  return upright(a) !== upright(b) ? "corner" : (upright(a) ? a.y * b.y : a.x * b.x) < 0 ? "back" : "corner";
}

/** Where two pieces cross, as shares of their ways: the place nearest the end of `a` and the start of `b`. */
function crossing(a: Piece, b: Piece): readonly [number, number] | null {
  const n = (p: Piece) => (p.reach ? 64 : 1), one = Array.from({ length: n(a) + 1 }, (_, i) => at(a, i / n(a)).p), two = Array.from({ length: n(b) + 1 }, (_, i) => at(b, i / n(b)).p);
  for (let i = one.length - 2; i >= 0; i--) for (let j = 0; j < two.length - 1; j++) {
    const u = sub(one[i + 1]!, one[i]!), v = sub(two[j + 1]!, two[j]!), c = cross(u, v), w = sub(two[j]!, one[i]!);
    if (Math.abs(c) < 1e-9) continue;
    const s = cross(w, v) / c, t = cross(w, u) / c;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return [(i + s) / n(a), (j + t) / n(b)];
  }
  return null;
}

/** A corner that is all that is left of a piece. */
const lone = (p: Piece) => p.from === p.to;
/** The same pieces the other way round. */
export const flipped = (chain: readonly Piece[]): Piece[] => [...chain].reverse().map(({ from, to, leaves, arrives, reach }) => ({ from: to, to: from, leaves: { x: -arrives.x, y: -arrives.y }, arrives: { x: -leaves.x, y: -leaves.y }, reach: reach && [reach[1], reach[0]] }));
/** Two runs of pieces, the first with a lone corner at its end, that meet where the line to that corner crosses the curve after it; null where it does not. */
function trimmed(one: readonly Piece[], two: readonly Piece[]): [Piece[], Piece[]] | null {
  const a = one.at(-1)!, before = one.at(-2), curve = two[0]!, lying = (p: Pt, along: Pt): Piece => ({ from: add(p, along, -2000), to: add(p, along, 2000), leaves: along, arrives: along, reach: null });
  const put = (line: Piece): readonly [Pt, Piece] | null => { const cut = crossing(line, curve); return cut && [at(curve, cut[1]).p, parted(curve, cut[1])[1]]; };
  let met = put(lying(a.to, a.leaves)), first = one.slice(0, -1);
  // An end of the stroke that the curve has reached already is cut there.
  if (met && before && dot(sub(met[0], before.from), before.leaves) <= 0) { met = put(lying(before.from, Math.abs(before.leaves.y) >= Math.abs(before.leaves.x) ? { x: 1, y: 0 } : { x: 0, y: 1 })); first = []; }
  if (!met) return null;
  const [p, rest] = met, last = first.at(-1);
  return [[...first.slice(0, -1), ...(last ? [{ ...last, to: p }] : []), { ...a, from: p, to: p }], [{ ...rest, from: p }, ...two.slice(1)]];
}

/** The way without its last bit, half as long as the stroke is thick there: a round end takes its place. */
export function shortened(way: readonly Piece[], pen: Pen, wrong: () => Error): Piece[] {
  const out = [...way], last = out.at(-1)!, a = across(pen, last.arrives);
  for (let rest = Math.hypot(a.x, a.y) / 2; ;) {
    const p = out.pop();
    if (!p) throw wrong();
    const steps = Array.from({ length: 65 }, (_, i) => at(p, 1 - i / 64).p);
    let k = 1, gone = 0;
    for (; k < 65; k++) { const d = long(steps[k - 1]!, steps[k]!); if (gone + d > rest) { k += (rest - gone) / d - 1; break; } gone += d; }
    if (k < 64) return [...out, parted(p, 1 - k / 64)[0]];
    rest -= gone;
  }
}

/** One edge of the stroke: every piece moved `by` its thickness to the left, and joined again. `cut`: whether its ends are cut level or upright. */
function edge(way: readonly Piece[], pen: Pen, by: number, closed: boolean, wrong: Wrong, ends: Ends = "nearer"): Node[] {
  const cut = ends !== "round" && ends !== "across", cutBy = (i: number): Ends => (joint(i) === "end" ? ends : "nearer");
  const N = way.length, joint = (i: number): Turn | "end" => (!closed && (i < 0 || i === N - 1) ? "end" : turnOf(way[(i + N) % N]!.arrives, way[(i + 1) % N]!.leaves));
  /** Whether this edge lies on the inner side of the corner after piece `i`. */
  const within = (i: number) => cross(way[(i + N) % N]!.arrives, way[(i + 1) % N]!.leaves) * by > 0;
  const cutAt = (i: number) => { const j = joint(i); return (j === "end" && cut) || (j === "back" && Math.abs(by) === 0.5 && !within(i)); };
  const fail = (piece: Piece): never => { throw wrong("the stroke is thicker than there is room for", piece.from, piece.to); };
  const chains = way.map((piece, i): Piece[] => {
    if (!by) return [piece];
    let spots = beside(piece, pen, by);
    // Two pieces that run on into each other share the place between their ways.
    const shared = (j: number): Spot | null => { if (joint(j) !== "on") return null; const a = way[(j + N) % N]!, w = unit(add(a.arrives, way[(j + 1) % N]!.leaves)); return { p: add(a.to, across(pen, w), by), way: w }; };
    const one = shared(i - 1), two = shared(i);
    if (one) spots[0] = { p: one.p, way: piece.leaves };
    if (two) spots[spots.length - 1] = { p: two.p, way: piece.arrives };
    if (cutAt(i)) { const cut = cutOff(spots, piece.to, piece.arrives, cutBy(i)); if (!cut) return stub(spots[0]!, piece.to, cutBy(i)) ?? fail(piece); spots = cut; }
    if (cutAt(i - 1)) { const back = other(spots), cut = cutOff(back, piece.from, { x: -piece.leaves.x, y: -piece.leaves.y }, cutBy(i - 1)), short = cut ? null : stub(back[0]!, piece.from, cutBy(i - 1)); if (!cut) return short ? flipped(short) : fail(piece); spots = other(cut); }
    if (piece.reach) return drawn(spots, piece, pen, wrong, [joint(i - 1) === "end", joint(i) === "end"]);
    return [{ ...piece, from: spots[0]!.p, to: spots.at(-1)!.p }];
  });

  const room = (i: number) => wrong("the stroke is thicker than there is room for", way[i]!.from, way[i]!.to), bevels = new Map<Piece, Pt>();
  // First where a corner is all that is left of a tight curve and the next curve starts before it.
  for (let i = 0; i < N - (closed ? 0 : 1); i++) {
    const k = (i + 1) % N, a = chains[i]!.at(-1)!, b = chains[k]![0]!;
    if (joint(i) !== "on" || !(a.reach ?? b.reach) || dot(sub(b.from, a.to), b.leaves) > -0.05) continue;
    const met = lone(a) ? trimmed(chains[i]!, chains[k]!) : lone(b) ? trimmed(flipped(chains[k]!), flipped(chains[i]!)) : null;
    if (met) [chains[i], chains[k]] = lone(a) ? met : [flipped(met[1]), flipped(met[0])];
    else if (lone(a) || lone(b)) throw wrong("a curve is tighter than the stroke is thick, right beside another curve", way[i]!.to);
  }
  for (let i = 0; i < N - (closed ? 0 : 1); i++) {
    const k = (i + 1) % N, one = chains[i]!, two = chains[k]!, a = one.at(-1)!, b = two[0]!;
    if (long(a.to, b.from) < 0.05) continue;
    const set = (na: Piece, nb: Piece) => { one[one.length - 1] = na; two[0] = one === two && one.length === 1 ? { ...nb, to: na.to } : nb; };
    if (joint(i) === "on") {
      // The inner corner of a curve that is tighter than the stroke is thick: a straight neighbour ends there.
      if (!a.reach && !lone(a)) set({ ...a, to: b.from }, b); else if (!b.reach && !lone(b)) set(a, { ...b, from: a.to });
      else if (dot(sub(b.from, a.to), b.leaves) < 0) throw wrong("a curve is tighter than the stroke is thick, right beside another curve", way[i]!.to);
      continue;
    }
    if (within(i)) {
      if (!a.reach && !b.reach) { const m = meet(a.to, a.arrives, b.from, b.leaves); if (!m) throw room(i); set({ ...a, to: m }, { ...b, from: m }); continue; }
      const cut = crossing(a, b);
      if (!cut) throw room(a.reach ? i : k);
      set(parted(a, cut[0])[0], parted(b, cut[1])[1]);
      continue;
    }
    // A corner too sharp to run to its point is cut off.
    const m = cutAt(i) ? null : meet(a.to, a.arrives, b.from, b.leaves);
    if (!m || long(m, a.to) > POINTED * Math.max(pen.upright, pen.level)) continue;
    // A straight side runs on to the corner; a curve gets a straight end up to it.
    if (a.reach && b.reach) bevels.set(a, m); else set(a.reach ? a : { ...a, to: m }, b.reach ? b : { ...b, from: m });
  }

  const nodes: { -readonly [K in keyof Node]: Node[K] }[] = [], put = (p: Pt, handles: Partial<Node>) => { const last = nodes.at(-1), q = { x: Math.round(p.x), y: Math.round(p.y) }; if (last && last.x === q.x && last.y === q.y) Object.assign(last, handles); else nodes.push({ ...q, ...handles }); };
  const round = (q: Pt) => ({ x: Math.round(q.x), y: Math.round(q.y) });
  chains.forEach((chain, i) => chain.forEach((p) => {
    // A piece that a thick stroke leaves nothing of on its inner side.
    if (!p.reach && dot(sub(p.to, p.from), p.leaves) < -1) throw room(i);
    const [, one, two] = pointsOf(p);
    put(p.from, p.reach ? { out: round(one) } : {});
    put(p.to, p.reach ? { in: round(two) } : {});
    const bevel = bevels.get(p);
    if (bevel) put(bevel, {});
  }));
  const first = nodes[0]!, last = nodes.at(-1)!;
  if (closed && first !== last && first.x === last.x && first.y === last.y) { if (last.in) first.in = last.in; nodes.pop(); }
  return nodes;
}

/**
 * A round end from the last point of one edge to the first of the other, for a stroke that arrives there along `way`:
 * half a circle, with points where it reaches furthest left, right, up or down.
 */
export function capped(left: Node[], right: Node[], way: Pt): Node[] {
  const l = left.at(-1)!, r = right[0]!, half = { x: (l.x - r.x) / 2, y: (l.y - r.y) / 2 }, far = Math.hypot(half.x, half.y), whole = (p: Pt): Pt => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const place = (t: number) => add(add(add(r, half), half, Math.cos(t)), way, far * Math.sin(t)), ahead = (t: number): Pt => ({ x: far * way.x * Math.cos(t) - half.x * Math.sin(t), y: far * way.y * Math.cos(t) - half.y * Math.sin(t) });
  const furthest = (k: "x" | "y") => { const t = Math.atan(far * way[k] / half[k]); return t < 0 ? t + Math.PI : t; };
  const stops = [0, ...[furthest("x"), furthest("y")].filter((t) => t > BESIDE_END && t < Math.PI - BESIDE_END).sort((a, b) => a - b), Math.PI];
  // How far a handle reaches for an arc of that turn.
  const reach = (i: number) => (4 / 3) * Math.tan((stops[i + 1]! - stops[i]!) / 4), last = stops.length - 1;
  left[left.length - 1] = { ...l, out: whole(add(l, ahead(0), reach(0))) };
  right[0] = { ...r, in: whole(add(r, ahead(Math.PI), -reach(last - 1))) };
  return stops.slice(1, -1).map((t, i) => { const p = place(t), w = ahead(t); return { ...whole(p), in: whole(add(p, w, -reach(i))), out: whole(add(p, w, reach(i + 1))) }; });
}
/** A furthest place that lies this near the half circle's own ends, in radians, needs no point beside them. */
const BESIDE_END = 0.2;

export const turned = (nodes: readonly Node[]): Node[] => [...nodes].reverse().map(({ in: a, out: b, ...p }) => ({ ...p, ...(b && { in: b }), ...(a && { out: a }) }));
const area = (nodes: readonly Pt[]) => nodes.reduce((n, p, i) => { const q = nodes[(i + 1) % nodes.length]!; return n + p.x * q.y - q.x * p.y; }, 0);

/** The side a way turns to; an error where it turns to both, or to none. */
function inward(way: readonly Piece[], closed: boolean): "left" | "right" {
  const turn = (a: Pt, b: Pt) => Math.atan2(cross(a, b), dot(a, b));
  // Every curve in a few steps: half a turn at once would be one to either side.
  const bends = way.flatMap((p, i) => { const next = way[i + 1] ?? (closed ? way[0] : undefined), ways = [0, 0.25, 0.5, 0.75, 1].map((t) => at(p, t).way); return [...ways.slice(1).map((w, k) => turn(ways[k]!, w)), ...(next ? [turn(p.arrives, next.leaves)] : [])]; });
  const sum = (sign: number) => bends.reduce((n, t) => n + Math.max(0, t * sign), 0), left = sum(1) > 2 * ON, right = sum(-1) > 2 * ON;
  if (left === right) throw new Error(left ? "it turns both ways, so it has no outside: write its middle, without the word" : "a straight stroke has no outside: write its middle, or left or right for the side its ink lies on");
  return left ? "left" : "right";
}

/** The outline as a line of places near each other. */
const flat = (nodes: readonly Node[]): Pt[] => nodes.flatMap((a, i) => {
  const b = nodes[(i + 1) % nodes.length]!;
  if (!a.out && !b.in) return [a];
  const p = piecesOf([a, b], false)[0];
  return p ? Array.from({ length: 16 }, (_, k) => at(p, k / 16).p) : [];
});
/** How often the line runs around the place. */
const winds = (line: readonly Pt[], p: Pt) => line.reduce((n, a, i) => { const b = line[(i + 1) % line.length]!; return (a.y > p.y) === (b.y > p.y) || a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x) < p.x ? n : n + (b.y > a.y ? 1 : -1); }, 0);

/** How thick it is at least, straight across the way it goes: around a curve a stroke of thick and thin parts is less than half-way between them. */
const thick = (pen: Pen, way: Pt) => 1 / (way.y ** 2 / pen.upright + way.x ** 2 / pen.level);
/** How much of its thickness a stroke has to have, and how far past it its ink may reach, before it counts as wrong. */
const THIN = 0.65, THICK = 0.35;

/** An error where the ink is not as thick as the pen: the last look at what was drawn, away from ends and corners. */
function proven(shapes: readonly Shape[], way: readonly Piece[], pen: Pen, by: readonly [number, number], closed: boolean, wrong: Wrong): Shape[] {
  const lines = shapes.map((s) => flat(s.nodes)), inked = (p: Pt) => winds(lines[0]!, p) !== 0 && !(lines[1] && winds(lines[1], p) !== 0);
  const N = way.length, ends = closed ? [] : [nib(pen, way[0]!.from), nib(pen, way.at(-1)!.to)];
  // Between the arms of a corner there is less room than the pen is thick, the longer the sharper it is.
  const sharp = way.flatMap((p, i) => {
    const next = way[(i + 1) % N]!, a = nib(pen, p.arrives), b = nib(pen, next.leaves), turn = Math.abs(cross(a, b));
    return (i < N - 1 || closed) && turnOf(p.arrives, next.leaves) !== "on" ? [{ c: nib(pen, p.to), room: Math.max(1.6, dot(a, b) < 0 ? -dot(a, b) / turn + 0.3 : 0), out: Math.min(POINTED + 1, 1.3 / Math.sqrt((1 + dot(unit(a), unit(b))) / 2)) }] : [];
  });
  const places = way.flatMap((piece) => { const n = Math.max(4, Math.ceil(long(piece.from, piece.to) / 12)); return Array.from({ length: n + 1 }, (_, i) => ({ ...at(piece, i / n), piece })); });
  // Whole units say little about a stroke of a few.
  if (Math.min(pen.upright, pen.level) < 4) return [...shapes];
  const one = 1 / Math.min(pen.upright, pen.level), full = Math.max(0, Math.min(THIN, 1 - 2 * one)), shares = [...by.map((k) => k * full + (k ? 0 : Math.sign(by[0] + by[1]) * Math.min(0.5, Math.max(0.05, one)))), ((by[0] + by[1]) / 2) * full];
  for (const { p, way: w, piece } of places) {
    if (ends.some((e) => long(e, nib(pen, p)) < 0.8) || sharp.some(({ c, room }) => long(c, nib(pen, p)) < room)) continue;
    if (shares.some((k) => !inked(add(p, { x: -w.y, y: w.x }, k * thick(pen, w))))) throw wrong("the stroke does not come out as thick as it should; give the way a point more there, or draw it as two strokes", piece.from, piece.to);
  }
  const limit = Math.max(...by.map(Math.abs)) + THICK + 2 * one, line = places.map(({ p }) => nib(pen, p));
  for (const p of lines.flat()) {
    const q = nib(pen, p);
    if (ends.some((e) => long(e, q) < 1.6) || sharp.some(({ c, out }) => long(c, q) < out)) continue;
    // To the lines between the places: these lie apart further than a thin stroke is thick.
    const far = nearest(line, q);
    if (far[0] > limit) { const { piece } = places[far[1]]!; throw wrong("the stroke comes out thicker than it should; give the way a point more there, or draw it as two strokes", piece.from, piece.to); }
  }
  return [...shapes];
}

/** The place among those written that lies nearest to `p`, as text. */
export const nearestName = (written: readonly Pt[], p: Pt): string => { const { x, y } = written.reduce((a, b) => (long(b, p) < long(a, p) ? b : a)); return `${Math.round(x)},${Math.round(y)}`; };

/** The ink a pen leaves along the way through `nodes`. `written`: the places its text names, for what an error says. */
export function strokeOf(nodes: readonly Node[], pen: Pen, where: Side, closed: boolean, written: readonly Pt[] = nodes, ends: Ends = "nearer"): Shape[] {
  const name = (p: Pt) => nearestName(written, p), round = ends === "round";
  const wrong: Wrong = (what, a, b = a) => new Error(name(a) === name(b) ? `at ${name(a)} ${what}` : `between ${name(a)} and ${name(b)} ${what}`);
  const pieces = piecesOf(nodes, closed);
  if (!pieces.length) throw new Error("a stroke needs two points");
  const side = where === "outside" ? inward(pieces, closed) : where, by = side === "middle" ? [0.5, -0.5] as const : side === "left" ? [1, 0] as const : [0, -1] as const;
  // A curve that rounds one corner stays whole where an edge of it would fold.
  const whole = (p: Piece) => { const folded = p.reach ? by.map((k) => beside(p, pen, k)).filter((spots) => foldsOf(spots).some((b) => b)) : []; return folded.length > 0 && folded.every((spots) => alike(p, spots, pen) ?? cornered(p, spots, pen, [false, false])?.length === 1); };
  const all = pieces.flatMap((p) => (whole(p) ? [p] : atTurns(p))), short = () => wrong("the stroke is too short for two round ends", all[0]!.from, all.at(-1)!.to);
  const way = round && !closed ? flipped(shortened(flipped(shortened(all, pen, short)), pen, short)) : all;
  const [left, right] = by.map((k) => edge(way, pen, k, closed, wrong, ends)) as [Node[], Node[]];
  if (round && !closed) {
    const back = turned(right), first = way[0]!.leaves, end = capped(left, back, way.at(-1)!.arrives), start = capped(back, left, { x: -first.x, y: -first.y });
    return proven([{ ink: "add", nodes: [...left, ...end, ...back, ...start] }], way, pen, by, closed, wrong);
  }
  if (!closed) return proven([{ ink: "add", nodes: [...left, ...turned(right)] }], way, pen, by, closed, wrong);
  const [one, two] = [left, right].map((e) => area(flat(e))) as [number, number], [outer, inner] = Math.abs(one) > Math.abs(two) ? [left, right] : [right, left];
  if (inner.length < 2 || one * two <= 0) throw new Error("the stroke is so thick that nothing is open inside, or its way crosses itself");
  return proven([{ ink: "add", nodes: outer }, { ink: "cut", nodes: inner }], way, pen, by, closed, wrong);
}

/** A closed outline with its inside taken out, so that a stroke of even thickness is left. */
export const ringOf = (nodes: readonly Node[], pen: Pen, written: readonly Pt[] = nodes): Shape[] => strokeOf(nodes, pen, area(nodes) > 0 ? "left" : "right", true, written);
