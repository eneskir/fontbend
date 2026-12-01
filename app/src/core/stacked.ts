/**
 * Serifs and Softness draw stem ends and corners as copies of a font's points (core/copies), which
 * lie on each other wherever the axis leaves them be: a corner too short to round, a serif folded
 * into its stem, or every corner while Softness stays at 0. A static font has no other value to move
 * them to, so they are merged, and the letters keep their outline: exactly, but where an on-curve
 * point TrueType puts halfway between two control points has to be written in, to the nearest unit.
 */
import { glyphData, parseGlyph, rings, type Glyph } from "./glyf";
import { lsbOffset, writeGlyphs } from "./newaxes";
import { view } from "./sfnt";
import { encodeSimple } from "./transform";

const OVERLAP_SIMPLE = 0x40;

type Point = Glyph["points"][number];
/** A point of a contour spelled out, where `implied` is one TrueType puts between two control points. */
type Node = Point & { readonly implied: boolean };

/**
 * A contour with its stacked points merged. Spelled out, every control point lies between two
 * on-curve points; a control point on either of them draws the straight line between them, so it
 * goes, and so does an on-curve point on the next one. Written back, an implied point stays out
 * while control points still lie on both sides of it.
 */
export function mergeRing(ring: readonly Point[]): Point[] {
  let out = mergeOnce(ring);
  // A point written in to the nearest unit may land on its neighbour, which the next round merges.
  for (let rounds = ring.length; rounds > 0 && stacked(out); rounds--) out = mergeOnce(out);
  return out;
}

const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const stacked = (ring: readonly Point[]) => ring.length > 1 && ring.some((p, i) => same(p, ring[(i + 1) % ring.length]!));

function mergeOnce(ring: readonly Point[]): Point[] {
  const nodes: Node[] = ring.flatMap((p, i) => {
    const next = ring[(i + 1) % ring.length]!, node = { ...p, implied: false };
    return p.on || next.on || ring.length === 1 ? [node] : [node, { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2, on: true, implied: true }];
  });
  for (let changed = true; changed && nodes.length > 1;) {
    changed = false;
    for (let i = 0; i < nodes.length && nodes.length > 1; i++) {
      const n = nodes.length, p = nodes[i]!, next = nodes[(i + 1) % n]!;
      if (!same(p, next)) continue;
      // The control point goes; of two on-curve points, the one the font wrote stays.
      nodes.splice(!p.on || (next.on && p.implied && !next.implied) ? i : (i + 1) % n, 1);
      changed = true;
      i--;
    }
  }
  return nodes.flatMap((p, i) => {
    if (!p.implied) return [{ x: p.x, y: p.y, on: p.on }];
    const n = nodes.length;
    return !nodes[(i + n - 1) % n]!.on && !nodes[(i + 1) % n]!.on ? [] : [{ x: Math.round(p.x), y: Math.round(p.y), on: true }];
  });
}

/** A simple glyph's first flag says whether its contours overlap; kept, as the rasterizer needs it. */
function overlaps(data: Uint8Array): boolean {
  const v = view(data), contours = v.getInt16(0);
  const at = 10 + contours * 2;
  return (data[at + 2 + v.getUint16(at)]! & OVERLAP_SIMPLE) !== 0;
}

/** The static font's glyf, loca and the tables they touch with stacked points merged; the tables as they were when none are. */
export function mergeStacked(tables: ReadonlyMap<string, Uint8Array>): Map<string, Uint8Array> {
  const t = new Map(tables), count = view(t.get("maxp")!).getUint16(4), hhea = t.get("hhea")!, hmtx = t.get("hmtx")!;
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>();
  for (let g = 0; g < count; g++) {
    const data = glyphData(t, g), glyph = data && parseGlyph(data);
    if (!glyph || glyph.points.length === 0) continue;
    const contours = rings(glyph).map((ring) => mergeRing(ring.map((i) => glyph.points[i]!)));
    const points = contours.flat();
    if (points.length === glyph.points.length && points.every((p, i) => p.x === glyph.points[i]!.x && p.y === glyph.points[i]!.y && p.on === glyph.points[i]!.on)) continue;
    const ends = contours.map((_, k) => contours.slice(0, k + 1).reduce((n, c) => n + c.length, 0) - 1);
    replaced.set(g, { data: encodeSimple({ points, ends }, overlaps(data)), lsb: view(hmtx).getInt16(lsbOffset(hhea, g)) });
  }
  if (replaced.size === 0) return t;
  const out = new Map(t);
  writeGlyphs(t, out, replaced);
  return out;
}
