/**
 * Where a font's letters reach at any point of its design space: the tops of x and H, the top of d
 * and the foot of p, read from those letters' own outlines (core/variation), so an x-height axis or
 * a heavier weight moves the lines as the letters move.
 */
import { readTables, view } from "./sfnt";
import { variableGlyph } from "./variation";
import type { Glyph } from "./glyf";

/** Heights in font units above the baseline (the descender is below zero); null where the font lacks that letter. */
export type Heights = { readonly em: number; readonly xHeight: number | null; readonly capHeight: number | null; readonly ascender: number | null; readonly descender: number | null };

const top = (g: Glyph) => (g.points.length ? Math.max(...g.points.map((p) => p.y)) : null);
const foot = (g: Glyph) => (g.points.length ? Math.min(...g.points.map((p) => p.y)) : null);

/** The heights of a variable font as a function of its axis values (user units, by tag); null when it has no head table or no fvar. */
export function heightsOf(font: Uint8Array): ((values: Readonly<Record<string, number>>) => Heights) | null {
  const head = readTables(font).get("head");
  if (!head) return null;
  const em = view(head).getUint16(18);
  const x = variableGlyph(font, 0x78), H = variableGlyph(font, 0x48), d = variableGlyph(font, 0x64), p = variableGlyph(font, 0x70);
  if (!x && !H && !d && !p) return null;
  return (values) => ({
    em,
    xHeight: x && top(x(values)),
    capHeight: H && top(H(values)),
    ascender: d && top(d(values)),
    descender: p && foot(p(values)),
  });
}
