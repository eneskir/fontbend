/**
 * Slab serifs added: what the plus end of the Serifs axis draws (masters.ts solves it at every
 * master). Found on a glyph's default outline.
 *
 * A stem side is a straight, nearly vertical edge (its curve handles, if any, on it), at least
 * STEM x-heights long on one side of the stem (a beak or spur is shorter). A stem ends on the
 * baseline, the x-height, the cap height or the glyph's top or bottom (a beak, as in a serif Z,
 * ends between them). Where the contour leaves one side's end and, within reach, comes back along
 * the other side of the same stem, the stem ends there: cut flat across, or round (Nunito). The slab sits on the end's farthest point, a round end's horizontal
 * tangent, and reaches out on both sides. Where the contour leaves a side's end flat across the
 * stem and goes on (the top of an n, the foot of an E), the slab reaches out on the side's outer
 * side only.
 *
 * Each slab is a contour of its own (copies.ts): at the default its four points sit on the stem's
 * end, a line with no area, and at the axis end a slab over the stem's end. At every master its
 * thickness is a share of the stem's width there, at least as deep as a round end, and it reaches
 * out a share of the em, no more than a share of the room to the next stroke of the glyph or, with
 * none, to the glyph's side, so two slabs never meet.
 */
import { rings, type Glyph, type Point } from "./glyf";
import type { Drawing } from "./masters";
import { inkSide, onOutline, polygons, ray, type Poly, type XY } from "./polygons";

/**
 * A slab: its four points from `at` on, the point each copies, and which corner each takes ([0, 0]
 * the lower left, [1, 1] the upper right) in the way the font's contours run. It grows up from the
 * end's line (`up` 1, a foot) or down (a top).
 *
 * `stem` says where it sits: across the end, `cap` the contour from one side's end to the other
 * side's start; on one side, `end` the side's end, `far` its other end, reaching out the way `out`
 * along x.
 */
export type Slab = {
  readonly at: number; readonly from: readonly number[]; readonly corners: readonly (readonly [0 | 1, 0 | 1])[];
  readonly up: 1 | -1; readonly stem: Across | OneSide;
};
type Across = { readonly kind: "across"; readonly cap: readonly number[] };
type OneSide = { readonly kind: "side"; readonly end: number; readonly far: number; readonly out: 1 | -1 };

// Sizes in x-heights: a stem side is at least LONG long and LENGTHS times the stem's width, one of
// its two sides at least STEM long; a stem is WIDE wide.
const LONG = 0.3, STEM = 0.6, LENGTHS = 1.5, WIDE = [0.02, 0.45] as const;
const STEEP = 0.1; // a stem side leans off vertical at most this much (a heavy weight's flared leg)
const FLAT = 0.06; // a flat end leans off horizontal at most this much
const CAP = 16; // an end across a stem has at most this many points (a rounded corner has several)
// Shares of the stem's width: a cut across it is level within LEVEL (else slanted, as a t's top), a
// round end reaches at most DEEP past its sides, an end on one side runs at least ALONG across it,
// and ink fills at least FULL of it.
const LEVEL = 0.15, DEEP = 0.75, ALONG = 0.5, FULL = 0.8;
const NEAR = 1; // an end this close to another contour, in font units, lies on it

// At the axis end: a slab is THICK of its stem's width thick and reaches out OVER of the em, no more
// than GAP of the room to the next stroke and SIDE of the room to the glyph's side.
const THICK = 0.35, OVER = 0.045, GAP = 0.4, SIDE = 0.5;

/**
 * The slabs a glyph's default outline gets, their points numbered after its own. Its stems end on
 * `lines` (the glyph's top and bottom besides), within `reach`.
 */
export function findSlabs(glyph: Glyph, xHeight: number, lines: readonly number[], reach: number): Slab[] {
  const pts = glyph.points, all = rings(glyph), polys = polygons(glyph);
  if (!all.length || polys.length !== all.length) return [];
  const ys = pts.map((p) => p.y), ends = [...lines, Math.min(...ys), Math.max(...ys)];
  const onLine = (y: number) => ends.some((l) => Math.abs(l - y) <= reach);
  const ink = inkSide(polys), corners = ink > 0 ? CCW : CW, out: Slab[] = [], used = new Set<number>();
  const slab = (from: (x: 0 | 1) => number, up: 1 | -1, stem: Across | OneSide) =>
    out.push({ at: pts.length + 4 * out.length, from: corners.map(([x]) => from(x)), corners, up, stem });

  all.forEach((ring, c) => {
    const at = (k: number) => ring[((k % ring.length) + ring.length) % ring.length]!;
    // Each stem side: on-curve points i at ring place k to j at place kj; `ink` is the way along x its ink lies.
    const sides = runs(pts, ring).flatMap(([k, kj]) => {
      const i = at(k), j = at(kj), a = pts[i]!, b = pts[j]!, dy = b.y - a.y;
      if (!(Math.abs(dy) >= LONG * xHeight && Math.abs(b.x - a.x) <= STEEP * Math.abs(dy))) return [];
      return [{ k, kj, i, j, ink: (ink > 0 ? -Math.sign(dy) : Math.sign(dy)) as 1 | -1 }];
    });
    const length = (s: (typeof sides)[number]) => Math.abs(pts[s.j]!.y - pts[s.i]!.y);
    const long = (s: (typeof sides)[number], w: number) => length(s) >= LENGTHS * w;
    const wide = (w: number) => w >= WIDE[0] * xHeight && w <= WIDE[1] * xHeight;

    // Across: from a side's end round to the next side's start, the other side of the same stem.
    if (sides.length >= 2) sides.forEach((s, q) => {
      const t = sides[(q + 1) % sides.length]!, steps = (t.k - s.kj + ring.length) % ring.length;
      if (steps > CAP || Math.max(length(s), length(t)) < STEM * xHeight) return;
      const cap = Array.from({ length: steps + 1 }, (_, m) => at(s.kj + m)), a = pts[s.j]!, b = pts[t.i]!;
      const dir = Math.sign(b.x - a.x), w = Math.abs(b.x - a.x), lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
      // Ink all across between the two sides (not an O's counter).
      if (!(dir === s.ink && t.ink === -dir && wide(w) && long(s, w) && long(t, w) && Math.max(...across(polys, pts[s.i]!, a, s.ink)) >= FULL * w)) return;
      const up = a.y < pts[s.i]!.y ? 1 : -1, near = up > 0 ? Math.max(a.y, b.y) : Math.min(a.y, b.y), far = farthest(pts, cap, up);
      const depth = up > 0 ? Math.min(a.y, b.y) - far : far - Math.max(a.y, b.y);
      // Level: both sides end alike, or the end runs flat across most of the stem (its corners rounded).
      const flat = cap.filter((i) => Math.abs(pts[i]!.y - far) <= 1).map((i) => pts[i]!.x);
      const level = Math.abs(a.y - b.y) <= LEVEL * w || Math.max(...flat) - Math.min(...flat) >= ALONG * w;
      const inside = cap.every((i) => pts[i]!.x >= lo - LEVEL * w - 1 && pts[i]!.x <= hi + LEVEL * w + 1 && (near - pts[i]!.y) * up >= -LEVEL * w);
      if (!level || !inside || depth > DEEP * w || !onLine(far) || !onOutline(polys, c, a, NEAR) || !onOutline(polys, c, b, NEAR)) return;
      used.add(s.j).add(t.i);
      slab((x) => ((a.x < b.x) === (x === 0) ? s.j : t.i), up, { kind: "across", cap });
    });

    // On one side: a side's end where the contour goes on flat across the stem.
    for (const s of sides) {
      if (length(s) < STEM * xHeight) continue;
      for (const [end, far, next] of [[s.j, s.i, at(s.kj + 1)], [s.i, s.j, at(s.k - 1)]] as const) {
        const e = pts[end]!, n = pts[next]!, dx = n.x - e.x;
        if (used.has(end) || !n.on || Math.sign(dx) !== s.ink || Math.abs(n.y - e.y) > FLAT * Math.abs(dx)) continue;
        const w = Math.min(...across(polys, pts[far]!, e, s.ink));
        if (!wide(w) || !long(s, w) || Math.abs(dx) < ALONG * w || !onLine(e.y) || !onOutline(polys, c, e, NEAR)) continue;
        used.add(end);
        slab(() => end, e.y < pts[far]!.y ? 1 : -1, { kind: "side", end, far, out: -s.ink as 1 | -1 });
      }
    }
  });
  return out;
}

/**
 * The straight runs of a contour, nearly vertical one way (handles on them count), as the ring
 * places of their first and last on-curve points.
 */
function runs(pts: readonly Point[], ring: readonly number[]): [number, number][] {
  const n = ring.length, at = (k: number) => pts[ring[((k % n) + n) % n]!]!;
  // The way each piece from place k to k + 1 runs along y, 0 when it is not nearly vertical.
  const way = ring.map((_, k) => {
    const a = at(k), b = at(k + 1), dy = b.y - a.y;
    return dy !== 0 && Math.abs(b.x - a.x) <= STEEP * Math.abs(dy) ? Math.sign(dy) : 0;
  });
  const first = way.findIndex((w, k) => way[(k + n - 1) % n] !== w);
  if (first < 0) return [];
  const out: [number, number][] = [];
  for (let k = first; k < first + n;) {
    let m = k;
    while (m + 1 < first + n && way[(m + 1) % n] === way[k % n]) m++;
    if (way[k % n]) {
      // From the run's first on-curve point to its last: places k to m + 1.
      let a = k, b = m + 1;
      while (a < b && !at(a).on) a++;
      while (b > a && !at(b).on) b--;
      if (b > a) out.push([a % n, b % n]);
    }
    k = m + 1;
  }
  return out;
}

/** A slab's corners in the way a contour runs: clockwise, or counterclockwise. */
const CW = [[0, 0], [0, 1], [1, 1], [1, 0]] as const, CCW = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

/** The glyph's contours as they are, then one per slab, each point a copy of the one it sits on at the default. */
export function slabCopies(glyph: Glyph, slabs: readonly Slab[]): { from: number; on: boolean }[][] {
  return [...rings(glyph).map((ring) => ring.map((i) => ({ from: i, on: glyph.points[i]!.on }))), ...slabs.map((s) => s.from.map((from) => ({ from, on: true })))];
}

/** The glyph's own contours of an outline `slabCopies` laid out: the slabs' come after them. */
export function ownOutline(outline: Glyph, slabs: readonly Slab[]): Glyph {
  if (!slabs.length) return outline;
  return { points: outline.points.slice(0, slabs[0]!.at), ends: outline.ends.slice(0, outline.ends.length - slabs.length) };
}

/** Each slab drawn at whatever master the outline is; the glyph's own points stay. */
export function slabDrawing(slabs: readonly Slab[], upm: number): Drawing {
  return (outline, frame) => {
    const pts = outline.points, to = pts.map((p) => ({ x: p.x, y: p.y }));
    // Room from x to the glyph's side the way `dir`.
    const room = (x: number, dir: 1 | -1) => (dir > 0 ? frame.right - x : x - frame.left);
    const own = polygons(ownOutline(outline, slabs));
    // How far the slab reaches out from a stem side at x, along `dir`, at height y.
    const reach = (x: number, y: number, dir: 1 | -1, lean: number) => {
      const free = lean + ray(own, { x: x + dir * lean, y }, { x: dir, y: 0 });
      return Math.max(0, Math.min(OVER * upm, GAP * free, SIDE * room(x, dir)));
    };
    for (const s of slabs) {
      let x0: number, x1: number, y: number, t: number;
      const stem = s.stem;
      if (stem.kind === "across") {
        const a = pts[stem.cap[0]!]!, b = pts[stem.cap.at(-1)!]!, lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x), w = hi - lo;
        y = farthest(pts, stem.cap, s.up);
        t = Math.max(THICK * w, s.up > 0 ? Math.min(a.y, b.y) - y : y - Math.max(a.y, b.y));
        const mid = y + (s.up * t) / 2;
        x0 = lo - reach(lo, mid, -1, STEEP * t + 1);
        x1 = hi + reach(hi, mid, 1, STEEP * t + 1);
      } else {
        const e = pts[stem.end]!, w = Math.min(...across(own, pts[stem.far]!, e, (-stem.out) as 1 | -1));
        if (!Number.isFinite(w)) continue;
        y = e.y;
        t = THICK * w;
        const o = reach(e.x, y + (s.up * t) / 2, stem.out, STEEP * t + 1);
        [x0, x1] = stem.out > 0 ? [e.x - w, e.x + o] : [e.x - o, e.x + w];
      }
      const [y0, y1] = s.up > 0 ? [y, y + t] : [y - t, y];
      s.corners.forEach(([cx, cy], k) => { to[s.at + k] = { x: cx ? x1 : x0, y: cy ? y1 : y0 }; });
    }
    return to;
  };
}

/**
 * How far ink runs across a stem from its side `a`-`b` the way `ink` along x, at three places along
 * it: the least is its width where a bar or another contour meets it at the others.
 */
function across(polys: readonly Poly[], a: XY, b: XY, ink: 1 | -1): number[] {
  return [0.25, 0.5, 0.75].map((f) => ray(polys, { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) }, { x: ink, y: 0 }));
}

/** The lowest (`up` 1) or highest y the contour through `cap` reaches, its curves' turning points included. */
function farthest(pts: readonly Point[], cap: readonly number[], up: 1 | -1): number {
  const ys: number[] = [];
  let start = pts[cap[0]!]!;
  ys.push(start.y);
  for (let k = 1; k < cap.length; k++) {
    const p = pts[cap[k]!]!;
    if (p.on) { ys.push(p.y); start = p; continue; }
    const next = pts[cap[k + 1]!]!, end = next.on ? next : { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2, on: true };
    const den = start.y - 2 * p.y + end.y, u = den ? (start.y - p.y) / den : -1;
    if (u > 0 && u < 1) ys.push((1 - u) ** 2 * start.y + 2 * (1 - u) * u * p.y + u * u * end.y);
    ys.push(end.y);
    start = end;
    if (next.on) k++;
  }
  return up > 0 ? Math.min(...ys) : Math.max(...ys);
}
