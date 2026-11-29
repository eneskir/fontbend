/**
 * Some simple glyphs of a variable font redrawn as copies of their own points: a corner split in
 * three, a contour added onto a stem end. At the default a copy sits on its point, and on every
 * axis it moves as its point does, so the font draws as before until an added axis moves the
 * copies apart (masters.ts).
 *
 * A composite part placed by matching points counts on its glyph's point numbers, so the parts of
 * such composites keep theirs (none in the catalog). A redrawn glyph loses its instructions; a
 * glyph given more contours is marked as overlapping, since an added contour lies on the old ones.
 */
import { glyphData, type Glyph } from "./glyf";
import { sharedPeaks, writeGvar, type Written } from "./gvar";
import { lsbOffset, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple, pointCount, readSource } from "./transform";
import { deltasFor, readTuples, type Tuple } from "./variation";

/** A point of the new outline: the old point it copies, and whether it is on the curve. */
export type Copy = { readonly from: number; readonly on: boolean };

/** A glyph's new outline, contour by contour. */
export type Copies = readonly (readonly Copy[])[];

const XY_VALUES = 2;

function fail(why: string): never {
  throw new Error(`copyPoints: ${why}`);
}

/** The font with each simple glyph `plan` gives copies for drawn with them (null leaves the glyph as it is). */
export function copyPoints(font: Uint8Array, plan: (gid: number, glyph: Glyph) => Copies | null): Uint8Array {
  const tables = readTables(font);
  const need = (tag: string) => tables.get(tag) ?? fail(`no ${tag} table`);
  const gvar = need("gvar"), hhea = need("hhea"), hmtx = need("hmtx"), count = view(need("maxp")).getUint16(4);
  const numbered = matchedParts(tables, count);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>();
  const glyphs = Array.from({ length: count }, (_, g): Written[] => {
    const data = glyphData(tables, g), source = readSource(data);
    const tuples = readTuples(gvar, g, pointCount(source) + 4);
    if (source.kind !== "simple" || numbered.has(g)) return tuples;
    const copies = plan(g, source.glyph);
    if (!copies) return tuples;
    const old = source.glyph, n = old.points.length;
    const flat = copies.flat();
    if (copies.some((c) => c.length === 0) || flat.some((c) => !(c.from >= 0 && c.from < n))) fail(`glyph ${g}: a copy of no point`);
    const ends: number[] = [];
    copies.forEach((c) => ends.push((ends.at(-1) ?? -1) + c.length));
    const glyph: Glyph = { points: flat.map((c) => ({ x: old.points[c.from]!.x, y: old.points[c.from]!.y, on: c.on })), ends };
    const encoded = encodeSimple(glyph, source.overlap || copies.length > old.ends.length);
    // The origin stays where it was, so the side bearing follows the new bounds.
    const origin = view(data!).getInt16(2) - view(hmtx).getInt16(lsbOffset(hhea, g));
    replaced.set(g, { data: encoded, lsb: view(encoded).getInt16(2) - origin });
    return tuples.map((t) => copiedTuple(t, old, glyph, flat));
  });
  if (replaced.size === 0) return font;
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  out.set("gvar", writeGvar(view(gvar).getUint16(4), sharedPeaks(gvar), glyphs));
  return writeFont(font, out);
}

/**
 * A tuple of the old outline as one of the new. A copy of a listed point is listed with its
 * delta, so readers infer the others as before. Where a contour of copies would be inferred more
 * than half a unit off (a contour added on points it does not list), its every point is listed.
 * Inference stays within a contour, so the others draw exactly as they did.
 */
function copiedTuple(t: Tuple, old: Glyph, glyph: Glyph, flat: readonly Copy[]): Written {
  const n = old.points.length, m = flat.length;
  const [fx, fy] = deltasFor(t, old);
  const dx = flat.map((c) => fx[c.from]!), dy = flat.map((c) => fy[c.from]!);
  const phantom = (j: number): [number, number] => {
    if (!t.points) return [t.dx[n + j]!, t.dy[n + j]!];
    const i = t.points.indexOf(n + j);
    return i < 0 ? [0, 0] : [t.dx[i]!, t.dy[i]!];
  };
  const phantoms = [0, 1, 2, 3].map(phantom);
  if (!t.points) return { peak: t.peak, start: t.start, end: t.end, points: null, dx: [...dx, ...phantoms.map((p) => p[0])], dy: [...dy, ...phantoms.map((p) => p[1])] };
  const was = new Set(t.points), listed = new Set(flat.flatMap((c, k) => (was.has(c.from) ? [k] : [])));
  const pick = () => [...listed].sort((a, b) => a - b);
  const sparse = pick();
  const [ix, iy] = deltasFor({ peak: [], start: null, end: null, points: sparse, dx: sparse.map((k) => dx[k]!), dy: sparse.map((k) => dy[k]!) }, glyph);
  let first = 0;
  for (const last of glyph.ends) {
    const ring = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    if (ring.some((k) => !listed.has(k) && (Math.abs(ix[k]! - dx[k]!) > 0.5 || Math.abs(iy[k]! - dy[k]!) > 0.5))) ring.forEach((k) => listed.add(k));
    first = last + 1;
  }
  const kept = [0, 1, 2, 3].filter((j) => was.has(n + j)), copied = pick();
  return {
    peak: t.peak, start: t.start, end: t.end, points: [...copied, ...kept.map((j) => m + j)],
    // Inferred deltas are fractions; a listed one is a whole number.
    dx: [...copied.map((k) => Math.round(dx[k]!)), ...kept.map((j) => phantoms[j]![0])],
    dy: [...copied.map((k) => Math.round(dy[k]!)), ...kept.map((j) => phantoms[j]![1])],
  };
}

/** Glyphs used, at any depth, by a composite that places a part by matching points. */
function matchedParts(tables: Map<string, Uint8Array>, count: number): Set<number> {
  const out = new Set<number>();
  const add = (g: number, depth: number) => {
    if (out.has(g) || depth > 8) return;
    out.add(g);
    const s = readSource(glyphData(tables, g));
    if (s.kind === "composite") for (const p of s.parts) add(p.gid, depth + 1);
  };
  for (let g = 0; g < count; g++) {
    const s = readSource(glyphData(tables, g));
    if (s.kind === "composite" && s.parts.some((p) => !(p.flags & XY_VALUES))) for (const p of s.parts) add(p.gid, 0);
  }
  return out;
}
