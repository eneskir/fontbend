/**
 * A stroke that gets thinner, or thicker, on its way: as thick as one pen where it starts and as another where it
 * ends, evenly from the one to the other. It runs on without a corner, so its two edges are curves fitted to the
 * places the changing pen leaves.
 */
import { along } from "../core/fit";
import type { Node, Shape } from "../core/shapes";
import type { Pt } from "../core/svg";
import { across, at, atTurns, capped, cutOff, dot, flipped, long, nearestName, piecesOf, shortened, sub, turned, turnOf, unit, type Ends, type Pen, type Piece, type Side, type Spot } from "./stroke";

const STEPS = 32;
/** How far an edge may lie from the places it is drawn to, in thousandths of an em. */
const OFF = 1;
/** An edge that runs this near to level or upright where two of its curves meet runs exactly so there, as a share of its way. */
const LEVEL = 0.04;

const mixed = (a: Pen, b: Pen, t: number): Pen => ({ upright: a.upright + (b.upright - a.upright) * t, level: a.level + (b.level - a.level) * t, inside: 0 });
const snapped = (w: Pt): Pt => (Math.abs(w.y) < LEVEL ? { x: Math.sign(w.x), y: 0 } : Math.abs(w.x) < LEVEL ? { x: 0, y: Math.sign(w.y) } : w);

/** The few curves through the places of one piece of an edge. */
function curves(spots: readonly Spot[], deep = 0): Piece[] {
  const a = spots[0]!, d = spots.at(-1)!, { curve, off } = along(spots.slice(1, -1).map(({ p }) => p), a.p, a.way, d.p, d.way);
  if (curve?.out && curve.in && (off <= OFF || deep > 2 || spots.length < 8)) return [{ from: a.p, to: d.p, leaves: a.way, arrives: d.way, reach: [long(a.p, curve.out), long(curve.in, d.p)] }];
  if (spots.length < 8) return [{ from: a.p, to: d.p, leaves: a.way, arrives: d.way, reach: null }];
  const half = spots.length >> 1;
  return [...curves(spots.slice(0, half + 1), deep + 1), ...curves(spots.slice(half), deep + 1)];
}

/** The ink along the way through `nodes`, from the thickness of `pen` to that of `last`. */
export function taperedOf(nodes: readonly Node[], pen: Pen, last: Pen, where: Side, ends: Ends, written: readonly Pt[] = nodes): Shape[] {
  if (where === "outside") throw new Error("a stroke that gets thinner is written by its middle, or its left or right edge");
  const pieces = piecesOf(nodes, false);
  if (!pieces.length) throw new Error("a stroke needs two points");
  const corner = pieces.slice(1).find((p, i) => turnOf(pieces[i]!.arrives, p.leaves) !== "on");
  if (corner) throw new Error(`at ${nearestName(written, corner.from)} the way has a corner; a stroke that gets thinner has none: draw it as two strokes`);
  const short = () => new Error("the stroke is too short for two round ends"), all = pieces.flatMap(atTurns);
  const way = ends === "round" ? flipped(shortened(flipped(shortened(all, last, short)), pen, short)) : all;
  // How far along the whole way each place lies.
  const places = way.map((piece) => Array.from({ length: STEPS + 1 }, (_, i) => at(piece, i / STEPS)));
  let gone = 0;
  const upTo = places.map((ps) => ps.map(({ p }, i) => (i ? (gone += long(ps[i - 1]!.p, p)) : gone))), edge = (by: number): Node[] => {
    const spots = places.map((ps, k) => ps.map(({ p, way: w }, i) => { const a = across(mixed(pen, last, upTo[k]![i]! / gone), w); return { x: p.x + a.x * by, y: p.y + a.y * by }; }));
    const line = spots.flatMap((s, k) => (k ? s.slice(1) : s)), ways = line.map((_, i) => unit(sub(line[Math.min(line.length - 1, i + 1)]!, line[Math.max(0, i - 1)]!)));
    const chains = spots.map((s, k): Spot[] => s.map((p, i) => ({ p, way: i % STEPS ? ways[k * STEPS + i]! : snapped(ways[k * STEPS + i]!) })));
    chains.forEach((c, k) => { if (by && c.some(({ p }, i) => i > 0 && dot(sub(p, c[i - 1]!.p), places[k]![i]!.way) < -1e-6)) throw new Error(`between ${nearestName(written, way[k]!.from)} and ${nearestName(written, way[k]!.to)} the curve is tighter than the stroke is thick`); });
    if (ends !== "round" && ends !== "across") {
      const back = (c: readonly Spot[]): Spot[] => [...c].reverse().map(({ p, way: w }) => ({ p, way: { x: -w.x, y: -w.y } })), room = () => new Error("the stroke is thicker than there is room for");
      const lastOne = cutOff(chains.at(-1)!, way.at(-1)!.to, way.at(-1)!.arrives, ends);
      if (!lastOne) throw room();
      chains[chains.length - 1] = lastOne;
      const start = way[0]!, firstOne = cutOff(back(chains[0]!), start.from, { x: -start.leaves.x, y: -start.leaves.y }, ends);
      if (!firstOne) throw room();
      chains[0] = back(firstOne);
    }
    const out: { -readonly [K in keyof Node]: Node[K] }[] = [], whole = (p: Pt): Pt => ({ x: Math.round(p.x), y: Math.round(p.y) });
    for (const [k, c] of chains.entries()) for (const p of way[k]!.reach ? curves(c) : [{ from: c[0]!.p, to: c.at(-1)!.p, leaves: c[0]!.way, arrives: c.at(-1)!.way, reach: null } as Piece]) {
      const from = whole(p.from), before = out.at(-1), handle = p.reach && { out: whole({ x: p.from.x + p.leaves.x * p.reach[0], y: p.from.y + p.leaves.y * p.reach[0] }) };
      if (before && before.x === from.x && before.y === from.y) Object.assign(before, handle ?? {}); else out.push({ ...from, ...handle });
      out.push({ ...whole(p.to), ...(p.reach && { in: whole({ x: p.to.x - p.arrives.x * p.reach[1], y: p.to.y - p.arrives.y * p.reach[1] }) }) });
    }
    return out;
  };
  const by = where === "middle" ? [0.5, -0.5] as const : where === "left" ? [1, 0] as const : [0, -1] as const, left = edge(by[0]), back = turned(edge(by[1]));
  if (ends !== "round") return [{ ink: "add", nodes: [...left, ...back] }];
  const first = way[0]!.leaves, end = capped(left, back, way.at(-1)!.arrives), start = capped(back, left, { x: -first.x, y: -first.y });
  return [{ ink: "add", nodes: [...left, ...end, ...back, ...start] }];
}
