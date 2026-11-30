/**
 * Corners rounded: what the far end of the Softness axis draws (masters.ts solves it at every
 * master). Each sharp outer corner of the default outline is split in three, on, off and on
 * (copies.ts); at the axis end the two on-curve points slide back along their edges and the
 * corner becomes a quadratic curve. Inner corners stay sharp.
 *
 * At every master the radius is at most a quarter of the em, a share of either edge, so the two
 * corners of a short edge never meet, and the stroke's thickness across either edge, so the curve
 * never cuts through a thin stroke. A master the font was not drawn with may have strokes turned
 * inside out, so the axis is drawn on the font's own masters, before its axes are stretched.
 *
 * Only corners on the letter's outline round, at each master. Where two strokes overlap (a K's
 * leg over its stem) a corner of one inside or on the other is no corner of the letter, and
 * rounding it would cut a notch where they meet; strokes apart at one weight may touch at another.
 * Between masters the font interpolates, so a rounded corner's ends may stray a little from
 * edges that turn from one master to the next. A font with its own Softness axis (Fraunces) is
 * left as it is.
 */
import { copyPoints, type Copy } from "./copies";
import { segments, type Glyph } from "./glyf";
import { drawAxis, type Drawing } from "./masters";
import type { NewAxis } from "./newaxes";
import { readTables, tagAt, view } from "./sfnt";

export const SOFT: NewAxis = { tag: "SOFT", min: 0, default: 0, max: 100 };

const RADIUS = 0.25; // of the em, at most
const SHARE = 0.45; // of an edge at most, so the two corners of an edge never meet
const SHARP = 0.9; // a corner turns farther than this cosine (about 25 degrees)
const NEAR = 1; // a corner this close to another contour, in font units, lies on it

type XY = { readonly x: number; readonly y: number };
type Poly = readonly XY[];

/** The font with the Softness axis, or as it is when it has one of its own. */
export function softness(font: Uint8Array): Uint8Array {
  const tables = readTables(font);
  if (axisTags(tables.get("fvar")).includes(SOFT.tag)) return font;
  const radius = RADIUS * view(tables.get("head")!).getUint16(18);
  // Each glyph's corners: where they start among its new points, and the side its ink lies on.
  const split = new Map<number, { starts: number[]; ink: 1 | -1 }>();
  const copied = copyPoints(font, (gid, glyph) => {
    const found = corners(glyph);
    if (!found) return null;
    const starts: number[] = [];
    let n = 0;
    const copies = rings(glyph).map((ring) => {
      const out: Copy[] = [];
      for (const i of ring) {
        if (!found.points.has(i)) out.push({ from: i, on: glyph.points[i]!.on });
        else {
          starts.push(n + out.length);
          out.push({ from: i, on: true }, { from: i, on: false }, { from: i, on: true });
        }
      }
      n += out.length;
      return out;
    });
    split.set(gid, { starts, ink: found.ink });
    return copies;
  });
  return drawAxis(copied, SOFT, (gid, _glyph, sign) => {
    const s = split.get(gid);
    return sign > 0 && s ? round(s.starts, s.ink, radius) : null;
  });
}

function axisTags(fvar: Uint8Array | undefined): string[] {
  if (!fvar) return [];
  const v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  return Array.from({ length: v.getUint16(8) }, (_, i) => tagAt(fvar, at + i * size));
}

/**
 * Each corner, split in three from `starts` on, rounded: its on-curve points back along their
 * edges by `radius` at most. `ink` is the side of a contour's way the ink lies on (+1 left).
 */
function round(starts: readonly number[], ink: 1 | -1, radius: number): Drawing {
  return (outline) => {
    const pts = outline.points, to = pts.map((p) => ({ x: p.x, y: p.y })), ringOf = rings(outline), polys = segments(outline).map(flatten);
    const inward = (e: XY): XY => (ink > 0 ? { x: -e.y, y: e.x } : { x: e.y, y: -e.x });
    for (const k of starts) {
      const contour = ringOf.findIndex((r) => r.includes(k)), ring = ringOf[contour]!, at = ring.indexOf(k);
      const c = pts[k]!, a = pts[ring[(at + ring.length - 1) % ring.length]!]!, b = pts[ring[(at + 3) % ring.length]!]!;
      if (!onOutline(polys, contour, c)) continue;
      const din = Math.hypot(c.x - a.x, c.y - a.y), dout = Math.hypot(b.x - c.x, b.y - c.y);
      let r = Math.min(radius, SHARE * din, SHARE * dout);
      if (!(r > 0)) continue;
      const e1 = { x: (c.x - a.x) / din, y: (c.y - a.y) / din }, e2 = { x: (b.x - c.x) / dout, y: (b.y - c.y) / dout };
      // The stroke's thickness across each edge, halfway along what the curve takes of it.
      r = Math.min(r, ray(polys, { x: c.x - (r / 2) * e1.x, y: c.y - (r / 2) * e1.y }, inward(e1)), ray(polys, { x: c.x + (r / 2) * e2.x, y: c.y + (r / 2) * e2.y }, inward(e2)));
      to[k] = { x: c.x - r * e1.x, y: c.y - r * e1.y };
      to[k + 2] = { x: c.x + r * e2.x, y: c.y + r * e2.y };
    }
    return to;
  };
}

/** The point numbers of each contour. */
function rings(glyph: Glyph): number[][] {
  return glyph.ends.map((last, k) => {
    const first = k ? glyph.ends[k - 1]! + 1 : 0;
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });
}

/**
 * The on-curve points where a contour turns sharply outward, and the side of a contour's way its
 * ink lies on; null when there is none.
 */
function corners(glyph: Glyph): { points: Set<number>; ink: 1 | -1 } | null {
  const pts = glyph.points, all = rings(glyph), polys = segments(glyph).map(flatten), points = new Set<number>();
  if (polys.length !== all.length) return null;
  // The largest contour is an outer one: its way shows which side ink lies on.
  const ink = area(polys.reduce((p, q) => (Math.abs(area(q)) > Math.abs(area(p)) ? q : p))) > 0 ? 1 : -1;
  for (const ring of all) {
    if (ring.length < 3) continue;
    ring.forEach((i, k) => {
      const p = pts[i]!, a = pts[ring[(k + ring.length - 1) % ring.length]!]!, b = pts[ring[(k + 1) % ring.length]!]!;
      const ux = p.x - a.x, uy = p.y - a.y, vx = b.x - p.x, vy = b.y - p.y, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      // Sharp, and turning toward the ink: an outer corner.
      if (p.on && lu && lv && (ux * vx + uy * vy) / (lu * lv) < SHARP && (ux * vy - uy * vx) * ink > 0) points.add(i);
    });
  }
  return points.size ? { points, ink } : null;
}

/**
 * Whether a point of contour `c` lies on the letter's outline: not on another contour, and with
 * no ink from the others' winding on one side of this contour there.
 */
function onOutline(polys: readonly Poly[], c: number, p: XY): boolean {
  const others = polys.filter((_, d) => d !== c);
  if (others.some((poly) => distance(poly, p) <= NEAR)) return false;
  const w = others.reduce((sum, poly) => sum + winding(poly, p), 0);
  return w === 0 || w + Math.sign(area(polys[c]!)) === 0;
}

/** A contour as a polygon, each curve in eight pieces. */
function flatten(contour: ReturnType<typeof segments>[number]): Poly {
  const out: XY[] = [];
  for (const s of contour) {
    if (s.cx === null || s.cy === null) out.push({ x: s.x1, y: s.y1 });
    else for (let k = 1; k <= 8; k++) {
      const t = k / 8, u = 1 - t;
      out.push({ x: u * u * s.x0 + 2 * u * t * s.cx + t * t * s.x1, y: u * u * s.y0 + 2 * u * t * s.cy + t * t * s.y1 });
    }
  }
  return out;
}

/** Twice the signed area: positive when the polygon runs counterclockwise. */
function area(poly: Poly): number {
  return poly.reduce((sum, b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!;
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
}

/** How many times the polygon runs counterclockwise around `p`. */
function winding(poly: Poly, p: XY): number {
  let w = 0;
  poly.forEach((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!;
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y && b.y > p.y && side > 0) w++;
    else if (a.y > p.y && b.y <= p.y && side < 0) w--;
  });
  return w;
}

/** How far `p` lies from the polygon's edges. */
function distance(poly: Poly, p: XY): number {
  return Math.min(...poly.map((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!, dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }));
}

/** How far a ray from `o` along `d` goes before it meets the outline (past half a unit); Infinity when it never does. */
function ray(polys: readonly Poly[], o: XY, d: XY): number {
  let best = Infinity;
  for (const poly of polys) poly.forEach((b, k) => {
    const a = poly[(k + poly.length - 1) % poly.length]!, ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-9) return;
    const s = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den, u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den;
    if (s > 0.5 && u >= 0 && u <= 1 && s < best) best = s;
  });
  return best;
}
