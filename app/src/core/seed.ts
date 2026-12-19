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
  const gdef = tables.get("GDEF");
  if (gdef || tables.has("GPOS")) tables.set("GDEF", withEmptyStore(gdef ?? null));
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

/** An ItemVariationStore with no axes, regions or items. */
function emptyStore(): Uint8Array {
  const out = new Uint8Array(12), v = view(out);
  v.setUint16(0, 1); v.setUint32(2, 8);
  return out;
}

/**
 * GDEF 1.3 with an empty store after its data. An older header is lengthened to 18 bytes, its
 * subtables moved by as much; a missing GDEF is a header with no subtables.
 */
export function withEmptyStore(gdef: Uint8Array | null): Uint8Array {
  const g = gdef ? view(gdef) : null;
  const minor = g ? g.getUint16(2) : 3;
  if (g && (g.getUint16(0) !== 1 || minor > 3)) throw new Error("seedVariable: unknown GDEF version");
  if (g && minor === 3 && g.getUint32(14) !== 0) return gdef!;
  const head = !gdef ? 0 : minor >= 3 ? 18 : minor === 2 ? 14 : 12;
  const body = gdef ? gdef.subarray(head) : new Uint8Array(0);
  const shift = 18 - head, at = 18 + body.length + (body.length & 1);
  const store = emptyStore();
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
