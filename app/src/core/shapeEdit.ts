/**
 * What the Draw view does to a letter's shapes (core/shapes): points and handles moved, added and removed, shapes made,
 * turned over, resized and set apart. Every function gives new shapes and leaves the ones it was given; every
 * coordinate it gives is whole.
 */
import { along, turn as angle } from "./fit";
import { pointAt } from "./planar";
import type { Segment } from "./glyf";
import { edgeOf, inkOf, type Drawn, type Node, type Shape } from "./shapes";
import type { Pt } from "./svg";
import type { Tweak } from "./tweak";

/** A point of a letter: its shape's place in the list, and its own in that shape. */
export type Spot = { readonly shape: number; readonly node: number };
/** A sharp point has no handles, a free one has handles that go their own ways, a smooth one keeps them on one line. */
export type Turn = "sharp" | "free" | "smooth";
export type Box = { readonly l: number; readonly b: number; readonly r: number; readonly t: number };

const n = Math.round;
const whole = (p: Pt): Pt => ({ x: n(p.x), y: n(p.y) });
const plus = (p: Pt, x: number, y: number): Pt => ({ x: n(p.x + x), y: n(p.y + y) });
const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const withAt = <T>(list: readonly T[], at: number, item: T): T[] => [...list.slice(0, at), item, ...list.slice(at)];

/** The node with each of its places put through `to`. */
const mapped = (node: Node, to: (p: Pt) => Pt): Node => ({ ...node, ...to(node), ...(node.in && { in: to(node.in) }), ...(node.out && { out: to(node.out) }) });
const withNode = (shapes: readonly Shape[], { shape, node }: Spot, change: (at: Node, all: readonly Node[]) => Node): Shape[] =>
  shapes.map((s, i) => (i === shape ? { ...s, nodes: s.nodes.map((p, k) => (k === node ? change(p, s.nodes) : p)) } : s));
/** The node without its handles. */
const bare = ({ x, y }: Node): Node => ({ x, y });

/** The points moved, each with its handles. */
export function moveNodes(shapes: readonly Shape[], spots: readonly Spot[], x: number, y: number): Shape[] {
  return shapes.map((s, i) => {
    const own = new Set(spots.filter((p) => p.shape === i).map((p) => p.node));
    return own.size ? { ...s, nodes: s.nodes.map((p, k) => (own.has(k) ? mapped(p, (q) => plus(q, x, y)) : p)) } : s;
  });
}

/** One handle moved to `to`; a smooth point's other handle turns with it and keeps its length. */
export function moveHandle(shapes: readonly Shape[], spot: Spot, side: "in" | "out", to: Pt): Shape[] {
  return withNode(shapes, spot, (at, all) => {
    // Drawn back into its point, a handle has no direction to turn the other one to.
    if (!at.smooth || !far(at, whole(to))) return { ...at, [side]: whole(to) };
    const other = side === "in" ? "out" : "in", opposite = at[other];
    if (opposite) {
      const reach = far(at, opposite), length = far(at, to) || 1;
      return { ...at, [side]: whole(to), [other]: { x: n(at.x - ((to.x - at.x) / length) * reach), y: n(at.y - ((to.y - at.y) / length) * reach) } };
    }
    // The other side runs straight: the handle stays on that line.
    const next = all[(spot.node + (side === "in" ? 1 : all.length - 1)) % all.length]!, way = far(at, next) || 1;
    const wx = (at.x - next.x) / way, wy = (at.y - next.y) / way, along = Math.max(0, (to.x - at.x) * wx + (to.y - at.y) * wy);
    return { ...at, [side]: { x: n(at.x + wx * along), y: n(at.y + wy * along) } };
  });
}

/** Whether the point is sharp, free or smooth. */
export const turnOf = (node: Node): Turn => (node.smooth ? "smooth" : node.in || node.out ? "free" : "sharp");

/** The point made sharp, free or smooth; handles it lacks reach a third of the way to its neighbours. */
export function setTurn(shapes: readonly Shape[], spot: Spot, turn: Turn): Shape[] {
  return withNode(shapes, spot, (at, all) => {
    if (turn === "sharp") return bare(at);
    const before = all[(spot.node + all.length - 1) % all.length]!, after = all[(spot.node + 1) % all.length]!;
    if (turn === "free") {
      const toward = (p: Pt): Pt => ({ x: n(at.x + (p.x - at.x) / 3), y: n(at.y + (p.y - at.y) / 3) });
      return { ...bare(at), in: at.in ?? toward(before), out: at.out ?? toward(after) };
    }
    // Along the way from one neighbour to the other, or along the handles where it has them.
    const ring = far(before, after) === 0; // both neighbours are one point: its handles tell the way
    const a = at.in ?? ((ring && before.out) || before), b = at.out ?? ((ring && after.in) || after), way = far(a, b) || 1, wx = (b.x - a.x) / way, wy = (b.y - a.y) / way;
    const back = at.in ? far(at, at.in) : far(at, before) / 3, on = at.out ? far(at, at.out) : far(at, after) / 3;
    return { ...bare(at), in: { x: n(at.x - wx * back), y: n(at.y - wy * back) }, out: { x: n(at.x + wx * on), y: n(at.y + wy * on) }, smooth: true };
  });
}

/** The four points of the cubic from node `i` of the shape to the next. */
function cubic({ nodes }: Shape, i: number): readonly [Pt, Pt, Pt, Pt] {
  const a = nodes[i]!, b = nodes[(i + 1) % nodes.length]!;
  return [a, a.out ?? a, b.in ?? b, b];
}
const between = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** A new point on the edge after `spot`, `t` of the way to the next; the edge keeps its form. */
export function addNode(shapes: readonly Shape[], { shape, node }: Spot, t: number): Shape[] {
  return shapes.map((s, i) => {
    if (i !== shape) return s;
    const [p0, p1, p2, p3] = cubic(s, node), next = (node + 1) % s.nodes.length, straight = !s.nodes[node]!.out && !s.nodes[next]!.in;
    if (straight) return { ...s, nodes: withAt(s.nodes, node + 1, whole(between(p0, p3, t))) };
    const a = between(p0, p1, t), b = between(p1, p2, t), c = between(p2, p3, t), d = between(a, b, t), e = between(b, c, t);
    const nodes = s.nodes.map((p, k): Node => ({ ...p, ...(k === node && { out: whole(a) }), ...(k === next && { in: whole(c) }) }));
    return { ...s, nodes: withAt(nodes, node + 1, { ...whole(between(d, e, t)), in: whole(d), out: whole(e), smooth: true }) };
  });
}

/** Where on the shapes' edges the point `p` is nearest, the topmost shape first where two are as near; null without shapes. */
export function nearestEdge(shapes: readonly Shape[], p: Pt): (Spot & { readonly t: number; readonly far: number }) | null {
  let best: (Spot & { t: number; far: number }) | null = null;
  shapes.forEach((s, shape) => s.nodes.forEach((_, node) => {
    if (s.nodes.length < 2) return;
    const [p0, p1, p2, p3] = cubic(s, node);
    // Along a straight edge as addNode divides it.
    const straight = !s.nodes[node]!.out && !s.nodes[(node + 1) % s.nodes.length]!.in;
    const at = (t: number) => { if (straight) return between(p0, p3, t); const a = between(p0, p1, t), b = between(p1, p2, t), c = between(p2, p3, t); return between(between(a, b, t), between(b, c, t), t); };
    let near = 0;
    for (let i = 1; i <= 24; i++) if (far(at(i / 24), p) < far(at(near), p)) near = i / 24;
    for (let step = 1 / 48; step > 1e-4; step /= 2) for (const t of [near - step, near + step]) if (t >= 0 && t <= 1 && far(at(t), p) < far(at(near), p)) near = t;
    const d = far(at(near), p);
    if (!best || d <= best.far) best = { shape, node, t: near, far: d };
  }));
  return best;
}

/** The handles of one curve in place of those from node `from` to node `to`, as near to them as one gets; null where all of them are straight or none fits. */
function rejoined(s: Shape, from: number, to: number): { readonly out: Pt; readonly in: Pt } | null {
  const { nodes } = s, count = nodes.length, places: Pt[] = [], a = nodes[from]!, b = nodes[to]!;
  let bent = false;
  for (let i = from; i !== to; i = (i + 1) % count) {
    const [p0, p1, p2, p3] = cubic(s, i), curved = !!nodes[i]!.out || !!nodes[(i + 1) % count]!.in;
    bent ||= curved;
    for (let k = 1; k <= 12; k++) { const t = k / 12, u = between(p0, p1, t), v = between(p1, p2, t), w = between(p2, p3, t); places.push(curved ? between(between(u, v, t), between(v, w, t), t) : between(p0, p3, t)); }
  }
  places.pop();
  if (!bent) return null;
  const way = (p: Pt, q: Pt): Pt => { const l = far(p, q) || 1; return { x: (q.x - p.x) / l, y: (q.y - p.y) / l }; };
  const leave = way(a, a.out && far(a, a.out) ? a.out : places[0]!), arrive = way(b.in && far(b, b.in) ? b.in : places.at(-1)!, b);
  const { curve } = along(places, a, leave, b, arrive);
  return curve?.out && curve.in && angle(leave, way(a, curve.out)) < 0.1 ? { out: whole(curve.out), in: whole(curve.in) } : null;
}

/** The shapes without these points, the edge as near to where it was as it gets without them; a shape left with nothing inside it goes too. */
export function removeNodes(shapes: readonly Shape[], spots: readonly Spot[]): Shape[] {
  return shapes.flatMap((s, i) => {
    const own = new Set(spots.filter((p) => p.shape === i).map((p) => p.node));
    if (!own.size) return [s];
    const kept = s.nodes.flatMap((_, k) => (own.has(k) ? [] : [k])), changed = s.nodes.map((p): Node => p);
    if (kept.length > 1) kept.forEach((from, k) => {
      const to = kept[(k + 1) % kept.length]!;
      if ((from + 1) % s.nodes.length === to) return;
      const one = rejoined(s, from, to);
      if (one) { changed[from] = { ...changed[from]!, out: one.out }; changed[to] = { ...changed[to]!, in: one.in }; }
    });
    const nodes = kept.map((k) => changed[k]!);
    return nodes.length > 2 || (nodes.length === 2 && nodes.some((p) => p.in || p.out)) ? [{ ...s, nodes }] : [];
  });
}

const boxFrom = (a: Pt, b: Pt): Box => ({ l: Math.min(a.x, b.x), b: Math.min(a.y, b.y), r: Math.max(a.x, b.x), t: Math.max(a.y, b.y) });

/** A rectangle between two corners. */
export function rectangle(ink: Shape["ink"], from: Pt, to: Pt): Shape {
  const { l, b, r, t } = boxFrom(whole(from), whole(to));
  return { ink, nodes: [{ x: l, y: b }, { x: r, y: b }, { x: r, y: t }, { x: l, y: t }] };
}

/** The handle's length, as a share of the radius, that brings four cubic curves nearest to a circle. */
const ROUND = 0.5523;

/** An oval between two corners. */
export function oval(ink: Shape["ink"], from: Pt, to: Pt): Shape {
  const { l, b, r, t } = boxFrom(from, to), x = (l + r) / 2, y = (b + t) / 2, rx = (r - l) / 2, ry = (t - b) / 2;
  return { ink, nodes: ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([i, j]) => {
    const at = { x: x + i * rx, y: y + j * ry }, hx = -j * rx * ROUND, hy = i * ry * ROUND;
    return { ...whole(at), in: plus(at, -hx, -hy), out: plus(at, hx, hy), smooth: true };
  }) };
}

/** The box around the shapes' edges, curves at their real reach; null when there is nothing. */
export const boxOf = (shapes: readonly Shape[]): Box | null => around(shapes.flatMap(edgeOf));

const boxes = new WeakMap<readonly Shape[], Box | null>();
/** The box around the ink the shapes leave: what is cut away takes no room. */
export function inkBoxOf(shapes: readonly Shape[]): Box | null {
  let box = boxes.get(shapes);
  if (box === undefined) boxes.set(shapes, box = measured(shapes));
  return box;
}
function measured(shapes: readonly Shape[]): Box | null {
  const ink = shapes.some((s) => s.ink === "cut") ? inkOf(shapes) : null;
  return ink ? around(ink.flat()) : boxOf(shapes.filter((s) => s.ink === "add"));
}

function around(edges: readonly Segment[]): Box | null {
  const points = edges.flatMap((e) => {
    // A quadratic curve reaches furthest at an end or where it turns back.
    const back = (a: number, c: number | null, b: number) => (c === null || a - 2 * c + b === 0 ? 0 : Math.min(1, Math.max(0, (a - c) / (a - 2 * c + b))));
    return [0, 1, back(e.x0, e.cx, e.x1), back(e.y0, e.cy, e.y1)].map((t) => pointAt(e, t));
  });
  if (!points.length) return null;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { l: n(Math.min(...xs)), b: n(Math.min(...ys)), r: n(Math.max(...xs)), t: n(Math.max(...ys)) };
}

/** The shape stretched from one box into another. */
export function resized(shape: Shape, from: Box, to: Box): Shape {
  const x = from.r > from.l ? (to.r - to.l) / (from.r - from.l) : 1, y = from.t > from.b ? (to.t - to.b) / (from.t - from.b) : 1;
  return { ...shape, nodes: shape.nodes.map((p) => mapped(p, (q) => ({ x: n(to.l + (q.x - from.l) * x), y: n(to.b + (q.y - from.b) * y) }))) };
}

/** The shapes turned over inside the box around them, left to right or top to bottom. */
export function flipped(shapes: readonly Shape[], way: "across" | "down"): Shape[] {
  const box = boxOf(shapes);
  if (!box) return [...shapes];
  return shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => mapped(p, (q) => (way === "across" ? { x: box.l + box.r - q.x, y: q.y } : { x: q.x, y: box.b + box.t - q.y }))) }));
}

/** The shape at `from` moved to place `to` in the order the shapes are applied. */
export const reordered = (shapes: readonly Shape[], from: number, to: number): Shape[] => withAt(shapes.filter((_, i) => i !== from), to, shapes[from]!);

/** The letter with a single-letter change (core/tweak) drawn into its shapes. */
export function tweaked({ shapes, advance }: Drawn, t: Tweak): Drawn {
  const y = t.size / 100, x = y * (t.width / 100);
  return { advance: Math.max(0, n(advance * x) + t.left + t.right), shapes: shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => mapped(p, (q) => ({ x: n(q.x * x) + t.left, y: n(q.y * y) + t.up }))) })) };
}

/** The room on both sides of the letter's ink; null for a letter without ink. */
export function roomOf({ shapes, advance }: Drawn): { readonly left: number; readonly right: number } | null {
  const box = inkBoxOf(shapes);
  return box && { left: n(box.l), right: n(advance - box.r) };
}

/** The letter with `value` as the room on one side; the ink keeps its form, and the other side its room. */
export function setRoom(drawn: Drawn, side: "left" | "right", value: number): Drawn {
  const room = roomOf(drawn);
  if (!room) return drawn;
  const by = n(value) - room[side], advance = Math.max(0, drawn.advance + by);
  return { advance, shapes: side === "right" ? drawn.shapes : drawn.shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => mapped(p, (q) => plus(q, by, 0))) })) };
}
