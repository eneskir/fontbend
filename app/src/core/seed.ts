/**
 * A static TrueType font (one drawing, no axes, as a font editor exports a single master) made a
 * variable font with no axes yet: an empty fvar and gvar, and GDEF with an empty variation store
 * where GPOS needs one to vary. Every outline, metric and layout value stays as drawn; the axes
 * come after (core/synth), the same way as for a font that has its own.
 */
import { readTables, view, writeFont } from "./sfnt";

/** Whether the font has no axes of its own. */
export function isStatic(tables: ReadonlyMap<string, Uint8Array>): boolean {
  return !tables.has("fvar") && !tables.has("gvar");
}

export function seedVariable(font: Uint8Array): Uint8Array {
  const tables = readTables(font);
  if (!isStatic(tables)) return font;
  const glyphs = view(tables.get("maxp")!).getUint16(4);
  tables.set("fvar", emptyFvar());
  tables.set("gvar", emptyGvar(glyphs));
  // Left over from a variable font cut to one instance badly, they would name axes it lacks.
  for (const tag of ["avar", "cvar", "HVAR", "VVAR", "MVAR"]) tables.delete(tag);
  if (tables.has("GDEF") || tables.has("GPOS")) addStore(tables);
  return writeFont(font, tables);
}

function emptyFvar(): Uint8Array {
  const out = new Uint8Array(16), v = view(out);
  v.setUint16(0, 1); v.setUint16(4, 16); v.setUint16(6, 2); v.setUint16(10, 20); v.setUint16(14, 4);
  return out;
}

/** Short offsets, all equal: no glyph has variations. */
function emptyGvar(glyphs: number): Uint8Array {
  const end = 20 + (glyphs + 1) * 2, at = end + (end & 2);
  const out = new Uint8Array(at), v = view(out);
  v.setUint16(0, 1); v.setUint32(8, at); v.setUint16(12, glyphs); v.setUint32(16, at);
  return out;
}

/** How a font's pairs move with its axes: where each region of the axes starts, peaks and ends, and rows of how far a value moves in each. */
export type Moves = { readonly regions: readonly (readonly (readonly [start: number, peak: number, end: number])[])[]; readonly rows: readonly (readonly number[])[] };

/** An ItemVariationStore for a font of that many axes; without `moves` it has no regions or items. */
function variationStore(axes: number, moves: Moves | null): Uint8Array {
  const { regions, rows } = moves ?? { regions: [], rows: [] }, list = rows.length ? 12 : 8, data = list + 4 + regions.length * axes * 6;
  const out = new Uint8Array(data + (rows.length ? 6 + regions.length * 2 * (1 + rows.length) : 0)), v = view(out);
  v.setUint16(0, 1); v.setUint32(2, list);
  v.setUint16(list, axes); v.setUint16(list + 2, regions.length);
  regions.flat(2).forEach((n, i) => v.setInt16(list + 4 + i * 2, n));
  if (rows.length) {
    v.setUint16(6, 1); v.setUint32(8, data);
    [rows.length, regions.length, regions.length, ...regions.keys(), ...rows.flat()].forEach((n, i) => v.setUint16(data + i * 2, n & 0xffff));
  }
  return out;
}

/** Gives a variable font GDEF's variation store if it has none: Serifs and Softness need it to move its pairs (core/synth). `moves`: how its pairs move already. */
export function addStore(tables: Map<string, Uint8Array>, moves: Moves | null = null): void {
  const fvar = tables.get("fvar");
  if (fvar) tables.set("GDEF", withStore(tables.get("GDEF") ?? null, variationStore(view(fvar).getUint16(8), moves)));
}

/**
 * GDEF 1.3 with `store` after its data, unless it has one. An older header is lengthened to 18 bytes, its
 * subtables moved by as much; a missing GDEF is a header with no subtables.
 */
function withStore(gdef: Uint8Array | null, store: Uint8Array): Uint8Array {
  const g = gdef ? view(gdef) : null;
  const minor = g ? g.getUint16(2) : 3;
  if (g && (g.getUint16(0) !== 1 || minor > 3)) throw new Error("seedVariable: unknown GDEF version");
  if (g && minor === 3 && g.getUint32(14) !== 0) return gdef!;
  const head = !gdef ? 0 : minor >= 3 ? 18 : minor === 2 ? 14 : 12;
  const body = gdef ? gdef.subarray(head) : new Uint8Array(0);
  const shift = 18 - head, at = 18 + body.length + (body.length & 1);
  const out = new Uint8Array(at + store.length), v = view(out);
  v.setUint16(0, 1); v.setUint16(2, 3);
  const offsets = minor >= 2 ? 5 : 4;
  for (let k = 0; k < offsets; k++) {
    const o = g ? g.getUint16(4 + k * 2) : 0;
    if (o && o + shift > 0xffff) throw new Error("seedVariable: GDEF too big to lengthen");
    v.setUint16(4 + k * 2, o ? o + shift : 0);
  }
  out.set(body, 18);
  v.setUint32(14, at);
  out.set(store, at);
  return out;
}
