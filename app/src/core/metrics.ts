/**
 * Where a font's letters reach at any point of its design space: the tops of x and H, the top of d
 * and the foot of p, read from those letters' own outlines (core/variation), so an x-height axis or
 * a heavier weight moves the lines as the letters move.
 */
import { HEIGHT_AXES, reach, type Axis } from "./axis";
import { readTables, view } from "./sfnt";
import { stepFor } from "./sliders";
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

const HEIGHT_OF = { YTUC: "capHeight", YTLC: "xHeight", YTAS: "ascender", YTDE: "descender" } as const;

/** The same heights with those of `axes` Fontbend draws, which give a height in percent of the font's own (core/heights): known before the font is drawn. */
export const withDrawn = (heights: (values: Readonly<Record<string, number>>) => Heights, axes: readonly Axis[]) => {
  const drawn = HEIGHT_AXES.filter((a) => axes.some((b) => b.tag === a.tag && b.synthetic));
  // A line that is dragged asks for one design again and again, where only what is drawn differs.
  let last = "", own!: Heights;
  return (values: Readonly<Record<string, number>>): Heights => {
    const design = Object.entries(values).filter(([tag]) => !drawn.some((a) => a.tag === tag)).join();
    if (design !== last || !own) { last = design; own = heights(values); }
    return { ...own, ...Object.fromEntries(drawn.map(({ tag, default: whole }) => [HEIGHT_OF[tag], own[HEIGHT_OF[tag]] === null ? null : own[HEIGHT_OF[tag]]! * ((values[tag] ?? whole) / whole)])) };
  };
};

/** The value of `axis`, on its slider's steps and in its reach, that brings the height `key` nearest to `to`; null where it doesn't move it. */
export function valueFor(heights: (values: Readonly<Record<string, number>>) => Heights, values: Readonly<Record<string, number>>, axis: Axis, key: Exclude<keyof Heights, "em">, to: number): number | null {
  const step = stepFor(axis), at = (n: number) => heights({ ...values, [axis.tag]: n * step })[key], r = reach(axis);
  let low = Math.ceil(r.min / step - 1e-9), high = Math.floor(r.max / step + 1e-9);
  const first = at(low), last = at(high);
  if (first === null || last === null || first === last) return null;
  const up = Math.sign(last - first);
  while (high - low > 1) {
    const middle = Math.round((low + high) / 2);
    if ((at(middle)! - to) * up < 0) low = middle; else high = middle;
  }
  return Number(((Math.abs(at(low)! - to) < Math.abs(at(high)! - to) ? low : high) * step).toFixed(6)) + 0;
}
