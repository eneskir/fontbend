/**
 * The line down the middle of a letter's strokes, for machines that draw with a pen, a laser or a blade. The ink is
 * thinned to a line one cell wide, each place on it is put halfway between the stroke's two edges, and where strokes
 * meet they are set as a hand would: one runs through, the others end on it, a corner is a corner.
 */
import { fitted, type Curve } from "./fit";
import { segments, type Glyph, type Segment } from "./glyf";
import { pointAt, united } from "./planar";
import type { Pt } from "./svg";

/** A stroke drawn without lifting the pen; `closed`: it ends where it starts. */
export type Stroke = { readonly curves: readonly Curve[]; readonly closed: boolean };

const minus = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const plus = (a: Pt, b: Pt, by = 1): Pt => ({ x: a.x + b.x * by, y: a.y + b.y * by });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (p: Pt): Pt => { const n = Math.hypot(p.x, p.y) || 1; return { x: p.x / n, y: p.y / n }; };
/** The turn from one way to another, in radians. */
const angle = (a: Pt, b: Pt) => Math.abs(Math.atan2(a.x * b.y - a.y * b.x, dot(a, b)));
const mean = (ps: readonly Pt[]): Pt => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });

/** The letter's edge as straight pieces, x0 y0 x1 y1 each. */
type Edges = Float64Array;
const PIECES = 6;
const edgesOf = (contours: readonly (readonly Segment[])[]): Edges => Float64Array.from(contours.flatMap((c) => c.flatMap((s) => {
  const n = s.cx === null ? 1 : PIECES;
  return Array.from({ length: n }, (_, k) => { const a = pointAt(s, k / n), b = pointAt(s, (k + 1) / n); return far(a, b) > 1e-6 ? [a.x, a.y, b.x, b.y] : []; }).flat();
})));

/** How far a place is from the edge. */
function near(p: Pt, e: Edges): number {
  let best = Infinity;
  for (let i = 0; i < e.length; i += 4) {
    const ax = e[i]!, ay = e[i + 1]!, dx = e[i + 2]! - ax, dy = e[i + 3]! - ay, t = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy) / (dx * dx + dy * dy))), x = ax + t * dx - p.x, y = ay + t * dy - p.y;
    best = Math.min(best, x * x + y * y);
  }
  return Math.sqrt(best);
}
/** How far the edge is from `p` along `way`. */
function reach(p: Pt, way: Pt, e: Edges): number {
  let best = Infinity;
  for (let i = 0; i < e.length; i += 4) {
    const ax = e[i]! - p.x, ay = e[i + 1]! - p.y, dx = e[i + 2]! - e[i]!, dy = e[i + 3]! - e[i + 1]!, det = way.x * dy - way.y * dx;
    if (Math.abs(det) < 1e-9) continue;
    const s = (ax * way.y - ay * way.x) / det;
    if (s < -1e-9 || s > 1 + 1e-9) continue;
    const t = (ax * dy - ay * dx) / det;
    if (t > 0 && t < best) best = t;
  }
  return best;
}
/** Whether `p` is in the ink: a line from it leaves the ink once more than it enters. */
function inside(p: Pt, way: Pt, e: Edges): boolean {
  let cut = 0;
  for (let i = 0; i < e.length; i += 4) {
    const ax = e[i]! - p.x, ay = e[i + 1]! - p.y, bx = e[i + 2]! - p.x, by = e[i + 3]! - p.y, a = way.x * ay - way.y * ax, b = way.x * by - way.y * bx;
    if (a > 0 !== b > 0 && (ax * b - bx * a) * way.x + (ay * b - by * a) * way.y > 0 === b > a) cut++;
  }
  return cut % 2 === 1;
}

/** The letter's own sharp corners: where its edge turns at once and also seen over `span` on either side, so that neither a rough edge nor a tight bend has one. */
const TIP = 1.2, NICK = 0.6;
function tipsOf(contours: readonly (readonly Segment[])[], span: number): Pt[] {
  return contours.flatMap((c) => {
    const e = edgesOf([c]), n = e.length / 4, at = (i: number): Pt => ({ x: e[4 * (((i % n) + n) % n)]!, y: e[4 * (((i % n) + n) % n) + 1]! });
    const along = (i: number, step: number) => {
      let p = at(i), left = span;
      for (let k = 1; k <= n; k++) { const q = at(i + k * step), d = far(p, q); if (d >= left) return plus(p, minus(q, p), left / d); left -= d; p = q; }
      return p;
    };
    return Array.from({ length: n }, (_, i) => at(i)).filter((p, i) => angle(minus(p, at(i - 1)), minus(at(i + 1), p)) > NICK && angle(minus(p, along(i, -1)), minus(along(i, 1), p)) > TIP);
  });
}

type Grid = { readonly on: Uint8Array; readonly wide: number; readonly tall: number; readonly at: (i: number) => Pt };
/** Where the first row lies below the ink, in cells: no row runs along a level edge, where two shapes side by side would seem one. */
const ASIDE = 0.7137;
/** The ink as cells, one empty all round. */
function cells(edges: Edges, size: number): Grid {
  let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
  for (let i = 0; i < edges.length; i += 2) { l = Math.min(l, edges[i]!); r = Math.max(r, edges[i]!); b = Math.min(b, edges[i + 1]!); t = Math.max(t, edges[i + 1]!); }
  const wide = Math.ceil((r - l) / size) + 3, tall = Math.ceil((t - b) / size) + 3, on = new Uint8Array(wide * tall), x0 = l - ASIDE * size, y0 = b - ASIDE * size;
  const across: { x: number; way: number }[][] = Array.from({ length: tall }, () => []);
  for (let i = 0; i < edges.length; i += 4) {
    const a = { x: edges[i]!, y: edges[i + 1]! }, e = { x: edges[i + 2]!, y: edges[i + 3]! };
    if (a.y === e.y) continue;
    const up = e.y > a.y, [p, q] = up ? [a, e] : [e, a];
    for (let row = Math.max(0, Math.ceil((p.y - y0) / size)); row < tall && y0 + row * size < q.y; row++) across[row]!.push({ x: p.x + ((y0 + row * size - p.y) / (q.y - p.y)) * (q.x - p.x), way: up ? 1 : -1 });
  }
  across.forEach((cut, row) => {
    cut.sort((m, n) => m.x - n.x);
    let turns = 0;
    cut.forEach((c, i) => {
      turns += c.way;
      if (!turns || i + 1 === cut.length) return;
      for (let col = Math.max(0, Math.ceil((c.x - x0) / size)); col < wide && x0 + col * size < cut[i + 1]!.x; col++) on[row * wide + col] = 1;
    });
  });
  return { on, wide, tall, at: (i) => ({ x: x0 + (i % wide) * size, y: y0 + Math.floor(i / wide) * size }) };
}

/** Thins the ink to lines one cell wide, joined as the ink is (Zhang and Suen, then what can still go one by one). */
function thinned({ on, wide, tall, at }: Grid, edges: Edges, size: number): void {
  const round = [-wide, -wide + 1, 1, wide + 1, wide, wide - 1, -1, -wide - 1];
  const look = (i: number) => round.map((d) => on[i + d]!);
  const known = new Map<number, number>(), depth = (i: number) => { const d = known.get(i) ?? near(at(i), edges); known.set(i, d); return d; };
  /** Whether no cell beside it is clearly deeper in the ink. The end of a line stops there: one at 45 degrees, two cells wide all along, would be eaten whole. */
  const middle = (i: number) => round.every((d) => depth(i + d) < depth(i) + 0.4 * size || !on[i + d]);
  /** Whether the cell's neighbours stay joined without it; the end of a line has one alone and stays. */
  const spare = (i: number, last = false) => {
    const n = look(i);
    let parts = 0;
    for (const k of [0, 2, 4, 6]) { const a = 1 - n[k]!, b = 1 - n[k + 1]!, c = 1 - n[(k + 2) % 8]!; parts += a - a * b * c; }
    const beside = n.reduce((a, b) => a + b, 0);
    return parts === 1 && beside > 1 && (last || beside > 4 || !middle(i));
  };
  let ink: number[] = [];
  // Every other cell first, as on a chessboard: taken in rows, a slanted line would be eaten from its end.
  for (const odd of [0, 1]) for (let i = wide; i < wide * (tall - 1); i++) if (on[i] && ((i % wide) + Math.floor(i / wide)) % 2 === odd) ink.push(i);
  for (let gone = true; gone;) {
    gone = false;
    for (const half of [0, 1]) {
      const loose = ink.filter((i) => {
        const n = look(i), sum = n.reduce((a, b) => a + b, 0);
        if (sum < 2 || sum > 6) return false;
        let turns = 0;
        for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) turns++;
        const [up, , right, , down, , left] = n as [number, number, number, number, number, number, number];
        return turns === 1 && (half ? !(up && right && left) && !(up && down && left) : !(up && right && down) && !(right && down && left));
      });
      // One by one, or a slanted line two cells wide would lose both its sides at once.
      const out = loose.filter((i) => spare(i) && !(on[i] = 0));
      if (out.length) { gone = true; ink = ink.filter((i) => on[i]); }
    }
  }
  for (const i of ink) if (spare(i, true)) on[i] = 0;
}

/** A place where strokes meet or end: its middle, the ink's half width there, and the meeting places it is made of, near which no stroke has a middle of its own. */
type Node = { readonly at: Pt; readonly half: number; readonly room: readonly Disc[] };
type Disc = { readonly at: Pt; readonly half: number };
/** A stretch between two nodes, or a ring of its own with none. */
type Path = { points: Pt[]; from: number; to: number };

/** The thinned ink as places joined by paths. */
function graph({ on, wide, at }: Grid, edges: Edges, size: number): { nodes: Node[]; paths: Path[] } {
  const round = [1, wide, -1, -wide, wide + 1, wide - 1, -wide - 1, -wide + 1], next = (i: number) => round.map((d) => i + d).filter((j) => on[j]);
  const ink: number[] = [];
  on.forEach((v, i) => { if (v) ink.push(i); });
  const node = new Map<number, number>(), nodes: Node[] = [];
  const add = (group: number[]) => { for (const i of group) node.set(i, nodes.length); const half = Math.max(...group.map((i) => near(at(i), edges))); const middle = mean(group.map(at)); nodes.push({ at: middle, half, room: [{ at: middle, half }] }); };
  for (const i of ink) {
    const n = next(i).length;
    if (node.has(i) || n === 2) continue;
    if (n < 2) { add([i]); continue; }
    const group = [i], seen = new Set(group);
    for (let k = 0; k < group.length; k++) for (const j of next(group[k]!)) if (!seen.has(j) && next(j).length > 2) { seen.add(j); group.push(j); }
    add(group);
  }
  const paths: Path[] = [], used = new Set<number>(), pairs = new Set<string>();
  const walk = (from: number, first: number, start: number | null) => {
    const points = [at(first)];
    let last = from, i = first;
    used.add(i);
    for (;;) {
      const ahead = next(i).filter((j) => j !== last), end = ahead.find((j) => node.has(j) && (start === null || points.length > 1 || node.get(j) !== start));
      if (end !== undefined) return { points, to: node.get(end)! };
      const j = ahead.find((k) => !node.has(k) && !used.has(k));
      if (j === undefined) return { points, to: start ?? -1 };
      used.add(j); points.push(at(j)); last = i; i = j;
    }
  };
  for (const [i, k] of node) for (const j of next(i)) {
    if (node.has(j)) {
      const other = node.get(j)!, key = `${Math.min(k, other)} ${Math.max(k, other)}`;
      if (other !== k && !pairs.has(key)) { pairs.add(key); paths.push({ points: [], from: k, to: other }); }
    } else if (!used.has(j)) paths.push({ from: k, ...walk(i, j, k) });
  }
  for (const i of ink) if (!node.has(i) && !used.has(i)) paths.push({ from: -1, ...walk(-1, i, null) });
  // A loop of a few cells is a hole between them, not a stroke.
  return { nodes, paths: paths.filter((p) => p.from < 0 || p.from !== p.to || p.points.length * size > 4 * nodes[p.from]!.half) };
}

/** The places without the steps of the cells they come from. */
function calm(points: readonly Pt[], ring: boolean, rounds: number): Pt[] {
  let now = [...points];
  for (let k = 0; k < rounds; k++) {
    const was = now, n = was.length;
    now = was.map((p, i) => (ring || (i && i < n - 1) ? { x: (was[(i + n - 1) % n]!.x + 2 * p.x + was[(i + 1) % n]!.x) / 4, y: (was[(i + n - 1) % n]!.y + 2 * p.y + was[(i + 1) % n]!.y) / 4 } : p));
  }
  return now;
}

/** Each place halfway between the stroke's edges. Places where a stroke meets another see far edges, and stay. */
function centred(points: readonly Pt[], ring: boolean, edges: Edges): Pt[] {
  const SPAN = 4;
  let now = [...points];
  for (let round = 0; round < 2; round++) {
    const n = now.length, was = now;
    now = was.map((p, i) => {
      const a = was[ring ? (i - SPAN + n) % n : Math.max(0, i - SPAN)]!, b = was[ring ? (i + SPAN) % n : Math.min(n - 1, i + SPAN)]!, way = unit(minus(b, a)), side = { x: -way.y, y: way.x };
      const left = reach(p, side, edges), right = reach(p, { x: -side.x, y: -side.y }, edges), moved = plus(p, side, (left - right) / 2);
      return left + right < 3 * near(moved, edges) ? moved : p;
    });
    now = calm(now, ring, 4);
  }
  return now;
}

const ringAt = (c: Pt, by: number): Pt[] => Array.from({ length: 48 }, (_, k) => ({ x: c.x + by * Math.cos((k * Math.PI) / 24), y: c.y + by * Math.sin((k * Math.PI) / 24) }));

/** Where two lines cross, given as a place and a way each; null when they run alike. */
function crossing(p: Pt, u: Pt, q: Pt, v: Pt): Pt | null {
  const det = u.x * v.y - u.y * v.x;
  if (Math.abs(det) < 0.15) return null;
  return plus(p, u, ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / det);
}

/** Strokes that meet at most this far from straight, in radians, are one that runs through. */
const THROUGH = 0.6;
/** A line that turns by more than this within a stroke and a half's width has a corner there, in radians. */
const SHARP = 0.8;

/** Parts a path at its corners, each a place where two paths meet: where it turns at once and the letter's edge has a corner too. */
function parted(path: Path, nodes: Node[], edges: Edges, tips: readonly Pt[], size: number): Path[] {
  const ring = path.from < 0, n = path.points.length, at = (i: number) => path.points[ring ? ((i % n) + n) % n : i];
  const bends: { i: number; turn: number; half: number }[] = [];
  for (let i = 0; i < n; i++) {
    const half = near(path.points[i]!, edges), k = Math.max(2, Math.ceil((1.5 * half) / size)), [z, a, b, c, d, e] = [i - 3 * k, i - 2 * k, i - k, i + k, i + 2 * k, i + 3 * k].map(at);
    if (!a || !b || !c || !d) continue;
    // Along a round the way turns as much before and after the place as at it.
    const before = z ? angle(minus(a, z), minus(b, a)) : null, after = e ? angle(minus(d, c), minus(e, d)) : null, turn = angle(minus(b, a), minus(d, c)) - 3 * Math.min(before ?? after ?? 0, after ?? before ?? 0);
    if (turn > SHARP / 2 && tips.some((q) => far(q, path.points[i]!) < 2.5 * half + size)) bends.push({ i, turn, half });
  }
  // Bends side by side are one corner, as at a flat apex.
  const groups: { i: number; first: number; last: number; half: number; turn: number }[] = [];
  for (const { i, half, turn } of bends) {
    const c = groups.at(-1);
    if (c && far(at(c.first)!, at(i)!) < 5 * Math.max(half, size)) { c.last = i; c.half = Math.max(c.half, half); c.i = (c.first + i) >> 1; c.turn = Math.max(c.turn, turn); } else groups.push({ i, first: i, last: i, half, turn });
  }
  const corners = groups.filter((c) => c.turn > SHARP);
  if (!corners.length) return [path];
  const marks = corners.map((c) => { nodes.push({ at: at(c.i)!, half: c.half, room: [{ at: at(c.i)!, half: c.half + far(at(c.first)!, at(c.last)!) / 2 }] }); return nodes.length - 1; });
  const cut = (from: number, to: number) => Array.from({ length: to - from - 1 }, (_, k) => at(from + 1 + k)!);
  if (ring) return corners.map((c, k) => { const last = k + 1 === corners.length; return { points: cut(c.i, last ? corners[0]!.i + n : corners[k + 1]!.i), from: marks[k]!, to: marks[last ? 0 : k + 1]! }; });
  return [{ points: cut(-1, corners[0]!.i), from: path.from, to: marks[0]! }, ...corners.map((c, k) => { const last = k + 1 === corners.length; return { points: cut(c.i, last ? n : corners[k + 1]!.i), from: marks[k]!, to: last ? path.to : marks[k + 1]! }; })];
}

/** Whether the line crosses any of the others. */
const crosses = (others: readonly (readonly Pt[])[], line: readonly Pt[]) => {
  const side = (a: Pt, b: Pt, p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0;
  return others.some((o) => o.slice(1).some((b, i) => line.slice(1).some((d, k) => side(o[i]!, b, line[k]!) !== side(o[i]!, b, d) && side(line[k]!, d, o[i]!) !== side(line[k]!, d, b))));
};

/** Places between two ends that run on into each other, on the smooth way from one to the other. */
function bridge(a: Pt, u: Pt, b: Pt, v: Pt): Pt[] {
  const d = far(a, b);
  return [0.25, 0.5, 0.75].map((t) => {
    const s = 1 - t, h0 = s * s * (1 + 2 * t), h1 = t * t * (3 - 2 * t), g0 = t * s * s * d, g1 = t * t * s * d;
    return { x: h0 * a.x + h1 * b.x + g0 * u.x + g1 * v.x, y: h0 * a.y + h1 * b.y + g0 * u.y + g1 * v.y };
  });
}

/** Places about `step` apart along the line. */
function even(points: readonly Pt[], step: number): Pt[] {
  const total = points.slice(1).reduce((s, p, i) => s + far(p, points[i]!), 0), count = Math.max(1, Math.round(total / step)), out = [points[0]!];
  let sum = 0;
  points.slice(1).forEach((p, i) => {
    const from = points[i]!, d = far(p, from);
    while (out.length < count && sum + d >= (out.length * total) / count) out.push(plus(from, minus(p, from), ((out.length * total) / count - sum) / d));
    sum += d;
  });
  return [...out, points.at(-1)!];
}

/** The line as few curves, from one corner to the next. */
function drawnAs(points: readonly Pt[], corners: ReadonlySet<Pt>, closed: boolean, em: number): Curve[] {
  const out: Curve[] = [], scaled = (p: Pt, by: number): Pt => ({ x: p.x * by, y: p.y * by }), back = (p: Pt | null) => p && scaled(p, em / 1000), marks = points.flatMap((p, i) => (i && i < points.length - 1 && corners.has(p) ? [i] : []));
  // A ring with no other corner is parted at its furthest points, as type is drawn.
  if (closed && !marks.length) for (const of of [(p: Pt) => p.x, (p: Pt) => -p.x, (p: Pt) => p.y, (p: Pt) => -p.y]) {
    const i = points.reduce((best, p, k) => (of(p) > of(points[best]!) ? k : best), 0);
    if (i && i < points.length - 1 && !marks.includes(i)) marks.push(i);
  }
  [...marks.sort((a, b) => a - b), points.length - 1].reduce((from, to) => {
    const run = points.slice(from, to + 1), a = run[0]!, b = run.at(-1)!, way = unit(minus(b, a));
    const off = (from: Pt, way: Pt, most: number) => run.slice(1, -1).every((p) => Math.abs((p.x - from.x) * way.y - (p.y - from.y) * way.x) < most * em);
    // A straight stroke stays one line though its corner was moved a little; an end that is no corner is on it already.
    const inner = run.length > 3 ? { a: run[1]!, b: run.at(-2)!, way: unit(minus(run.at(-2)!, run[1]!)) } : null, on = (p: Pt) => corners.has(p) || Math.abs((p.x - inner!.a.x) * inner!.way.y - (p.y - inner!.a.y) * inner!.way.x) < 0.0015 * em;
    const direct = run.slice(1).reduce((s, p, i) => s + far(p, run[i]!), 0) < 1.05 * far(a, b);
    if (direct && (off(a, way, 0.001) || (inner && on(a) && on(b) && off(inner.a, inner.way, 0.0015) && off(a, way, 0.012)))) out.push({ from: a, out: null, in: null, to: b });
    else {
      const some = even(run.map((p) => scaled(p, 1000 / em)), 10);
      out.push(...fitted(some.slice(1).map((q, i) => ({ x0: some[i]!.x, y0: some[i]!.y, cx: null, cy: null, x1: q.x, y1: q.y }))).map((c) => ({ from: back(c.from)!, out: back(c.out), in: back(c.in), to: back(c.to)! })));
    }
    return to;
  }, 0);
  return out;
}

/** The line down the middle of a letter's strokes, in a font with `em` units to the em. */
export function centreLines(glyph: Glyph, em: number): Stroke[] {
  const drawn = segments(glyph), contours = united(drawn) ?? drawn, edges = edgesOf(contours);
  if (!edges.length) return [];
  let area = 0, length = 0;
  for (let i = 0; i < edges.length; i += 4) { const [ax, ay, bx, by] = edges.subarray(i, i + 4) as unknown as [number, number, number, number]; area += (ax * by - bx * ay) / 2; length += Math.hypot(bx - ax, by - ay); }
  // A stroke is about as wide as its ink is large for half its edge; five cells across it find its middle.
  const stroke = Math.abs(area) / length, tips = tipsOf(contours, 1.2 * stroke), size = em * Math.min(0.006, Math.max(0.0015, (2 * stroke) / 5 / em)), grid = cells(edges, size);
  thinned(grid, edges, size);
  const { nodes, paths: rough } = graph(grid, edges, size), degree = () => { const d = nodes.map(() => 0); for (const p of rough) if (p.from >= 0) { d[p.from]!++; d[p.to]!++; } return d; };

  const gridNodes = nodes.flatMap((_, i) => (degree()[i] ? [] : [i]));
  // What a corner or a blunt end leaves beside the line goes: a branch that hardly leaves the round of ink there.
  for (let gone = true; gone;) {
    gone = false;
    const d = degree();
    for (const p of [...rough].sort((a, b) => a.points.length - b.points.length)) {
      if (p.from < 0 || p.from === p.to) continue;
      const [end, joint] = d[p.from] === 1 ? [p.from, p.to] : [p.to, p.from];
      if (d[end] !== 1 || d[joint]! < 3 || far(nodes[end]!.at, nodes[joint]!.at) + nodes[end]!.half - nodes[joint]!.half > 0.7 * stroke + size) continue;
      rough.splice(rough.indexOf(p), 1);
      d[end]!--; d[joint]!--;
      gone = true;
    }
  }
  // Two strokes that cross at a slant meet in two places: they are one.
  for (;;) {
    const d = degree(), k = rough.findIndex((p) => p.from >= 0 && p.from !== p.to && d[p.from]! > 2 && d[p.to]! > 2 && far(nodes[p.from]!.at, nodes[p.to]!.at) < 2.2 * Math.max(nodes[p.from]!.half, nodes[p.to]!.half) + size && p.points.length * size < 5 * nodes[p.from]!.half + 2 * size);
    if (k < 0) break;
    const { from, to } = rough[k]!, a = nodes[from]!, b = nodes[to]!, one = nodes.length;
    nodes.push({ at: mean([a.at, b.at]), half: Math.max(a.half, b.half), room: [...a.room, ...b.room] });
    rough.splice(k, 1);
    const across = 6 * nodes[one]!.half;
    rough.forEach((p, i) => { const moved = (n: number) => (n === from || n === to ? one : n); rough[i] = { ...p, from: moved(p.from), to: moved(p.to) }; });
    for (let i = rough.length; i--;) if (rough[i]!.from === one && rough[i]!.to === one && rough[i]!.points.length * size < across) rough.splice(i, 1);
  }
  // A place where a branch went is a place on the line like any other.
  nodes.forEach((node, i) => {
    const at = rough.filter((p) => p.from === i || p.to === i);
    if (at.length === 1 && at[0]!.from === at[0]!.to) rough[rough.indexOf(at[0]!)] = { points: [node.at, ...at[0]!.points], from: -1, to: -1 };
    if (at.length !== 2 || at.some((p) => p.from === p.to)) return;
    const back = (p: Path): Path => ({ points: [...p.points].reverse(), from: p.to, to: p.from }), a = at[0]!.to === i ? at[0]! : back(at[0]!), b = at[1]!.from === i ? at[1]! : back(at[1]!);
    rough.splice(rough.indexOf(at[1]!), 1);
    rough[rough.indexOf(at[0]!)] = { points: [...a.points, node.at, ...b.points], from: a.from, to: b.to };
  });
  // A dot has no line of its own: it is a small ring, halfway from its middle to its edge.
  const dots: Pt[][] = [], kin = nodes.map((_, i) => i), head = (i: number): number => (kin[i] === i ? i : (kin[i] = head(kin[i]!)));
  for (const p of rough) if (p.from >= 0) kin[head(p.from)] = head(p.to);
  const long = nodes.map(() => 0), present = new Set(gridNodes);
  for (const p of rough) if (p.from >= 0) { long[head(p.from)]! += (p.points.length + 1) * size; present.add(p.from); present.add(p.to); }
  for (const root of new Set([...present].map(head))) {
    const members = [...present].filter((i) => head(i) === root), half = Math.max(...members.map((i) => nodes[i]!.half));
    if (long[root]! > 3.2 * half) continue;
    let c = mean(members.map((i) => nodes[i]!.at));
    for (let k = 0; k < 3; k++) for (const way of [{ x: 1, y: 0 }, { x: 0, y: 1 }]) c = plus(c, way, (reach(c, way, edges) - reach(c, { x: -way.x, y: -way.y }, edges)) / 2);
    dots.push(ringAt(c, near(c, edges) / 2));
    for (let i = rough.length; i--;) if (rough[i]!.from >= 0 && head(rough[i]!.from) === root) rough.splice(i, 1);
  }
  const paths = rough.flatMap((p) => parted(p, nodes, edges, tips, size)), meets = nodes.map(() => 0);
  for (const p of paths) if (p.from >= 0) { meets[p.from]!++; meets[p.to]!++; }

  /** One end of a path: where its own line stops short of the meeting place, and the way it goes there. */
  type End = { readonly path: number; readonly last: boolean; readonly half: number; readonly at: Pt; readonly way: Pt };
  const ends = nodes.map((): End[] => []), more = paths.map(() => ({ before: [] as Pt[], after: [] as Pt[] })), corners = new Set<Pt>(), links: Pt[][] = [], joined = new Map<string, End>();
  const lines = paths.map((p, k) => {
    if (p.from < 0) return centred(p.points, true, edges);
    const n = p.points.length, middle = centred(p.points, false, edges), wide = middle.map((q) => near(q, edges));
    /** How many places go at an end, and the stroke's half width there. A free end's line drifts into a corner of the end; near a meeting place it runs between the edges of both strokes. */
    const drift = (last: boolean) => {
      const node = last ? p.to : p.from, some = Math.min(n, Math.ceil((8 * stroke) / size)), places = Array.from({ length: some }, (_, i) => (last ? n - 1 - i : i)), half = [...places.map((i) => wide[i]!)].sort((a, b) => a - b)[some >> 1] ?? nodes[node]!.half;
      const clear = (i: number) => nodes[node]!.room.every((d) => far(middle[i]!, d.at) > 1.2 * d.half + size), first = (test: (i: number) => boolean) => places.findIndex(test);
      const own = meets[node] === 1 ? Math.max(2, first((i) => wide[i]! > 0.88 * half)) : first((i) => wide[i]! < 1.12 * half && clear(i)), count = own < 0 ? first(clear) : own;
      return { count: Math.min(count < 0 ? n : count, (n - 1) >> 1), half };
    };
    const from = drift(false), to = drift(true), points = middle.slice(Math.max(0, from.count), n - Math.max(0, to.count)), halfAt = (last: boolean) => (last ? to : from).half;
    for (const last of [false, true]) {
      const node = last ? p.to : p.from, other = nodes[last ? p.from : p.to]!.at, line = last ? [...points].reverse() : points, start = line[0] ?? nodes[node]!.at, half = halfAt(last);
      const from = (by: number) => { const i = line.findIndex((q) => far(q, start) > by * half); return i < 0 ? line.length - 1 : i; }, back = line[from(meets[node] === 1 ? 1.5 : 3)] ?? other;
      const end = { path: k, last, half, at: start, way: unit(minus(start, far(back, start) > size ? back : other)) };
      // Where the stroke is straight behind its end, it goes on as straight: the last places may already lean to the other stroke, further back the narrower the two part.
      for (const skip of meets[node] === 1 ? [1.5] : [1.5, 4, 7]) {
        const a = from(skip), b = from(skip + 6.5), c = line[a]!, d = line[b]!, way = b - a > 4 ? unit(minus(c, d)) : null, off = (q: Pt) => Math.abs((q.x - d.x) * way!.y - (q.y - d.y) * way!.x);
        if (!way || far(c, d) < (meets[node] === 1 ? 3 : 5) * half || off(start) > (meets[node] === 1 ? 0.3 : 1) * half || !line.slice(a, b).every((q) => off(q) < 0.2 * half)) continue;
        end.at = c; end.way = way;
        if (last) points.splice(points.length - a, a); else points.splice(0, a);
        break;
      }
      ends[node]!.push(end);
    }
    return points;
  });
  const add = (e: End, points: readonly Pt[]) => { if (e.last) more[e.path]!.after.push(...points); else more[e.path]!.before.unshift(...[...points].reverse()); };
  const key = (e: End) => `${e.path} ${e.last}`, join = (a: End, b: End) => { joined.set(key(a), b); joined.set(key(b), a); };

  ends.forEach((all, k) => {
    if (!all.length) return;
    const { at: middle, half, room } = nodes[k]!, wide = Math.max(...room.map((d) => d.half + far(d.at, middle)));
    if (all.length === 1) {
      const e = all[0]!, on = reach(e.at, e.way, edges);
      if (inside(e.at, e.way, edges) && on < 5 * e.half + 3 * size) add(e, [plus(e.at, e.way, on)]);
      return;
    }
    const side = (e: End) => (e.last ? [...lines[e.path]!] : [...lines[e.path]!].reverse());
    const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => ({ a, b, off: Math.PI - angle(a.way, b.way) }))).filter(({ a, b, off }) => off < THROUGH && bridge(a.at, a.way, b.at, { x: -b.way.x, y: -b.way.y }).every((p) => inside(p, a.way, edges))).sort((p, q) => p.off - q.off), free = new Set(all), through: Pt[][] = [];
    for (const { a, b } of pairs) {
      if (!free.has(a) || !free.has(b)) continue;
      free.delete(a); free.delete(b);
      const between = bridge(a.at, a.way, b.at, { x: -b.way.x, y: -b.way.y });
      add(a, between); join(a, b);
      through.push([...side(a), ...between, ...side(b).reverse()]);
    }
    const rest = [...free], close = (p: Pt | null) => p !== null && far(p, middle) < 3 * wide + 2 * size;
    if (through.length) {
      // Two that only touch, as in a narrow x, keep the ink between them.
      through.forEach((line, i) => {
        const before = through.slice(0, i);
        if (!i || crosses(before, line)) return;
        const near = before.flat().flatMap((a) => line.map((b) => [a, b] as const)).reduce((a, b) => (far(...b) < far(...a) ? b : a));
        if (far(...near) > half) links.push([...near]);
      });
      // The others run on till they meet one, the first that can without leaving the ink; then the rest may end on that one too.
      while (rest.length) {
        const across = Float64Array.from(through.flatMap((line) => line.slice(1).flatMap((b, i) => [line[i]!.x, line[i]!.y, b.x, b.y])));
        const spots = through.flatMap((line) => line.slice(1).flatMap((b, i) => [0, 0.25, 0.5, 0.75].map((t) => plus(line[i]!, minus(b, line[i]!), t))));
        const ways = rest.map((e) => ({ e, on: reach(e.at, e.way, across), room: reach(e.at, e.way, edges) + size, close: spots.reduce((a, b) => (far(b, e.at) < far(a, e.at) ? b : a)) })).sort((a, b) => a.on - b.on);
        const { e, on, close } = ways.find((w) => w.on < w.room) ?? ways[0]!, end = on < 4.5 * far(close, e.at) + size ? plus(e.at, e.way, on) : close;
        add(e, [end]);
        through.push([e.at, end]);
        rest.splice(rest.indexOf(e), 1);
      }
      return;
    }
    // A corner, or strokes that all end in one place.
    const spots = rest.flatMap((a, i) => rest.slice(i + 1).map((b) => crossing(a.at, a.way, b.at, b.way))).filter((p): p is Pt => close(p)), tops = rest.map((e) => plus(e.at, e.way, reach(e.at, e.way, edges)));
    if (rest.length === 2 && tops.every(close) && (!spots.length || (angle(rest[0]!.way, rest[1]!.way) < 0.7 && far(tops[0]!, tops[1]!) > 1.3 * half))) {
      // Two strokes that end side by side, as at a flat apex.
      tops.forEach((p, i) => { corners.add(p); add(rest[i]!, [p]); });
      join(rest[0]!, rest[1]!);
      return;
    }
    const wish = spots.length ? mean(spots) : middle, out = unit(minus(wish, middle)), most = reach(middle, out, edges), meet = far(wish, middle) > most ? plus(middle, out, most) : wish;
    corners.add(meet);
    for (const e of rest) add(e, [meet]);
    join(rest[0]!, rest[1]!);
  });

  const whole = paths.map((_, k) => [...more[k]!.before, ...lines[k]!, ...more[k]!.after]), taken = new Set<number>(), strokes: Stroke[] = [];
  const follow = (start: End): { points: Pt[]; closed: boolean } => {
    const points: Pt[] = [];
    for (let e = start; ;) {
      taken.add(e.path);
      const line = e.last ? [...whole[e.path]!].reverse() : whole[e.path]!;
      points.push(...(points.length && line.length && far(points.at(-1)!, line[0]!) < 1e-6 ? line.slice(1) : line));
      const next = joined.get(`${e.path} ${!e.last}`);
      if (!next) return { points, closed: false };
      if (next.path === start.path) return { points, closed: true };
      e = next;
    }
  };
  const put = ({ points, closed }: { points: Pt[]; closed: boolean }) => {
    const line = (closed ? [...points, points[0]!] : points).filter((p, i, all) => !i || far(p, all[i - 1]!) > 1e-6);
    if (line.length > 1) strokes.push({ curves: drawnAs(line, corners, closed, em), closed });
  };
  const all = ends.flat();
  for (const e of all) if (!taken.has(e.path) && !joined.has(key(e))) put(follow(e));
  for (const e of all) if (!taken.has(e.path)) put(follow(e));
  paths.forEach((p, k) => { if (p.from < 0) put({ points: lines[k]!, closed: true }); });
  for (const link of links) put({ points: link, closed: false });
  for (const ring of dots) put({ points: ring, closed: true });
  return strokes;
}
