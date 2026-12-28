import { glyphMap } from "./cmap";
import { glyphData } from "./glyf";
import { advances } from "./otf";
import { view, writeFont } from "./sfnt";

export type Os2Facts = {
  readonly em: number; readonly widths: readonly number[]; readonly weight: number; readonly width?: number | undefined; readonly fsType?: number | undefined; readonly bold: boolean; readonly italic: boolean;
  readonly ascent: number; readonly descent: number; readonly gap: number;
  /** The box all ink lies in: left, foot, right, top. */
  readonly box: readonly [number, number, number, number];
  readonly codes: readonly number[]; readonly xHeight: number; readonly capHeight: number;
};

/** An OS/2 table with what Windows and design programs ask of a font, for one that brings none. */
export function plainOs2({ em, widths, weight, width = 5, fsType = 0, bold, italic, ascent, descent, gap, box, codes, xHeight, capHeight }: Os2Facts): Uint8Array {
  const out = new Uint8Array(96), w = view(out), wide = widths.filter((x) => x > 0), k = em / 1000, r = Math.round;
  w.setUint16(0, 4); w.setInt16(2, r(wide.reduce((s, x) => s + x, 0) / Math.max(1, wide.length))); w.setUint16(4, Math.max(1, Math.min(1000, r(weight)))); w.setUint16(6, Number.isInteger(width) && width >= 1 && width <= 9 ? width : 5); w.setUint16(8, fsType);
  [650, 600, 0, 75, 650, 600, 0, 350, 50, 250].forEach((v, i) => w.setInt16(10 + i * 2, r(v * k)));
  w.setUint32(42, 1);
  for (let i = 0; i < 4; i++) w.setUint8(58 + i, "NONE".charCodeAt(i));
  const [first, last] = codes.reduce(([a, b], c) => [Math.min(a, c), Math.max(b, c)], [0xffff, 0]);
  w.setUint16(62, 0x80 | (bold || italic ? 0 : 0x40) | (bold ? 0x20 : 0) | (italic ? 1 : 0)); w.setUint16(64, first!); w.setUint16(66, Math.min(0xffff, last!));
  w.setInt16(68, ascent); w.setInt16(70, descent); w.setInt16(72, gap); w.setUint16(74, Math.max(0, ascent, box[3])); w.setUint16(76, Math.max(0, -descent, -box[1]));
  w.setUint32(78, 1); w.setInt16(86, r(xHeight)); w.setInt16(88, r(capHeight));
  w.setUint16(92, 0x20); w.setUint16(94, 1);
  return out;
}

/** `font` with an OS/2 table made of what its other tables say, for one without, as some for the Mac are; the same bytes otherwise. */
export function withOs2(font: Uint8Array, tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  if (tables.has("OS/2")) return font;
  const head = view(tables.get("head")!), hhea = view(tables.get("hhea")!), all = new Map(tables), map = glyphMap(tables.get("cmap")!), style = head.getUint16(44);
  const topOf = (c: string) => { const g = map.get(c.codePointAt(0)!), data = g === undefined ? null : glyphData(all, g); return data && data.length >= 10 ? view(data).getInt16(8) : 0; };
  const bold = (style & 1) !== 0;
  return writeFont(font, all.set("OS/2", plainOs2({
    em: head.getUint16(18), widths: advances(all), weight: bold ? 700 : 400, bold, italic: (style & 2) !== 0,
    ascent: hhea.getInt16(4), descent: hhea.getInt16(6), gap: hhea.getInt16(8), box: [36, 38, 40, 42].map((at) => head.getInt16(at)) as [number, number, number, number],
    codes: [...map.keys()], xHeight: topOf("x"), capHeight: topOf("H"),
  })));
}
