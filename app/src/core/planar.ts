/**
 * Regions bounded by straight and quadratic segments: the clean edge of what overlapping contours fill, and that edge
 * moved inwards. Curves stay curves. Contours are split where they meet, and a piece stays where what lies on its two
 * sides differs, so a letter of overlapping strokes comes out as a designer would draw it.
 */
import type { Segment } from "./glyf";

export type Contours = readonly (readonly Segment[])[];
type XY = { readonly x: number; readonly y: number };

/** Points this near, in font units, are one point. */
const SAME = 0.05;
/** Ends this near are joined when a piece between them was too short to keep. */
const BRIDGE = 6;
/** How far beside a piece its two sides are looked at. */
const BESIDE = 0.002;

const line = (a: XY, b: XY): Segment => ({ x0: a.x, y0: a.y, cx: null, cy: null, x1: b.x, y1: b.y });

export function pointAt(s: Segment, t: number): XY {
  const u = 1 - t;
  if (s.cx === null || s.cy === null) return { x: u * s.x0 + t * s.x1, y: u * s.y0 + t * s.y1 };
  return { x: u * u * s.x0 + 2 * u * t * s.cx + t * t * s.x1, y: u * u * s.y0 + 2 * u * t * s.cy + t * t * s.y1 };
}

/** The way the segment runs at `t`, not of unit length; a control point on an end is passed over. */
export function wayAt(s: Segment, t: number): XY {
  const whole = { x: s.x1 - s.x0, y: s.y1 - s.y0 };
  if (s.cx === null || s.cy === null) return whole;
  const x = 2 * ((1 - t) * (s.cx - s.x0) + t * (s.x1 - s.cx)), y = 2 * ((1 - t) * (s.cy - s.y0) + t * (s.y1 - s.cy));
  return Math.hypot(x, y) > 1e-6 ? { x, y } : whole;
}

/** The part of a segment from `a` to `b` of its way. */
export function part(s: Segment, a: number, b: number): Segment {
  const p = pointAt(s, a), q = pointAt(s, b);
  if (s.cx === null || s.cy === null) return line(p, q);
  // The curve's blossom: its control point at (a, b).
  const blossom = (p0: number, c: number, p1: number) => (1 - a) * (1 - b) * p0 + (a * (1 - b) + b * (1 - a)) * c + a * b * p1;
  return { x0: p.x, y0: p.y, cx: blossom(s.x0, s.cx, s.x1), cy: blossom(s.y0, s.cy, s.y1), x1: q.x, y1: q.y };
}

export const reversed = (contours: Contours): Segment[][] =>
  contours.map((c) => c.map((s) => ({ x0: s.x1, y0: s.y1, cx: s.cx, cy: s.cy, x1: s.x0, y1: s.y0 })).reverse());

/** Where a t² + b t + c is zero. */
function roots(a: number, b: number, c: number): number[] {
  if (Math.abs(a) < 1e-9) return Math.abs(b) < 1e-12 ? [] : [-c / b];
  const d = b * b - 4 * a * c;
  if (d < 0) return [];
  // The larger root first, without taking two near numbers from each other.
  const q = -(b + (b < 0 ? -1 : 1) * Math.sqrt(d)) / 2;
  return q === 0 ? [0] : [q / a, c / q];
}

type Box = { readonly l: number; readonly r: number; readonly b: number; readonly t: number };
const boxOf = (s: Segment): Box => ({
  l: Math.min(s.x0, s.x1, s.cx ?? s.x0), r: Math.max(s.x0, s.x1, s.cx ?? s.x0),
  b: Math.min(s.y0, s.y1, s.cy ?? s.y0), t: Math.max(s.y0, s.y1, s.cy ?? s.y0),
});
const touch = (a: Box, b: Box, by = 0) => a.l <= b.r + by && b.l <= a.r + by && a.b <= b.t + by && b.b <= a.t + by;

/**
 * A curve whose control point lies in line with its ends is a line, and meets other lines as one. With the control point
 * beyond an end it runs past that end and comes back: two lines.
 */
function plain(s: Segment): Segment[] {
  if (s.cx === null || s.cy === null) return [s];
  const x = s.x1 - s.x0, y = s.y1 - s.y0, len = x * x + y * y, along = (s.cx - s.x0) * x + (s.cy - s.y0) * y, off = (s.cx - s.x0) * y - (s.cy - s.y0) * x;
  if (off * off > 1e-6 * len) return [s];
  if (len > 0 && along >= 0 && along <= len) return [line({ x: s.x0, y: s.y0 }, { x: s.x1, y: s.y1 })];
  const far = pointAt(s, len > 0 ? along / (2 * along - len) : 0.5);
  return [line({ x: s.x0, y: s.y0 }, far), line(far, { x: s.x1, y: s.y1 })];
}

/** The segment in pieces that only rise or only fall. */
function monotone(s: Segment): Segment[] {
  if (s.cy === null) return [s];
  const d = s.y0 - 2 * s.cy + s.y1, t = d === 0 ? 0 : (s.y0 - s.cy) / d;
  return t > 1e-6 && t < 1 - 1e-6 ? [part(s, 0, t), part(s, t, 1)] : [s];
}

/** Segments by the heights they reach, so a question about one height asks only those there. */
function byHeight(segs: readonly Segment[]): (y: number) => readonly Segment[] {
  const boxes = segs.map(boxOf), low = Math.min(...boxes.map((b) => b.b)), high = Math.max(...boxes.map((b) => b.t));
  const step = (high - low) / Math.max(1, Math.ceil(segs.length / 4)) || 1, rows: Segment[][] = [];
  const row = (y: number) => Math.floor((y - low) / step);
  segs.forEach((s, i) => { for (let r = row(boxes[i]!.b); r <= row(boxes[i]!.t); r++) (rows[r] ??= []).push(s); });
  return (y) => rows[row(y)] ?? [];
}

/** How many times the segments, each only rising or falling, run around the point; counterclockwise counts up. */
function winding(segs: readonly Segment[], p: XY): number {
  let n = 0;
  for (const s of segs) {
    if (s.y0 > p.y === s.y1 > p.y) continue;
    if (Math.max(s.x0, s.x1, s.cx ?? s.x0) < p.x) continue;
    let t: number;
    if (s.cy === null) t = (p.y - s.y0) / (s.y1 - s.y0);
    else t = roots(s.y0 - 2 * s.cy + s.y1, 2 * (s.cy - s.y0), s.y0 - p.y).reduce((best, r) => (Math.abs(r - 0.5) < Math.abs(best - 0.5) ? r : best), Infinity);
    if (pointAt(s, Math.min(1, Math.max(0, t))).x > p.x) n += s.y1 > s.y0 ? 1 : -1;
  }
  return n;
}

const CHORDS = 8;
const chords = (s: Segment) => Array.from({ length: CHORDS }, (_, i) => line(pointAt(s, i / CHORDS), pointAt(s, (i + 1) / CHORDS)));
/** A curve is held against every curve near it, so the boxes of its parts are worked out once; a chord's own box would miss what bulges out of it. */
const boxesOf = new WeakMap<Segment, Box[]>();
function chordBoxes(s: Segment): Box[] {
  const known = boxesOf.get(s) ?? Array.from({ length: CHORDS }, (_, i) => boxOf(part(s, i / CHORDS, (i + 1) / CHORDS)));
  boxesOf.set(s, known);
  return known;
}

/** Where two segments cross, as shares of each one's way. */
function crossings(a: Segment, b: Segment): [number, number][] {
  const inside = (t: number) => t > -1e-9 && t < 1 + 1e-9;
  if (a.cx === null && b.cx === null) {
    const ax = a.x1 - a.x0, ay = a.y1 - a.y0, bx = b.x1 - b.x0, by = b.y1 - b.y0, den = ax * by - ay * bx;
    if (Math.abs(den) < 1e-9) return [];
    const t = ((b.x0 - a.x0) * by - (b.y0 - a.y0) * bx) / den, u = ((b.x0 - a.x0) * ay - (b.y0 - a.y0) * ax) / den;
    return inside(t) && inside(u) ? [[t, u]] : [];
  }
  if (a.cx === null) return crossings(b, a).map(([t, u]) => [u, t]);
  if (b.cx === null) {
    // The curve's distance from the line, zero where they meet.
    const nx = b.y0 - b.y1, ny = b.x1 - b.x0, len = nx * nx + ny * ny, f = (x: number, y: number) => (x - b.x0) * nx + (y - b.y0) * ny;
    const f0 = f(a.x0, a.y0), fc = f(a.cx, a.cy!), f1 = f(a.x1, a.y1);
    return roots(f0 - 2 * fc + f1, 2 * (fc - f0), f0).flatMap((t): [number, number][] => {
      const p = pointAt(a, t), u = ((p.x - b.x0) * ny - (p.y - b.y0) * nx) / len;
      return inside(t) && inside(u) ? [[t, u]] : [];
    });
  }
  // Two curves: where their parts come near each other, brought onto both curves by Newton's method; from the
  // middle and both ends of the parts, as two crossings may lie in one.
  const out: [number, number][] = [];
  const bb = chordBoxes(b), whole = boxOf(b);
  chordBoxes(a).forEach((bp, i) => {
    if (!touch(bp, whole, 0.5)) return;
    bb.forEach((bq, j) => {
      if (!touch(bp, bq, 0.5)) return;
      for (const share of [0.5, 0, 1]) meet((i + share) / CHORDS, (j + share) / CHORDS);
    });
  });
  function meet(t: number, u: number): void {
    for (let k = 0; k < 12; k++) {
      const pa = pointAt(a, t), pb = pointAt(b, u), da = wayAt(a, t), db = wayAt(b, u), den = da.x * db.y - da.y * db.x;
      if (Math.abs(den) < 1e-9) return;
      const dx = pb.x - pa.x, dy = pb.y - pa.y;
      if (Math.abs(dx) + Math.abs(dy) < 1e-9) break;
      t += (dx * db.y - dy * db.x) / den;
      u += (dx * da.y - dy * da.x) / den;
      if (!(Math.abs(t) < 3 && Math.abs(u) < 3)) return;
    }
    const pa = pointAt(a, t), pb = pointAt(b, u);
    if (inside(t) && inside(u) && Math.hypot(pa.x - pb.x, pa.y - pb.y) < 1e-3 && !out.some(([v]) => Math.abs(v - t) < 1e-6)) out.push([t, u]);
  }
  return out;
}

/** The share of the segment's way nearest to `p`, when it comes within SAME of it; none for one of its own ends. */
function nearShare(s: Segment, box: Box, p: XY): number | null {
  if (p.x < box.l - SAME || p.x > box.r + SAME || p.y < box.b - SAME || p.y > box.t + SAME) return null;
  if ((p.x === s.x0 && p.y === s.y0) || (p.x === s.x1 && p.y === s.y1)) return null;
  const dist = (t: number) => { const q = pointAt(s, t); return Math.hypot(q.x - p.x, q.y - p.y); };
  if (s.cx === null) {
    const w = wayAt(s, 0), t = ((p.x - s.x0) * w.x + (p.y - s.y0) * w.y) / (w.x * w.x + w.y * w.y);
    return t > 0 && t < 1 && dist(t) < SAME ? t : null;
  }
  let best = 0;
  for (let i = 1; i <= 16; i++) if (dist(i / 16) < dist(best)) best = i / 16;
  // Between two of these places the curve goes no further than its control points let it.
  const reach = (Math.hypot(s.cx - s.x0, s.cy! - s.y0) + Math.hypot(s.x1 - s.cx, s.y1 - s.cy!)) / 16;
  if (dist(best) > SAME + reach) return null;
  for (let step = 1 / 32; step > 1e-7; step /= 2) for (const t of [best - step, best + step]) if (t >= 0 && t <= 1 && dist(t) < dist(best)) best = t;
  return dist(best) < SAME ? best : null;
}

/**
 * The edge of the region where `fills` says yes to how often each set of contours winds around a point, the region on
 * the left of each contour's way. Null when the pieces do not close, which only broken contours cause.
 */
export function region(sets: readonly Contours[], fills: (turns: readonly number[]) => boolean): Segment[][] | null {
  const long = (s: Segment) => Math.hypot(s.x1 - s.x0, s.y1 - s.y0) > 1e-6 || s.cx !== null;
  const bySet = sets.map((set) => set.flatMap((c) => c.filter(long).flatMap(plain).flatMap(monotone)));
  const all = bySet.flat(), boxes = all.map(boxOf), splits: number[][] = all.map(() => []);
  const order = all.map((_, i) => i).sort((i, j) => boxes[i]!.l - boxes[j]!.l);
  order.forEach((i, n) => {
    for (let m = n + 1; m < order.length; m++) {
      const j = order[m]!;
      if (boxes[j]!.l > boxes[i]!.r + SAME) break;
      if (!touch(boxes[i]!, boxes[j]!, SAME)) continue;
      const a = all[i]!, b = all[j]!;
      for (const [t, u] of crossings(a, b)) { splits[i]!.push(t); splits[j]!.push(u); }
      for (const [k, s, o] of [[i, a, b], [j, b, a]] as const) for (const p of [{ x: o.x0, y: o.y0 }, { x: o.x1, y: o.y1 }]) {
        const t = nearShare(s, boxes[k]!, p);
        if (t !== null) splits[k]!.push(t);
      }
    }
  });

  const at = bySet.map(byHeight), filled = (p: XY) => fills(at.map((near) => winding(near(p.y), p)));
  const points: XY[] = [], cells = new Map<number, number[]>();
  const cell = (x: number, y: number) => x * 0x100000 + y;
  const vertex = (p: XY): number => {
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const i of cells.get(cell(x, y)) ?? []) if (Math.hypot(points[i]!.x - p.x, points[i]!.y - p.y) < SAME) return i;
    const at = cells.get(cell(cx, cy));
    if (at) at.push(points.length); else cells.set(cell(cx, cy), [points.length]);
    return points.push(p) - 1;
  };
  type Piece = { readonly from: number; readonly to: number; readonly s: Segment };
  const pieces = new Set<Piece>(), seen = new Map<string, { readonly mid: XY; readonly piece: Piece }[]>();
  all.forEach((whole, i) => {
    const at = [0, ...splits[i]!.filter((t) => t > 0 && t < 1).sort((a, b) => a - b), 1];
    // Two splits at one point leave one.
    const kept = at.filter((t, k) => k === 0 || k === at.length - 1 || (vertex(pointAt(whole, t)) !== vertex(pointAt(whole, at[k - 1]!)) && vertex(pointAt(whole, t)) !== vertex(pointAt(whole, 1))));
    kept.slice(1).forEach((t, k) => {
      const s = at.length === 2 ? whole : part(whole, kept[k]!, t), from = vertex({ x: s.x0, y: s.y0 }), to = vertex({ x: s.x1, y: s.y1 });
      const mid = pointAt(s, 0.5);
      if (from === to && Math.hypot(mid.x - s.x0, mid.y - s.y0) < SAME) return;
      const w = wayAt(s, 0.5), len = Math.hypot(w.x, w.y) || 1, nx = (-w.y / len) * BESIDE, ny = (w.x / len) * BESIDE;
      const left = filled({ x: mid.x + nx, y: mid.y + ny }), right = filled({ x: mid.x - nx, y: mid.y - ny });
      if (left === right) return;
      const a = points[from]!, b = points[to]!, snapped = { ...s, x0: a.x, y0: a.y, x1: b.x, y1: b.y };
      const piece = left ? { from, to, s: snapped } : { from: to, to: from, s: reversed([[snapped]])[0]![0]! };
      // Contours that run over each other give one edge; the two sides of a sliver too thin to keep give none.
      const key = `${Math.min(from, to)},${Math.max(from, to)}`, known = seen.get(key) ?? [], twin = known.find((m) => Math.hypot(m.mid.x - mid.x, m.mid.y - mid.y) < 4 * SAME);
      if (twin?.piece.from === piece.from && from !== to) return;
      if (twin && from !== to) { pieces.delete(twin.piece); seen.set(key, known.filter((m) => m !== twin)); return; }
      if (twin) return;
      seen.set(key, [...known, { mid, piece }]);
      pieces.add(piece);
    });
  });

  const starts = new Map<number, Piece[]>();
  for (const p of pieces) starts.set(p.from, [...(starts.get(p.from) ?? []), p]);
  const used = new Set<Piece>(), out: Segment[][] = [];
  for (const first of pieces) {
    if (used.has(first)) continue;
    const contour: Segment[] = [];
    let now = first;
    for (;;) {
      used.add(now);
      contour.push(now.s);
      if (now.to === first.from) break;
      let free = (starts.get(now.to) ?? []).filter((p) => !used.has(p));
      if (!free.length) {
        // A piece too short to tell its sides apart went missing: the way goes on at the nearest end, or is closed.
        const e = points[now.to]!, gap = (p: Piece) => Math.hypot(points[p.from]!.x - e.x, points[p.from]!.y - e.y);
        const near = [...pieces].filter((p) => (p === first || !used.has(p)) && gap(p) < BRIDGE).sort((p, q) => gap(p) - gap(q))[0];
        if (!near) return null;
        contour.push(line(e, points[near.from]!));
        if (near === first) break;
        free = [near];
      }
      // At a point where contours meet, the sharpest left turn keeps each one apart from the others.
      const w = wayAt(now.s, 1), turn = (p: Piece) => { const v = wayAt(p.s, 0); return Math.atan2(w.x * v.y - w.y * v.x, w.x * v.x + w.y * v.y); };
      now = free.reduce((a, b) => (turn(b) > turn(a) ? b : a));
    }
    out.push(contour);
  }
  return out;
}

/** The clean edge of what the contours fill, the ink on the left. */
export const united = (contours: Contours): Segment[][] | null => region([contours], ([n]) => n !== 0);

/** A curve is moved in pieces that turn no more than this. */
const TURN = Math.PI / 7;
/** A corner's edges are lengthened to meet, up to this many times the distance. */
const REACH = 4;

/** The segment moved `by` to its left, in as many pieces as its turn asks for. */
function beside(s: Segment, by: number): Segment[] {
  const place = (t: number) => {
    const p = pointAt(s, t), w = wayAt(s, t), len = Math.hypot(w.x, w.y) || 1;
    return { x: p.x - (w.y / len) * by, y: p.y + (w.x / len) * by, wx: w.x / len, wy: w.y / len };
  };
  if (s.cx === null) return [line(place(0), place(1))];
  const turn = (a: { wx: number; wy: number }, b: { wx: number; wy: number }) => Math.atan2(a.wx * b.wy - a.wy * b.wx, a.wx * b.wx + a.wy * b.wy);
  const out: Segment[] = [];
  const walk = (a: number, b: number, depth: number) => {
    const p = place(a), q = place(b), angle = turn(p, q);
    if (depth < 6 && (Math.abs(angle) > TURN || (depth === 0 && Math.abs(turn(p, place(0.5))) > TURN))) { walk(a, (a + b) / 2, depth + 1); walk((a + b) / 2, b, depth + 1); return; }
    const den = p.wx * q.wy - p.wy * q.wx;
    if (Math.abs(den) < 1e-4) { out.push(line(p, q)); return; }
    // The moved curve keeps the ways of the old one at both ends, so its control point lies where they meet.
    const k = ((q.x - p.x) * q.wy - (q.y - p.y) * q.wx) / den;
    out.push({ x0: p.x, y0: p.y, cx: p.x + p.wx * k, cy: p.y + p.wy * k, x1: q.x, y1: q.y });
  };
  walk(0, 1, 0);
  return out;
}

/** How far the point lies from the contours. */
function distance(contours: Contours, p: XY): number {
  let best = Infinity;
  for (const s of contours.flat()) {
    const b = boxOf(s);
    if (Math.hypot(Math.max(b.l - p.x, 0, p.x - b.r), Math.max(b.b - p.y, 0, p.y - b.t)) >= best) continue;
    const parts = s.cx === null ? [s] : chords(s);
    for (const l of parts) {
      const x = l.x1 - l.x0, y = l.y1 - l.y0, t = Math.min(1, Math.max(0, ((p.x - l.x0) * x + (p.y - l.y0) * y) / (x * x + y * y || 1)));
      best = Math.min(best, Math.hypot(l.x0 + x * t - p.x, l.y0 + y * t - p.y));
    }
  }
  return best;
}

/**
 * The region inside clean contours (`united`) that lies `by` or more from their edge. Ink exactly twice as thick leaves
 * edges that run over each other and may not close, so a hair more or less is tried after it.
 */
export function inset(clean: Contours, by: number): Segment[][] | null {
  for (const hair of [0, 0.3, -0.3, 0.7, -0.7, 1.3]) {
    const left = insetBy(clean, by + hair);
    if (left) return left;
  }
  return null;
}

/** Clean contours with their edge moved `by` out. */
export const grown = (clean: Contours, by: number): Segment[][] | null => region([aside(reversed(clean), by)], ([n]) => n! < 0);

/**
 * What clean contours (`united`) pass over on the way by (`x`, `y`), `gap` clear of the contours themselves. Only edges
 * that face the way lead out of the ink, so theirs is all the ground it covers.
 */
export function cast(clean: Contours, x: number, y: number, gap: number): Segment[][] | null {
  const around = grown(clean, gap);
  return around && region([ground(clean, x, y), around], ([n, letter]) => n! > 0 && letter === 0);
}

/** Clean contours with all they pass over on the way by (`x`, `y`). */
export const swept = (clean: Contours, x: number, y: number): Segment[][] | null => region([ground(clean, x, y), clean], ([n, letter]) => n! > 0 || letter !== 0);

/** The ground of `cast`, a contour for each edge that faces the way. */
function ground(clean: Contours, x: number, y: number): Segment[][] {
  const facing = (w: XY) => w.y * x - w.x * y;
  return clean.flatMap((c) => c.flatMap((s) => {
    // A curve that turns past the way is cut there, and each side is taken by itself.
    const a = facing(wayAt(s, 0)), b = facing(wayAt(s, 1)), t = a / (a - b);
    return s.cx !== null && a * b < 0 && t > 1e-6 && t < 1 - 1e-6 ? [part(s, 0, t), part(s, t, 1)] : [s];
  })).filter((s) => facing(wayAt(s, 0.5)) > 1e-9).map((s) => {
    const p = { x: s.x0, y: s.y0 }, q = { x: s.x1, y: s.y1 }, p2 = { x: p.x + x, y: p.y + y }, q2 = { x: q.x + x, y: q.y + y };
    const far = { x0: p2.x, y0: p2.y, cx: s.cx === null ? null : s.cx + x, cy: s.cy === null ? null : s.cy + y, x1: q2.x, y1: q2.y };
    return [...reversed([[s]])[0]!, line(p, p2), far, line(q2, q)];
  });
}

/** Each contour moved `by` to its left, its corners joined. */
const aside = (contours: Contours, by: number): Segment[][] =>
  contours.map((contour) => contour.flatMap((s, i) => {
    const next = contour[(i + 1) % contour.length]!, now = beside(s, by), then = beside(next, by)[0]!;
    const a = now.at(-1)!, p = { x: a.x1, y: a.y1 }, q = { x: then.x0, y: then.y0 };
    if (Math.hypot(q.x - p.x, q.y - p.y) < 1e-6) return now;
    const w = wayAt(s, 1), v = wayAt(next, 0), den = w.x * v.y - w.y * v.x;
    // Where the letter's edge turns away from the ink's side, the moved edges cross; by way of the corner itself the loop
    // they make winds the other way and falls out.
    if (den > 0) return [...now, line(p, { x: s.x1, y: s.y1 }), line({ x: s.x1, y: s.y1 }, q)];
    const k = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / den, tip = { x: p.x + w.x * k, y: p.y + w.y * k };
    return Math.abs(den) > 1e-9 && Math.hypot(tip.x - s.x1, tip.y - s.y1) <= REACH * by && k > 0 ? [...now, line(p, tip), line(tip, q)] : [...now, line(p, q)];
  }));

function insetBy(clean: Contours, by: number): Segment[][] | null {
  const left = region([aside(clean, by)], ([n]) => n! > 0);
  // Where the ink is thinner than twice the distance the moved edges pass each other, and their corners can close a loop there.
  return left && left.filter((c) => c.some((s) => distance(clean, pointAt(s, 0.5)) > 0.9 * by));
}
