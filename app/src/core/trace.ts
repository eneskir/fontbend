/**
 * Letters taken out of a picture: the ink of a photo, a scan or a drawing found against its paper, and the edge of
 * one letter turned into shapes with as few points as its form needs, at its corners and its furthest points, as
 * type is drawn. The same goes for the edge of a brush's stroke (core/brush).
 */
import { arrives, fewest, leaves, meantStraight, nodesOn, single, type Piece } from "./fewest";
import { along, turn } from "./fit";
import { trace, type Gray } from "./handwriting";
import type { Node, Shape } from "./shapes";
import type { Pt } from "./svg";

/** A picture's ink, 0 on the paper to 1, how dark each place is as it was seen, and the parts that hang together: their number in `label`, counted from 1, 0 on the paper. */
export type Ink = { readonly width: number; readonly height: number; readonly values: Float32Array; readonly dark: Float32Array; readonly label: Int32Array; readonly parts: readonly Part[] };
/** One part's box in pixels, its far sides one past the last pixel, and its size. */
export type Part = { readonly l: number; readonly t: number; readonly r: number; readonly b: number; readonly area: number };
/** Where the picture lies under the letter: its middle, in thousandths of an em, how many of them a pixel takes, and its turn in radians, against the clock. */
export type Place = { readonly x: number; readonly y: number; readonly k: number; readonly a: number };

const minus = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const plus = (a: Pt, b: Pt, by = 1): Pt => ({ x: a.x + b.x * by, y: a.y + b.y * by });
const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (p: Pt): Pt => { const n = Math.hypot(p.x, p.y) || 1; return { x: p.x / n, y: p.y / n }; };
/** How far `p` lies beside the line from `a` along `way`. */
const beside = (p: Pt, a: Pt, way: Pt) => (p.x - a.x) * way.y - (p.y - a.y) * way.x;

/** A pixel's place under the letter, and back. */
export const toEm = ({ x, y, k, a }: Place, { width, height }: { readonly width: number; readonly height: number }, p: Pt): Pt => {
  const u = (p.x - width / 2) * k, v = (height / 2 - p.y) * k;
  return { x: x + u * Math.cos(a) - v * Math.sin(a), y: y + u * Math.sin(a) + v * Math.cos(a) };
};
export const toPixel = ({ x, y, k, a }: Place, { width, height }: { readonly width: number; readonly height: number }, p: Pt): Pt => {
  const u = p.x - x, v = p.y - y;
  return { x: width / 2 + (u * Math.cos(a) + v * Math.sin(a)) / k, y: height / 2 - (v * Math.cos(a) - u * Math.sin(a)) / k };
};

// The ink.

/** Ink fainter than this against the paper is none. */
const FAINT = 0.12;
/** Fewer pixels than this are dust. */
const DUST = 12;

const levelAt = (counts: ArrayLike<number>, total: number, share: number) => { let n = 0, v = 0; for (; v < counts.length - 1; v++) { n += counts[v]!; if (n >= total * share) break; } return v; };
/** The level that parts the counts into two groups most unlike each other (Otsu). */
function parting(counts: ArrayLike<number>): number {
  let total = 0, all = 0;
  for (let v = 0; v < counts.length; v++) { total += counts[v]!; all += v * counts[v]!; }
  let n = 0, sum = 0, best = 0, at = 0;
  for (let v = 0; v < counts.length - 1; v++) {
    n += counts[v]!; sum += v * counts[v]!;
    if (!n || n === total) continue;
    const gap = sum / n - (all - sum) / (total - n), score = n * (total - n) * gap * gap;
    if (score > best) { best = score; at = v; }
  }
  return at;
}

/** The ink in a picture: dark on light or light on dark, under uneven light too; null when it holds none. */
export function inkIn({ width, height, data }: Gray): Ink | null {
  const size = width * height, counts = new Uint32Array(256);
  for (let i = 0; i < size; i++) counts[data[i]!]!++;
  // What runs along the picture's rim is its paper.
  const rim = new Uint32Array(256);
  for (let x = 0; x < width; x++) { rim[data[x]!]!++; rim[data[size - 1 - x]!]!++; }
  for (let y = 0; y < height; y++) { rim[data[y * width]!]!++; rim[data[y * width + width - 1]!]!++; }
  const light = levelAt(rim, 2 * (width + height), 0.5) <= parting(counts), gray = light ? data.map((v) => 255 - v) : data;
  const paper = levelAt(light ? [...counts].reverse() : counts, size, 0.9);

  // The paper's brightness from place to place, so that a shadow on it is no ink; a place full of ink takes its neighbours'.
  const block = Math.max(16, Math.ceil(Math.min(width, height) / 10)), wide = Math.ceil(width / block), high = Math.ceil(height / block), own = new Float32Array(wide * high);
  for (let j = 0; j < high; j++) for (let i = 0; i < wide; i++) {
    const seen = new Uint32Array(256);
    let n = 0;
    for (let y = j * block; y < Math.min(height, (j + 1) * block); y += 2) for (let x = i * block; x < Math.min(width, (i + 1) * block); x += 2) { seen[gray[y * width + x]!]!++; n++; }
    own[j * wide + i] = Math.max(0.55 * paper, levelAt(seen, n, 0.9));
  }
  const around = own.map((_, at) => {
    const i = at % wide, j = (at - i) / wide;
    let most = 0;
    for (let y = Math.max(0, j - 1); y <= Math.min(high - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(wide - 1, i + 1); x++) most = Math.max(most, own[y * wide + x]!);
    return most;
  });
  const values = new Float32Array(size), shades = new Uint32Array(256);
  for (let y = 0; y < height; y++) {
    const v = Math.min(high - 1, Math.max(0, (y + 0.5) / block - 0.5)), j = Math.min(high - 1, Math.floor(v)), j1 = Math.min(high - 1, j + 1), fy = v - j;
    for (let x = 0; x < width; x++) {
      const u = Math.min(wide - 1, Math.max(0, (x + 0.5) / block - 0.5)), i = Math.min(wide - 1, Math.floor(u)), i1 = Math.min(wide - 1, i + 1), fx = u - i, at = y * width + x;
      const here = (around[j * wide + i]! * (1 - fx) + around[j * wide + i1]! * fx) * (1 - fy) + (around[j1 * wide + i]! * (1 - fx) + around[j1 * wide + i1]! * fx) * fy;
      const dark = Math.max(0, 1 - gray[at]! / (here || 1));
      values[at] = dark;
      shades[Math.round(dark * 255)]!++;
    }
  }
  const from = parting(shades), inked = shades.map((n, v) => (v > from ? n : 0)), full = levelAt(inked, inked.reduce((a, b) => a + b, 0), 0.5) / 255;
  if (full < FAINT) return null;
  const dark = values.slice();
  for (let i = 0; i < size; i++) values[i] = Math.min(1, values[i]! / full);

  const label = new Int32Array(size), parts: Part[] = [], stack: number[] = [];
  for (let start = 0; start < size; start++) {
    if (label[start] || values[start]! <= 0.5) continue;
    const n = parts.length + 1, group: number[] = [];
    let l = width, t = height, r = 0, b = 0;
    label[start] = n; stack.push(start);
    while (stack.length) {
      const p = stack.pop()!, x = p % width, y = (p - x) / width;
      group.push(p);
      l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
        const q = yy * width + xx;
        if (!label[q] && values[q]! > 0.5) { label[q] = n; stack.push(q); }
      }
    }
    if (group.length < DUST) for (const p of group) { label[p] = -1; values[p] = 0; }
    else parts.push({ l, t, r, b, area: group.length });
  }
  return parts.length ? { width, height, values, dark, label, parts } : null;
}

/** Whether a small part belongs over or under a larger one, as a dot or an accent does. */
function goesWith(a: Part, b: Part): boolean {
  const [small, large] = a.b - a.t < b.b - b.t ? [a, b] : [b, a], h = small.b - small.t, H = large.b - large.t, w = Math.min(a.r - a.l, b.r - b.l);
  if (Math.min(a.r, b.r) - Math.max(a.l, b.l) < 0.4 * w) return false;
  const gap = Math.max(a.t, b.t) - Math.min(a.b, b.b);
  // Two bars as long as each other are one sign too, as in "=".
  return h < 0.45 * H ? gap < 0.35 * H : w > 1.5 * H && gap < 0.6 * w;
}

/** The parts of the letter at a pixel: the one there or nearest within `reach`, and its dots and accents; none where there is only paper. */
export function letterAt({ width, height, label, parts }: Ink, p: Pt, reach: number): number[] {
  let found = 0, best = Infinity;
  const r = Math.ceil(reach), cx = Math.floor(p.x), cy = Math.floor(p.y);
  for (let y = Math.max(0, cy - r); y <= Math.min(height - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++) {
    const n = label[y * width + x]!, d = Math.hypot(x - cx, y - cy);
    if (n > 0 && d <= reach && d < best) { best = d; found = n; }
  }
  // In a letter's counter there is paper; the smallest box around the place is that letter's.
  if (!found) parts.forEach((q, i) => { const area = (q.r - q.l) * (q.b - q.t); if (p.x >= q.l && p.x < q.r && p.y >= q.t && p.y < q.b && area < best) { best = area; found = i + 1; } });
  return found ? withMarks({ parts }, found) : [];
}

/** A part with its dots and accents. */
export function withMarks({ parts }: Pick<Ink, "parts">, part: number): number[] {
  const all = [part];
  for (let i = 0; i < all.length; i++) parts.forEach((q, k) => { if (!all.includes(k + 1) && goesWith(parts[all[i]! - 1]!, q)) all.push(k + 1); });
  return all;
}

/** The box around the parts. */
export const boxAround = ({ parts }: Ink, which: readonly number[]): Omit<Part, "area"> => {
  const of = which.map((n) => parts[n - 1]!);
  return { l: Math.min(...of.map((q) => q.l)), t: Math.min(...of.map((q) => q.t)), r: Math.max(...of.map((q) => q.r)), b: Math.max(...of.map((q) => q.b)) };
};

/** The parts' edge as shapes under the letter, a hole as a shape that cuts. */
export function shapesIn(ink: Ink, which: readonly number[], place: Place): Shape[] {
  if (!which.length) return [];
  const { width, height, values, label } = ink, box = boxAround(ink, which), EDGE = 4, W = box.r - box.l + 2 * EDGE, H = box.b - box.t + 2 * EDGE, own = new Float32Array(W * H), mine = new Set(which);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = x + box.l - EDGE, py = y + box.t - EDGE;
    if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const n = label[py * width + px]!;
    // The faint rim of the ink belongs to it, another part's does not.
    if (n > 0 ? mine.has(n) : n === 0) own[y * W + x] = values[py * width + px]!;
  }
  const rings = trace({ values: smoothed(own, W, H) }, W, H).map((ring) => ring.map((p) => toEm(place, ink, { x: p.x + box.l - EDGE + 0.5, y: p.y + box.t - EDGE + 0.5 })));
  const area = (ring: readonly Pt[]) => Math.abs(ring.reduce((n, a, i) => { const b = ring[(i + 1) % ring.length]!; return n + a.x * b.y - b.x * a.y; }, 0) / 2);
  const holds = (ring: readonly Pt[], p: Pt) => ring.reduce((on, a, i) => { const b = ring[(i + 1) % ring.length]!; return (a.y > p.y) !== (b.y > p.y) && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y) ? !on : on; }, false);
  const whole = rings.map((ring) => ({ ring, area: area(ring) })).filter((q) => q.area > 0).sort((a, b) => b.area - a.area);
  const size = place.k * Math.max(box.r - box.l, box.b - box.t);
  // Dust among the parts is gone by now, and a small dot is smaller still once its edge is calm; specks in the ink are not.
  return whole.map(({ ring, area }, i) => ({ ring, area, cut: whole.slice(0, i).filter((q) => holds(q.ring, ring[0]!)).length % 2 === 1 }))
    .filter((q) => q.area > (q.cut ? DUST : DUST / 4) * place.k ** 2)
    .map(({ ring, cut }): Shape => ({ ink: cut ? "cut" : "add", nodes: nodesOf(ring, { grain: place.k, size, loose: LOOSE * size }) })).filter((s) => s.nodes.length > 1);
}

/** The field with each value shared among its neighbours, so that a picture of hard pixels has a calm edge. */
function smoothed(values: Float32Array, W: number, H: number): Float32Array {
  const KERNEL = [0.06, 0.24, 0.4, 0.24, 0.06], pass = (from: Float32Array, step: number, long: (i: number) => number) => from.map((_, i) => KERNEL.reduce((sum, w, k) => { const at = long(i) + k - 2; return at < 0 || at >= (step === 1 ? W : H) ? sum : sum + w * from[i + (k - 2) * step]!; }, 0));
  return pass(pass(values, 1, (i) => i % W), W, (i) => Math.floor(i / W));
}

// The edge.

/** `grain`: how rough the edge is, as a pixel's size; `size`: the letter's, against which a stretch is short or long; both in thousandths of an em. */
type Edge = { readonly grain: number; readonly size: number; /** Over what length an edge turns at a corner. */ readonly span?: number; /** How far a curve may lie from the edge to do with fewer points. */ readonly loose: number };

/** A traced curve may lie this share of its letter's size from the ink: bumps of the paper and the hand lie nearer. */
export const LOOSE = 0.005;
/** A turn sharper than this over the span is a corner, in radians. */
const SHARP = 0.62;

/** The places about `step` apart along a ring. */
function even(ring: readonly Pt[], step: number): Pt[] {
  const lengths = ring.map((p, i) => far(p, ring[(i + 1) % ring.length]!)), total = lengths.reduce((a, b) => a + b, 0), n = Math.max(8, Math.round(total / step)), out: Pt[] = [];
  let i = 0, sum = 0;
  for (let k = 0; k < n; k++) {
    const at = (k * total) / n;
    while (sum + lengths[i]! < at && i < ring.length - 1) sum += lengths[i++]!;
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    out.push(plus(a, minus(b, a), lengths[i] ? (at - sum) / lengths[i]! : 0));
  }
  return out;
}

/** The places without the grain of the picture. */
function calm(ring: readonly Pt[]): Pt[] {
  let now = [...ring];
  for (let round = 0; round < 3; round++) now = now.map((p, i) => { const a = now.at(i - 1)!, b = now[(i + 1) % now.length]!; return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 }; });
  return now;
}

/** Where two lines cross, each a place and a way; null when they run alike. */
function crossing(p: Pt, u: Pt, q: Pt, v: Pt): Pt | null {
  const det = u.x * v.y - u.y * v.x;
  return Math.abs(det) < 0.1 ? null : plus(p, u, ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / det);
}

/** The ring's corners, by their place on it. */
function cornersOf(ring: readonly Pt[], k: number, span: number): Map<number, Pt> {
  const n = ring.length, at = (i: number) => ring[((i % n) + n) % n]!, turns = ring.map((p, i) => turn(minus(p, at(i - k)), minus(at(i + k), p))), out = new Map<number, Pt>();
  if (n < 6 * k) return out;
  turns.forEach((v, i) => {
    // A round turns as much on either side; a corner only here.
    const rest = Math.min(turns[(i + 2 * k) % n]!, turns[(i - 2 * k + n) % n]!);
    if (v - 0.7 * rest < SHARP) return;
    for (let d = 1; d <= k; d++) if (turns[(i + d) % n]! > v || turns[(i - d + n) % n]! >= v) return;
    // The edge is rounded off right at the corner; the lines on both sides of it say where it was.
    const near = Math.max(1, Math.round(0.5 * k)), a = at(i - near), b = at(i + near), tip = crossing(a, unit(minus(a, at(i - 2 * k))), b, unit(minus(b, at(i + 2 * k))));
    out.set(i, tip && far(tip, ring[i]!) < span ? tip : ring[i]!);
  });
  return out;
}

/** A stretch of the edge with a point at each end, the way it leaves the first and reaches the last, where they are known. */
type Run = { readonly points: readonly Pt[]; readonly out: Pt | null; readonly back: Pt | null; readonly straight?: boolean; readonly corner: boolean };

const isStraight = (points: readonly Pt[], within: number) => { const a = points[0]!, b = points.at(-1)!, way = unit(minus(b, a)); return far(a, b) > 0 && points.every((p) => Math.abs(beside(p, a, way)) <= within); };

/** The straight stretches of a line of places, longest first where they meet, as pairs of places. */
function straights(points: readonly Pt[], within: number, size: number): [number, number][] {
  const found: [number, number][] = [], n = points.length;
  for (let from = 0; from < n - 2;) {
    let to = from + 1;
    // It grows by doubling, then settles on the last place that still fits.
    for (let step = 1; step;) {
      if (to + step < n && isStraight(points.slice(from, to + step + 1), within)) { to += step; step *= 2; } else step >>= 1;
    }
    const long = far(points[from]!, points[to]!), way = unit(minus(points[to]!, points[from]!));
    if (meantStraight(long, way, size)) { found.push([from, to]); from = to; } else from += Math.max(1, (to - from) >> 2);
  }
  return found;
}

/** Where a line of places turns back in height or width, each the furthest it gets; `by`: how far it has to come back. */
function furthest(points: readonly Pt[], by: number): number[] {
  const out: number[] = [];
  for (const of of [(p: Pt) => p.x, (p: Pt) => p.y]) {
    let low = 0, high = 0, going = 0;
    points.forEach((p, i) => {
      const v = of(p);
      if (v > of(points[high]!)) high = i;
      if (v < of(points[low]!)) low = i;
      if (going >= 0 && v < of(points[high]!) - by) { if (going > 0 || high > 0) out.push(high); going = -1; low = i; }
      else if (going <= 0 && v > of(points[low]!) + by) { if (going < 0 || low > 0) out.push(low); going = 1; high = i; }
    });
  }
  // The middle of the stretch that lies as far out, and not the pixel that happens to reach furthest.
  return out.map((i) => {
    const p = points[i]!, a = points[Math.max(0, i - 3)]!, b = points[Math.min(points.length - 1, i + 3)]!, of = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? (q: Pt) => q.y : (q: Pt) => q.x;
    let from = i, to = i;
    while (from > 0 && Math.abs(of(points[from - 1]!) - of(p)) < by / 2) from--;
    while (to < points.length - 1 && Math.abs(of(points[to + 1]!) - of(p)) < by / 2) to++;
    return (from + to) >> 1;
  });
}

/** One curve along the places, or more where one would stray. */
function curves({ points, out, back, straight, corner }: Run, within: number, reach: number): Piece[] {
  const a = points[0]!, d = points.at(-1)!, n = points.length, line: Piece = { points, corner, curve: { from: a, out: null, in: null, to: d } };
  if (straight || n < 4 || isStraight(points, within)) return [line];
  const way = (from: number, to: number) => unit(minus(points[Math.min(n - 1, Math.max(0, to))]!, points[Math.min(n - 1, Math.max(0, from))]!));
  const start = out ?? way(0, reach), end = back ?? way(n - 1 - reach, n - 1), { curve, off } = along(points.slice(1, -1), a, start, d, end);
  if (curve && (off <= within || n < 2 * reach + 2)) return [{ points, corner, curve }];
  if (n < 2 * reach + 2) return [line];
  const middle = n >> 1, on = way(middle - reach, middle + reach);
  return [...curves({ points: points.slice(0, middle + 1), out: start, back: on, corner }, within, reach), ...curves({ points: points.slice(middle), out: on, back: end, corner: false }, within, reach)];
}

/** The pieces with the handles on both sides of a point in one line, but for the corners: a traced edge turns smoothly there. */
function smoothedOut(pieces: readonly Piece[], loose: number): Piece[] {
  const ways = pieces.map(({ corner, curve }, i) => {
    const before = pieces.at(i - 1)!.curve;
    if (corner || (!before.out && !curve.out)) return null;
    const way = !before.out ? arrives(before) : !curve.out ? leaves(curve) : unit(plus(arrives(before), leaves(curve)));
    // At a furthest place the handles lie level or upright.
    return Math.abs(way.x) < 0.06 ? { x: 0, y: Math.sign(way.y) } : Math.abs(way.y) < 0.06 ? { x: Math.sign(way.x), y: 0 } : way;
  });
  return pieces.map((piece, i) => {
    const out = ways[i], back = ways[(i + 1) % ways.length];
    if (!piece.curve.out || (!out && !back)) return piece;
    const one = single(piece.points, [out ?? leaves(piece.curve)], [back ?? arrives(piece.curve)], 1.2 * loose);
    return one?.curve.out ? { ...piece, curve: one.curve } : piece;
  });
}

/** The points of a shape along a closed line of places: a corner where it turns at once, one at each furthest place, and as few more as its curves need. */
export function nodesOf(ring: readonly Pt[], { grain, size, span = Math.max(3.5 * grain, 0.012 * size), loose }: Edge): Node[] {
  const step = Math.max(span / 5, 0.5), places = calm(even(ring, step)), k = Math.max(2, Math.round(span / step)), within = Math.min(3, Math.max(1.1 * grain, 1.2)), n = places.length;
  const corners = cornersOf(places, k, span), marks = [...corners.keys()].sort((a, b) => a - b);
  // A ring without corners starts at its top.
  const starts = marks.length ? marks : [places.reduce((best, p, i) => (p.y > places[best]!.y ? i : best), 0)];
  const runs = starts.flatMap((from, s): Run[] => {
    const to = starts[(s + 1) % starts.length]!, count = (to - from + n) % n || n, line = Array.from({ length: count + 1 }, (_, i) => places[(from + i) % n]!);
    if (marks.length) {
      // What the picture rounded off at the corners is left out.
      const cut = Math.min(Math.round(0.6 * k), (count - 1) >> 2);
      line.splice(1, cut);
      line.splice(line.length - 1 - cut, cut);
      line[0] = corners.get(from)!;
      line[line.length - 1] = corners.get(to)!;
    }
    if (isStraight(line, within)) return [{ points: line, out: null, back: null, straight: true, corner: marks.length > 0 }];
    // A straight stretch that starts or ends beside a corner reaches it.
    const last = line.length - 1, flat = straights(line, within / 2, size).map(([a, b]): [number, number] => [marks.length && a <= k ? 0 : a, marks.length && b >= last - k ? last : b]), inFlat = (i: number) => flat.some(([a, b]) => i >= a && i <= b);
    const bends = furthest(line, Math.max(1.5 * grain, 1.5)).filter((i) => i > 1 && i < line.length - 2 && !inFlat(i));
    const at = [...new Set([0, ...flat.flat(), ...bends, line.length - 1])].sort((a, b) => a - b);
    // Two places closer than the span are one, the ends of the run and of a straight stretch before the others.
    const firm = new Set([0, line.length - 1, ...flat.flat()]), kept = at.filter((i, j) => firm.has(i) || !at.some((o, m) => m !== j && (firm.has(o) || m < j) && Math.abs(o - i) < k));
    const ways = new Map<number, Pt>();
    if (!marks.length) { ways.set(0, { x: Math.sign(line[Math.min(3, line.length - 1)]!.x - line.at(-4)!.x) || 1, y: 0 }); ways.set(line.length - 1, ways.get(0)!); }
    for (const i of kept) if (!firm.has(i)) { const v = minus(line[Math.min(line.length - 1, i + 3)]!, line[Math.max(0, i - 3)]!); ways.set(i, Math.abs(v.x) > Math.abs(v.y) ? { x: Math.sign(v.x), y: 0 } : { x: 0, y: Math.sign(v.y) }); }
    for (const [a, b] of flat) { const way = unit(minus(line[b]!, line[a]!)); for (const i of [a, b]) if (i || !marks.length) if (i !== line.length - 1 || !marks.length) ways.set(i, way); }
    return kept.slice(1).map((b, j) => { const a = kept[j]!; return { points: line.slice(a, b + 1), corner: a === 0 && marks.length > 0, out: ways.get(a) ?? null, back: ways.get(b) ?? null, ...(flat.some(([p, q]) => p === a && q === b) && { straight: true }) }; });
  });
  const pieces = runs.flatMap((run) => curves(run, within, k)), all = smoothedOut(fewest(pieces, { loose, size, grain }), loose).map((p) => p.curve), whole = (p: Pt): Pt => ({ x: Math.round(p.x), y: Math.round(p.y) });
  return nodesOn(all.filter((c) => far(whole(c.from), whole(c.to)) > 0), 0.12);
}
