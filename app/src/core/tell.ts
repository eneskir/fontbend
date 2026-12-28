/** What a made font says about itself, brought in line with how its letters came out. */
import { glyphMap } from "./cmap";
import { glyphData, outline } from "./glyf";
import { advanceOffset } from "./newaxes";
import { view } from "./sfnt";
import { MY_METRICS } from "./transform";

type Tables = Map<string, Uint8Array>;
const MORE = 0x20, WORDS = 1, SCALE = 8, XY_SCALE = 0x40, TWO_BY_TWO = 0x80;

/** The heights apps match sizes by, read off H and x: a font with height axes of its own keeps the old ones there. */
export function tellOwnHeights(tables: Tables, os2: Uint8Array, moved: readonly string[]): void {
  const v = view(os2), cmap = tables.get("cmap");
  if (!cmap || v.getUint16(0) < 2) return;
  const map = glyphMap(cmap);
  for (const [tag, letter, at] of [["YTLC", 0x78, 86], ["YTUC", 0x48, 88]] as const) {
    const g = moved.includes(tag) ? map.get(letter) : undefined, points = g === undefined ? [] : (outline(tables, g)?.points ?? []);
    if (points.length) v.setInt16(at, Math.round(points.reduce((top, p) => Math.max(top, p.y), 0)));
  }
}

/** The average width, which some apps guess a line's length by. */
export function tellAverage(tables: Tables): void {
  const os2 = tables.get("OS/2"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), maxp = tables.get("maxp");
  if (!os2 || !hhea || !hmtx || !maxp || view(os2).getUint16(0) < 3) return;
  const wide = view(hmtx), widths = Array.from({ length: view(maxp).getUint16(4) }, (_, g) => wide.getUint16(advanceOffset(hhea, g))).filter((w) => w > 0);
  const said = os2.slice();
  view(said).setInt16(2, widths.length ? Math.round(widths.reduce((a, b) => a + b, 0) / widths.length) : 0);
  tables.set("OS/2", said);
}

/** The text cursor leans with letters whose Slant is the font's own; a cursor drawn leaning stays. */
export function tellCaret(tables: Tables): void {
  const hhea = tables.get("hhea"), post = tables.get("post");
  if (!hhea || !post || view(hhea).getInt16(20)) return;
  const run = Math.round(1000 * Math.tan((-view(post).getInt32(4) / 0x10000) * (Math.PI / 180)));
  if (!run || Math.abs(run) > 0x7fff) return;
  const said = hhea.slice();
  view(said).setInt16(18, 1000);
  view(said).setInt16(20, run);
  tables.set("hhea", said);
}

/** A letter built of others no longer borrows a width that is not its own. */
export function ownWidths(tables: Tables): void {
  const glyf = tables.get("glyf"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), maxp = tables.get("maxp");
  if (!glyf || !hhea || !hmtx || !maxp) return;
  tables.set("glyf", glyf.slice());
  const width = (g: number) => view(hmtx).getUint16(advanceOffset(hhea, g));
  for (let g = 0; g < view(maxp).getUint16(4); g++) {
    const data = glyphData(tables, g);
    if (!data || data.length < 14 || view(data).getInt16(0) >= 0) continue;
    const v = view(data);
    for (let i = 10, flags = MORE; flags & MORE && i + 4 <= data.length; ) {
      flags = v.getUint16(i);
      if (flags & MY_METRICS && width(g) !== width(v.getUint16(i + 2))) v.setUint16(i, flags & ~MY_METRICS);
      i += 4 + (flags & WORDS ? 4 : 2) + (flags & SCALE ? 2 : flags & XY_SCALE ? 4 : flags & TWO_BY_TWO ? 8 : 0);
    }
  }
}
