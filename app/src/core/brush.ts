/**
 * A brush's stroke as a shape: the edge of the ink a round nib leaves along the way it went, wider where it was
 * pressed harder. The stroke stays one contour where it crosses itself, so that what lies under its loop is kept.
 */
import { SLIGHT } from "./fewest";
import { oval } from "./shapeEdit";
import type { Node, Shape } from "./shapes";
import { LOOSE, nodesOf } from "./trace";
import type { Pt } from "./svg";

/** Where the nib was, and how wide it was there against its set width. */
export type Touch = Pt & { readonly wide: number };

const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** A fast hand leaves few places far apart: the way between them bends as the hand did, except at a sharp turn. */
function rounded(touches: readonly Touch[], step: number): Touch[] {
  const lean = touches.map((p, i): Pt => {
    const a = touches[i - 1], b = touches[i + 1];
    if (!a || !b) return { x: 0, y: 0 };
    const u = far(a, p) || 1, v = far(p, b) || 1, cos = ((p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)) / (u * v), whole = far(a, b) || 1;
    return cos < 0.5 ? { x: 0, y: 0 } : { x: (b.x - a.x) / whole, y: (b.y - a.y) / whole };
  });
  return touches.flatMap((b, i) => {
    const a = touches[i - 1];
    if (!a) return [];
    const d = far(a, b), n = Math.max(1, Math.ceil(d / step)), to = { x: b.x - a.x, y: b.y - a.y };
    const from = lean[i - 1]!, into = lean[i]!, p = from.x || from.y ? { x: from.x * d, y: from.y * d } : to, q = into.x || into.y ? { x: into.x * d, y: into.y * d } : to;
    return Array.from({ length: n }, (_, k) => {
      const s = (k + 1) / n, s2 = s * s, s3 = s2 * s, h = 3 * s2 - 2 * s3, g = s3 - 2 * s2 + s, f = s3 - s2;
      return { x: a.x + to.x * h + p.x * g + q.x * f, y: a.y + to.y * h + p.y * g + q.y * f, wide: a.wide + (b.wide - a.wide) * s };
    });
  });
}

/** The way as places about `step` apart, without the hand's small shakes. */
export function calm(touches: readonly Touch[], step: number): Touch[] {
  let out: Touch[] = [touches[0]!];
  for (const t of rounded(touches, step)) {
    const a = out.at(-1)!, d = far(a, t), n = Math.floor(d / step);
    for (let i = 1; i <= n; i++) { const s = (i * step) / d; out.push({ x: a.x + (t.x - a.x) * s, y: a.y + (t.y - a.y) * s, wide: a.wide + (t.wide - a.wide) * s }); }
  }
  const last = touches.at(-1)!;
  if (far(out.at(-1)!, last) > step / 2) out.push(last);
  for (let round = 0; round < 6; round++) out = out.map((p, i) => {
    const a = out[i - 1], b = out[i + 1];
    return a && b ? { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4, wide: (a.wide + 2 * p.wide + b.wide) / 4 } : p;
  });
  return out;
}

/** Where the lines from a to b and from c to d cross, if they do. */
function meets(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y, det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9) return null;
  const s = ((c.x - a.x) * vy - (c.y - a.y) * vx) / det, t = ((c.x - a.x) * uy - (c.y - a.y) * ux) / det;
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? { x: a.x + ux * s, y: a.y + uy * s } : null;
}

/** One side of the stroke without the small loops it makes inside a tight bend. */
function unlooped(side: readonly Pt[], ahead: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < side.length; i++) {
    out.push(side[i]!);
    for (let j = Math.min(side.length - 2, i + ahead); j > i + 1; j--) {
      const cross = meets(side[i]!, side[i + 1]!, side[j]!, side[j + 1]!);
      if (cross) { out.push(cross); i = j; break; }
    }
  }
  return out;
}

/** `nodes` with a half circle in place of the straight line from `a` to `b`, a point at each side it reaches furthest; null where that line is not one of theirs. */
function capped(nodes: readonly Node[] | null, a: Pt, b: Pt, middle: Pt, { at, half }: { readonly at: number; readonly half: number }): Node[] | null {
  const i = nodes?.findIndex((p) => far(p, a) < 2) ?? -1, from = nodes?.[i], to = nodes?.[(i + 1) % nodes.length];
  if (!nodes || !from || !to || from.out || to.in || far(to, b) >= 2) return null;
  // Clockwise from one side of the way to the other; a side the end nearly points to is its own furthest place.
  const start = at + Math.PI / 2, end = at - Math.PI / 2, near = Math.acos(1 - Math.min(1, SLIGHT / half)), sides = [];
  for (let k = Math.floor((start - near) / (Math.PI / 2)); k * (Math.PI / 2) >= end + near; k--) sides.push(k * (Math.PI / 2));
  const angles = [start, ...sides, end], on = (angle: number): Pt => ({ x: middle.x + half * Math.cos(angle), y: middle.y + half * Math.sin(angle) }), whole = (p: Pt): Pt => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const round = angles.map((angle, k): Node => {
    const last = angles.length - 1, p = k === 0 ? from : k === last ? to : whole(on(angle));
    const arm = (other: number | undefined, way: number) => { const by = (4 / 3) * Math.tan(Math.abs(angle - other!) / 4) * half * way; return whole({ x: p.x + by * Math.sin(angle), y: p.y - by * Math.cos(angle) }); };
    return { ...p, ...(k > 0 && { in: arm(angles[k - 1], -1) }), ...(k < last && { out: arm(angles[k + 1], 1) }), smooth: true };
  });
  // The ring starts anew at the end, so that no place in it is cut in two.
  return [...round, ...[...nodes.slice(i + 2), ...nodes.slice(0, i)].slice(i + 2 > nodes.length ? 1 : 0)];
}

/** The shape a nib `width` across leaves along `touches`, all in thousandths of an em; null for none. */
export function strokeShape(touches: readonly Touch[], width: number, ink: Shape["ink"]): Shape | null {
  const first = touches[0];
  if (!first) return null;
  const step = Math.max(2, width / 20), way = calm(touches, step), n = way.length;
  if (n < 3 || way.every((p) => far(p, first) < width / 10)) {
    const r = (width * first.wide) / 2;
    return oval(ink, { x: first.x - r, y: first.y - r }, { x: first.x + r, y: first.y + r });
  }
  const ends = way.map((p, i) => { const a = way[Math.max(0, i - 2)]!, b = way[Math.min(n - 1, i + 2)]!; return { at: Math.atan2(b.y - a.y, b.x - a.x), half: (width * p.wide) / 2 }; });
  const off = (i: number, by: number): Pt => { const { at, half } = ends[i]!, p = way[i]!; return { x: p.x + half * Math.cos(at + by), y: p.y + half * Math.sin(at + by) }; };
  const cap = (i: number, from: number) => Array.from({ length: 15 }, (_, k) => off(i, from - ((k + 1) * Math.PI) / 16));
  const ahead = Math.ceil((2 * width) / step), left = unlooped(way.map((_, i) => off(i, Math.PI / 2)), ahead), right = unlooped(way.map((_, i) => off(n - 1 - i, -Math.PI / 2)), ahead);
  const xs = way.map((p) => p.x), ys = way.map((p) => p.y), size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + width;
  const edge = { grain: 1, size, loose: Math.max(1.5, LOOSE * size), span: Math.max(3, Math.min(12, width / 6)) };
  // The sides with flat ends first: a round end of three points then takes the place of each.
  const flat = nodesOf([...left, ...right], edge), end = capped(capped(flat, left.at(-1)!, right[0]!, way[n - 1]!, ends[n - 1]!), right.at(-1)!, left[0]!, way[0]!, { ...ends[0]!, at: ends[0]!.at + Math.PI });
  const nodes = end ?? nodesOf([...left, ...cap(n - 1, Math.PI / 2), ...right, ...cap(0, -Math.PI / 2)], edge);
  return nodes.length > 1 ? { ink, nodes } : null;
}
