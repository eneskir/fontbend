/**
 * The tables every axis Fontbend adds to a variable font needs, whatever the axis draws: an fvar
 * record (named instances keep the default on it), an avar map, and glyf, loca and hmtx when
 * some glyphs are rewritten. HVAR, VVAR and MVAR go, since their regions would lack the new
 * axes (browsers then take advances from gvar's phantom points). The axis's own outlines and
 * layout values are the caller's.
 */
import { glyphData, outline } from "./glyf";
import { view } from "./sfnt";
import type { Span } from "./varstore";

/** A new axis, in its own units. */
export type NewAxis = { readonly tag: string; readonly min: number; readonly default: number; readonly max: number };

/** An avar segment map in F2Dot14: normalized value in, coordinate the variations see out. */
export type AvarMap = readonly (readonly [number, number])[];

export const ONE = 16384; // 1.0 in F2Dot14

/** The map that leaves an axis's coordinates as they are. */
export const STRAIGHT: AvarMap = [[-ONE, -ONE], [0, 0], [ONE, ONE]];

/** The span of a new axis on one side, as a region's: from the default to the end. */
export const sideSpan = (sign: 1 | -1): Span => (sign > 0 ? [0, ONE, ONE] : [-ONE, -ONE, 0]);

/** A region's peak, start or end with the font's new axes added (`total` axes in all): at 0, or at `x` on `axis`. */
export function grown(xs: readonly number[], total: number, axis?: number, x?: number): number[];
export function grown(xs: readonly number[] | null, total: number, axis?: number, x?: number): number[] | null;
export function grown(xs: readonly number[] | null, total: number, axis = -1, x = 0): number[] | null {
  if (!xs) return null;
  const r = [...xs, ...new Array<number>(total - xs.length).fill(0)];
  if (axis >= 0) r[axis] = x;
  return r;
}

function fail(why: string): never {
  throw new Error(`new axes: ${why}`);
}

export function fvarTags(fvar: Uint8Array): string[] {
  const v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  return Array.from({ length: v.getUint16(8) }, (_, k) => String.fromCharCode(...fvar.subarray(at + k * size, at + k * size + 4)));
}

/** The font's tables with `axes` in fvar and their `maps` in avar, and the tables their regions would lack dropped. */
export function withNewAxes(tables: ReadonlyMap<string, Uint8Array>, axes: readonly NewAxis[], maps: readonly AvarMap[]): Map<string, Uint8Array> {
  const fvar = tables.get("fvar") ?? fail("no fvar table");
  for (const a of axes) {
    if (!(a.min <= a.default && a.default <= a.max) || a.min === a.max) fail(`${a.tag} has no range`);
    if (fvarTags(fvar).includes(a.tag)) fail(`the font already has ${a.tag}`);
  }
  const out = new Map(tables);
  out.set("fvar", writeFvar(fvar, axes));
  out.set("avar", writeAvar(tables.get("avar") ?? null, view(fvar).getUint16(8), maps));
  for (const tag of ["HVAR", "VVAR", "MVAR"]) out.delete(tag);
  // Each hint variation stores one coordinate per axis. Its old tuples no longer fit.
  if (axes.length) out.delete("cvar");
  return out;
}

export function writeFvar(fvar: Uint8Array, axes: readonly NewAxis[]): Uint8Array {
  const v = view(fvar);
  const axesAt = v.getUint16(4), count = v.getUint16(8), axisSize = v.getUint16(10);
  const instances = v.getUint16(12), instanceSize = v.getUint16(14);
  const total = count + axes.length;
  const psName = instanceSize >= 4 + count * 4 + 2;
  const newSize = 4 + total * 4 + (psName ? 2 : 0);
  const out = new Uint8Array(16 + total * 20 + instances * newSize), w = view(out);
  w.setUint32(0, 0x00010000); w.setUint16(4, 16); w.setUint16(6, 2);
  w.setUint16(8, total); w.setUint16(10, 20); w.setUint16(12, instances); w.setUint16(14, newSize);
  for (let k = 0; k < count; k++) out.set(fvar.subarray(axesAt + k * axisSize, axesAt + k * axisSize + 20), 16 + k * 20);
  // The new axes borrow the first axis's name record, or the first ID fvar may use in a font that
  // had none, until core/axisNames names them; the browser needs no names.
  const nameId = count ? v.getUint16(axesAt + 18) : 256;
  axes.forEach((a, j) => {
    const r = 16 + (count + j) * 20;
    for (let c = 0; c < 4; c++) out[r + c] = a.tag.charCodeAt(c);
    w.setInt32(r + 4, Math.round(a.min * 65536)); w.setInt32(r + 8, Math.round(a.default * 65536)); w.setInt32(r + 12, Math.round(a.max * 65536));
    w.setUint16(r + 16, 0); w.setUint16(r + 18, nameId);
  });
  const oldAt = axesAt + count * axisSize, newAt = 16 + total * 20;
  for (let i = 0; i < instances; i++) {
    const from = oldAt + i * instanceSize, to = newAt + i * newSize;
    out.set(fvar.subarray(from, from + 4 + count * 4), to);
    axes.forEach((a, j) => w.setInt32(to + 4 + (count + j) * 4, Math.round(a.default * 65536)));
    if (psName) w.setUint16(to + 4 + total * 4, v.getUint16(from + 4 + count * 4));
  }
  return out;
}

/** avar with the old axes' maps (straight ones if the font had none) and one map per new axis. */
export function writeAvar(avar: Uint8Array | null, old: number, added: readonly AvarMap[]): Uint8Array {
  const maps: AvarMap[] = [];
  if (avar) {
    const v = view(avar);
    if (v.getUint16(0) !== 1) fail("only avar version 1 is supported");
    let at = 8;
    for (let k = 0; k < v.getUint16(6); k++) {
      const n = v.getUint16(at); at += 2;
      maps.push(Array.from({ length: n }, (_, i) => [v.getInt16(at + i * 4), v.getInt16(at + i * 4 + 2)] as const));
      at += n * 4;
    }
    if (maps.length !== old) fail("avar and fvar disagree on the number of axes");
  } else for (let k = 0; k < old; k++) maps.push(STRAIGHT);
  maps.push(...added);
  const out = new Uint8Array(8 + maps.reduce((n, m) => n + 2 + m.length * 4, 0)), w = view(out);
  w.setUint16(0, 1); w.setUint16(2, 0); w.setUint16(4, 0); w.setUint16(6, maps.length);
  let at = 8;
  for (const m of maps) {
    w.setUint16(at, m.length); at += 2;
    for (const [from, to] of m) { w.setInt16(at, from); w.setInt16(at + 2, to); at += 4; }
  }
  return out;
}

/** Where hmtx keeps a glyph's advance width (the last long metric's, past them). */
export function advanceOffset(hhea: Uint8Array, g: number): number {
  return Math.min(g, view(hhea).getUint16(34) - 1) * 4;
}

/** Where hmtx keeps a glyph's left side bearing. */
export function lsbOffset(hhea: Uint8Array, g: number): number {
  const metrics = view(hhea).getUint16(34);
  return g < metrics ? g * 4 + 2 : metrics * 4 + (g - metrics) * 2;
}

/** glyf and loca with some glyphs replaced, their side bearings, the boxes of composites drawn with them, the box around all of them, and maxp's point counts (composites' with their parts'). */
export function writeGlyphs(tables: Map<string, Uint8Array>, out: Map<string, Uint8Array>, replaced: ReadonlyMap<number, { data: Uint8Array; lsb: number }>) {
  const maxp = tables.get("maxp")!, count = view(maxp).getUint16(4), hhea = tables.get("hhea")!;
  const datas = Array.from({ length: count }, (_, g) => replaced.get(g)?.data ?? glyphData(tables, g) ?? new Uint8Array(0));
  const loca = new Uint8Array((count + 1) * 4), glyf = new Uint8Array(datas.reduce((n, d) => n + d.length + (d.length & 1), 0));
  let at = 0;
  datas.forEach((d, g) => { view(loca).setUint32(g * 4, at); glyf.set(d, at); at += d.length + (d.length & 1); });
  view(loca).setUint32(count * 4, at);
  const head = tables.get("head")!.slice();
  view(head).setInt16(50, 1); // long loca
  const hmtx = tables.get("hmtx")!.slice();
  for (const [g, f] of replaced) view(hmtx).setInt16(lsbOffset(hhea, g), f.lsb);
  out.set("glyf", glyf); out.set("loca", loca); out.set("head", head); out.set("hmtx", hmtx);
  const drawn = new Map(tables).set("glyf", glyf).set("loca", loca).set("head", head);
  const composites = datas.flatMap((d, g) => {
    const o = d.length >= 10 && view(d).getInt16(0) < 0 ? outline(drawn, g) : null;
    return o ? [{ g, o }] : [];
  });
  // A composite's left edge moves with its part's, and its side bearing by as much: FreeType places a letter by the two.
  for (const { g, o } of composites) {
    if (replaced.has(g) || !o.points.length) continue;
    const xs = o.points.map((p) => p.x), ys = o.points.map((p) => p.y), v = view(glyphData(drawn, g)!);
    const box = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))];
    // A scaled part's box may be a unit off by rounding alone.
    if (box.every((n, k) => Math.abs(n - v.getInt16(2 + k * 2)) <= 1)) continue;
    const at = lsbOffset(hhea, g);
    view(hmtx).setInt16(at, view(hmtx).getInt16(at) + box[0]! - v.getInt16(2));
    box.forEach((n, k) => v.setInt16(2 + k * 2, n));
  }
  // Chrome paints a page in tiles and leaves a line out of every tile this box does not reach: one left from the font's
  // old letters cuts the tails of g and y off along a tile's edge.
  // It only grows, as a font whose weight moves may keep room in it for its heaviest letters.
  const around = view(head);
  for (let g = 0; g < count; g++) {
    const data = glyphData(drawn, g);
    if (!data || data.length < 10) continue;
    for (let k = 0; k < 4; k++) around.setInt16(36 + k * 2, Math[k < 2 ? "min" : "max"](around.getInt16(36 + k * 2), view(data).getInt16(2 + k * 2)));
  }
  if (view(maxp).getUint32(0) === 0x00010000) {
    const m = maxp.slice(), v = view(m);
    for (const f of replaced.values()) {
      const contours = view(f.data).getInt16(0);
      if (contours < 0) continue; // a composite: counted with its parts below
      const points = view(f.data).getUint16(10 + (contours - 1) * 2) + 1;
      v.setUint16(6, Math.max(v.getUint16(6), points)); v.setUint16(8, Math.max(v.getUint16(8), contours));
    }
    for (const { o } of composites) { v.setUint16(10, Math.max(v.getUint16(10), o.points.length)); v.setUint16(12, Math.max(v.getUint16(12), o.ends.length)); }
    out.set("maxp", m);
  }
}
