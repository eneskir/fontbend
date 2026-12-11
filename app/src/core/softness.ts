/**
 * Corners rounded: what the far end of the Softness axis draws (masters.ts solves it at every
 * master). Each sharp outer corner of the default outline is split in three, on, off and on
 * (copies.ts); at the axis end the two on-curve points slide back along their edges and the
 * corner becomes a quadratic curve. Inner corners stay sharp.
 *
 * At every master the radius is at most a quarter of the em, half of either edge, so the two corners
 * of a stem's end meet at its middle (a unit short of it) and the end turns round, and the stroke's thickness across either
 * edge, so the curve never cuts through a thin stroke. A master the font was not drawn with may have strokes turned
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
import { rings, type Glyph } from "./glyf";
import { drawAxis, type Drawing } from "./masters";
import { SOFT } from "./axis";
import { fvarTags } from "./newaxes";
import { inkSide, onOutline, polygons, ray, type XY } from "./polygons";
import { readTables, view } from "./sfnt";

const RADIUS = 0.25; // of the em, at most
const SHARE = 0.5; // of an edge at most: two corners of an edge meet at its middle
const GAP = 1; // in font units, kept from the middle: each master is rounded, and two points meeting there could pass
const SHARP = 0.9; // a corner turns farther than this cosine (about 25 degrees)
const NEAR = 1; // a corner this close to another contour, in font units, lies on it

/** The font with the Softness axis, or as it is when it has one of its own. */
export function softness(font: Uint8Array): Uint8Array {
  const tables = readTables(font);
  const fvar = tables.get("fvar");
  if (fvar && fvarTags(fvar).includes(SOFT.tag)) return font;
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

/**
 * Each corner, split in three from `starts` on, rounded: its on-curve points back along their
 * edges by `radius` at most. `ink` is the side of a contour's way the ink lies on (+1 left).
 */
function round(starts: readonly number[], ink: 1 | -1, radius: number): Drawing {
  return (outline) => {
    const pts = outline.points, to = pts.map((p) => ({ x: p.x, y: p.y })), ringOf = rings(outline), polys = polygons(outline);
    const inward = (e: XY): XY => (ink > 0 ? { x: -e.y, y: e.x } : { x: e.y, y: -e.x });
    for (const k of starts) {
      const contour = ringOf.findIndex((r) => r.includes(k)), ring = ringOf[contour]!, at = ring.indexOf(k);
      const c = pts[k]!, a = pts[ring[(at + ring.length - 1) % ring.length]!]!, b = pts[ring[(at + 3) % ring.length]!]!;
      if (!onOutline(polys, contour, c, NEAR)) continue;
      const din = Math.hypot(c.x - a.x, c.y - a.y), dout = Math.hypot(b.x - c.x, b.y - c.y);
      let r = Math.min(radius, SHARE * din - GAP, SHARE * dout - GAP);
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

/**
 * The on-curve points where a contour turns sharply outward, and the side of a contour's way its
 * ink lies on; null when there is none.
 */
function corners(glyph: Glyph): { points: Set<number>; ink: 1 | -1 } | null {
  const pts = glyph.points, all = rings(glyph), polys = polygons(glyph), points = new Set<number>();
  if (polys.length !== all.length) return null;
  const ink = inkSide(polys);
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

