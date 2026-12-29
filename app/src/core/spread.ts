/**
 * A change drawn on one letter, on the others: where a letter's edge ran as the changed edge ran before, it takes the
 * new edge. Only the points that changed count, with the lines or curves they hang on, so a foot rounded on n is found
 * on h, whose stem is longer. Stems differ by a few units from letter to letter; the new points stretch with them.
 */
import type { Node, Shape } from "./shapes";
import type { Pt } from "./svg";

/** One changed run of a contour: its points before and after, and the points left as they were on either side, null where the whole contour changed. */
export type Change = { readonly ink: Shape["ink"]; readonly was: readonly Node[]; readonly now: readonly Node[]; readonly before: Node | null; readonly after: Node | null; /** Which way round its contour goes. */ readonly way: number };
export type Changes = { readonly list: readonly Change[]; /** The new letter's points that did not change. */ readonly kept: ReadonlySet<Node> };

const minus = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const long = (p: Pt) => Math.hypot(p.x, p.y);
const near = (a: Pt, b: Pt, reach: number) => long(minus(a, b)) <= reach;
/** How far a length may be off and still count as the same: 4 units, or an eighth of it, as a capital's stem is of a small letter's. */
const slack = (length: number) => Math.max(4, length / 8);
const moved = (p: Pt, by: Pt): Pt => ({ x: Math.round(p.x + by.x), y: Math.round(p.y + by.y) });
const movedNode = (n: Node, by: Pt): Node => ({ ...n, ...moved(n, by), ...(n.in && { in: moved(n.in, by) }), ...(n.out && { out: moved(n.out, by) }) });
const sameSide = (a: Pt | undefined, b: Pt | undefined, by: Pt) => (a && b ? near({ x: a.x + by.x, y: a.y + by.y }, b, 1.5) : !a && !b);
/** Whether `b` is `a` moved by `by`, handles too. */
const alike = (a: Node, b: Node, by: Pt) => sameSide(a, b, by) && sameSide(a.in, b.in, by) && sameSide(a.out, b.out, by);

/** How far the letter as a whole was moved, as a new room on its left does: the way most points went. */
function shiftOf(was: readonly Shape[], now: readonly Shape[]): Pt {
  const votes = new Map<string, { by: Pt; n: number }>(), to = now.flatMap((s) => s.nodes);
  for (const a of was.flatMap((s) => s.nodes)) for (const b of to) {
    const by = minus(b, a);
    if (by.y || !alike(a, b, by)) continue;
    const vote = votes.get(String(by.x)) ?? { by, n: 0 };
    vote.n++;
    votes.set(String(by.x), vote);
  }
  const none = votes.get("0")?.n ?? 0, best = [...votes.values()].reduce((a, b) => (b.n > a.n ? b : a), { by: { x: 0, y: 0 }, n: none });
  return best.by;
}

/** The points two contours share, in order, as pairs of places; both start on a shared one. */
function shared(a: readonly Node[], b: readonly Node[], by: Pt): [number, number][] {
  const best = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i]![j] = alike(a[i]!, b[j]!, by) ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (alike(a[i]!, b[j]!, by) && best[i]![j] === best[i + 1]![j + 1]! + 1) pairs.push([i++, j++]);
    else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}
/** Which way round a contour goes: 1 or -1. */
const wayOf = (nodes: readonly Node[]) => (nodes.reduce((sum, a, i) => { const b = nodes[(i + 1) % nodes.length]!; return sum + a.x * b.y - b.x * a.y; }, 0) < 0 ? -1 : 1);
/** A contour's points the other way round, each with the one it was made of. */
const turned = (nodes: readonly Node[]): Map<Node, Node> => new Map([...nodes].reverse().map((n) => { const { in: arrives, out: leaves, ...rest } = n; return [{ ...rest, ...(leaves && { in: leaves }), ...(arrives && { out: arrives }) }, n]; }));

/** Points along a contour: its own, and three on every curve or line between two of them. */
const along = (nodes: readonly Node[]): Pt[] => nodes.flatMap((a, i) => {
  const b = nodes[(i + 1) % nodes.length]!, c = a.out ?? a, d = b.in ?? b;
  return [a, ...[0.25, 0.5, 0.75].map((t) => { const u = 1 - t, at = (k: "x" | "y") => u * u * u * a[k] + 3 * u * u * t * c[k] + 3 * u * t * t * d[k] + t * t * t * b[k]; return { x: at("x"), y: at("y") }; })];
});
/** How far from the old edge a new point still lies on it, as those of a rounded corner do. */
const ON_EDGE = 60;
/** Whether a contour was drawn anew rather than changed: few of its points stayed, and new ones stand away from the old edge. What they have in common is chance, and its edges are nothing to carry to another letter. */
function redrawn(was: readonly Node[], now: readonly Node[], kept: number, by: Pt): boolean {
  if (kept * 2 >= was.length) return false;
  const edge = along(was).map((p) => ({ x: p.x + by.x, y: p.y + by.y }));
  return now.some((n) => !edge.some((p) => near(p, n, ON_EDGE)));
}
const from = <T>(list: readonly T[], i: number): T[] => [...list.slice(i), ...list.slice(0, i)];

/** What changed between two states of one letter. Shapes that were added or taken away whole are left out. */
export function changesOf(was: readonly Shape[], now: readonly Shape[]): Changes {
  const by = shiftOf(was, now), back = { x: -by.x, y: 0 }, list: Change[] = [], kept = new Set<Node>();
  const left = new Set(was), pairs: [Shape, Shape][] = [], rest: Shape[] = [];
  for (const b of now) {
    let best: Shape | null = null, most = 0;
    for (const a of left) {
      const n = a.ink === b.ink ? a.nodes.filter((p) => b.nodes.some((q) => alike(p, q, by))).length : 0;
      if (n > most) { most = n; best = a; }
    }
    if (best) { left.delete(best); pairs.push([best, b]); } else rest.push(b);
  }
  // A shape changed at every point, such as a dot moved whole, goes with the one that is left over.
  if (rest.length === left.size) [...left].forEach((a, i) => { if (a.ink === rest[i]!.ink) pairs.push([a, rest[i]!]); });
  for (const [a, drawn] of pairs) {
    // Drawn the other way round, a contour's points still follow the old ones'.
    const way = wayOf(a.nodes), own = way === wayOf(drawn.nodes) ? null : turned(drawn.nodes), b = own ? { nodes: [...own.keys()] } : drawn;
    let i = -1, j = -1;
    for (const [k, p] of a.nodes.entries()) { j = b.nodes.findIndex((q) => alike(p, q, by)); if (j >= 0) { i = k; break; } }
    const ours = (nodes: readonly Node[]) => nodes.map((n) => movedNode(n, back));
    if (i < 0) { list.push({ ink: a.ink, was: a.nodes, now: ours(b.nodes), before: null, after: null, way }); continue; }
    const old = from(a.nodes, i), next = from(b.nodes, j), same = shared(old, next, by);
    if (redrawn(old, next, same.length, by)) continue;
    for (const [, k] of same) kept.add(own?.get(next[k]!) ?? next[k]!);
    same.forEach(([o, n], k) => {
      const [o2, n2] = same[k + 1] ?? [old.length, next.length], gone = old.slice(o + 1, o2), come = next.slice(n + 1, n2);
      if (!gone.length && !come.length) return;
      const first = old[o]!, last = old[o2 % old.length]!;
      if (gone.length) list.push({ ink: a.ink, was: gone, now: ours(come), before: first, after: last, way });
      // Points set into an edge: the edge's own two ends say where it is.
      else if (first !== last) list.push({ ink: a.ink, was: [first, last], now: ours([next[n]!, ...come, next[n2 % next.length]!]), before: old[(o - 1 + old.length) % old.length]!, after: old[(o2 + 1) % old.length]!, way });
    });
  }
  return { list, kept };
}

/** Whether the edge from `a` to its neighbour `b` runs as the one from `c` to `d`; `side` is the end at a and c. A long straight edge may be longer or shorter. */
function edgeLike(a: Node, b: Node, c: Node, d: Node, side: "in" | "out"): boolean {
  const other = side === "in" ? "out" : "in", line = !a[side] && !b[other], v = minus(b, a), w = minus(d, c);
  if (line !== (!c[side] && !d[other])) return false;
  if (!line) {
    const reach = slack(long(v)), bend = (p: Pt | undefined, o: Pt) => (p ? minus(p, o) : { x: 0, y: 0 });
    return near(v, w, reach) && near(bend(a[side], a), bend(c[side], c), reach) && near(bend(b[other], b), bend(d[other], d), reach);
  }
  const p = long(v), q = long(w);
  if (!p || !q || (v.x * w.x + v.y * w.y) / (p * q) < 0.997) return false;
  return p < 200 ? Math.abs(p - q) <= Math.max(6, p / 4) : q >= 120;
}

/** Where on `nodes` a change fits: the place of its first point. */
function fits({ was, now, before, after }: Change, nodes: readonly Node[], start: number): boolean {
  const n = nodes.length, k = was.length, at = (i: number) => nodes[(start + i + n) % n]!;
  if (before ? n < k + 1 : n !== k) return false;
  const first = was[0]!, own = at(0), reach = slack(Math.max(...was.map((p) => long(minus(p, first)))));
  // A whole contour has no edge beside it to tell it by: an i's dot is not a full stop, nor a dot that was moved before.
  if (!before && Math.abs(own.y - first.y) > Math.min(reach, Math.abs(now[0]!.y - first.y) / 2 || reach)) return false;
  for (const [i, p] of was.entries()) {
    const q = at(i), off = minus(q, p);
    if (!near(minus(p, first), minus(q, own), reach)) return false;
    for (const side of ["in", "out"] as const) {
      // The handles at the run's two ends belong to the edges beside it.
      if (before && ((i === 0 && side === "in") || (i === k - 1 && side === "out"))) continue;
      if (!p[side] !== !q[side] || (p[side] && !near({ x: p[side].x + off.x, y: p[side].y + off.y }, q[side]!, slack(long(minus(p[side], p)))))) return false;
    }
  }
  return !before || (edgeLike(first, before, own, at(-1), "in") && edgeLike(was[k - 1]!, after!, at(k - 1), at(k), "out"));
}

/** `shapes` with the changes wherever they fit; null where none does. With `only`, points outside it are left alone. */
export function spread({ list }: Changes, shapes: readonly Shape[], only: ReadonlySet<Node> | null = null): Shape[] | null {
  let any = false;
  const next = shapes.map((shape): Shape => {
    const way = list.find((c) => c.ink === shape.ink)?.way, own = way && way !== wayOf(shape.nodes) ? turned(shape.nodes) : null, nodes = own ? [...own.keys()] : shape.nodes, n = nodes.length, taken = new Set<number>(), runs = new Map<number, { k: number; put: Node[] }>();
    for (const change of list) {
      const k = change.was.length;
      if (change.ink !== shape.ink) continue;
      for (let start = 0; start < n; start++) {
        const places = Array.from({ length: Math.min(k, n) }, (_, i) => (start + i) % n);
        if (places.some((i) => taken.has(i) || (only && !only.has(own?.get(nodes[i]!) ?? nodes[i]!))) || !fits(change, nodes, start)) continue;
        for (const i of places) taken.add(i);
        const a = change.was[0]!, b = change.was[k - 1]!, first = minus(nodes[start]!, a), last = minus(nodes[(start + k - 1) % n]!, b);
        // Between the run's two ends, which may lie a little further apart here, a point goes with the nearer one.
        runs.set(start, { k, put: change.now.map((p) => {
          const da = long(minus(p, a)), db = long(minus(p, b)), w = da + db ? da / (da + db) : 0;
          return movedNode(p, { x: first.x + (last.x - first.x) * w, y: first.y + (last.y - first.y) * w });
        }) });
      }
    }
    if (!runs.size) return shape;
    any = true;
    const out: Node[] = [], begin = runs.keys().next().value!;
    for (let i = 0; i < n;) {
      const place = (begin + i) % n, run = runs.get(place);
      if (run) { out.push(...run.put); i += run.k; } else { out.push(nodes[place]!); i++; }
    }
    return { ...shape, nodes: out };
  }).filter((s) => s.nodes.length > 1);
  return any ? next : null;
}
