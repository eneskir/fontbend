/**
 * Letter spacing, word spacing and line height written into a made font, so they hold in any app, as the preview
 * shows them with CSS letter-spacing, word-spacing and line-height. Letter spacing goes on each glyph's advance, after
 * it, as letter-spacing adds it; marks, which sit on the letter before them, keep theirs. Word spacing goes on
 * the space alone, and on the one that keeps two words together. Line
 * height is the font's ascender plus descender with no line gap, the change split evenly above and
 * below, so every platform reads the same height: hhea (macOS), OS/2's typo values with
 * USE_TYPO_METRICS (Windows' newer text engines), and the win values, which only grow, as they
 * also mark where Windows clips the letters.
 */
import { glyphMap } from "./cmap";
import { glyphData, outline } from "./glyf";
import { aloneLookups, readGsub, substitutes } from "./gsub";
import { widenGvar, type Written } from "./gvar";
import { advanceOffset, fvarTags, lsbOffset } from "./newaxes";
import { view } from "./sfnt";
import { pointCount, readSource } from "./transform";
import { axisRanges, readTuples, scalar, type Tuple } from "./variation";

/** Spacing in thousandths of an em; line height in hundredths of one (140 = 1.4 em). */
export const TRACKING = { min: -100, max: 300 } as const;
export const LEADING = { min: 80, max: 300 } as const;
/** Added to the font's own space, which is about 250 wide: at the least words nearly touch, at the most the space is three times as wide. 0 stands on its ruler where it does on letter spacing's. */
export const WORD_SPACING = { min: -150, max: 450 } as const;

/** The axis that brings every letter to one width: at 0 each has its own, at 1 all are alike. */
export const ONE_WIDTH = "MONO";
/** How much of the word spacing holds at a place on that axis: where every letter has one width, the space has it too. */
export const wordShare = (place: number): number => Math.min(1, Math.max(0, 1 - place));

/**
 * Whether text in the font stands in columns: its letters are all as wide as its space, which then keeps its width.
 * A font with the axis above stands in them only at that axis's end, which `wordShare` looks after.
 */
export function inColumns(tables: ReadonlyMap<string, Uint8Array>): boolean {
  const cmap = tables.get("cmap"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), fvar = tables.get("fvar");
  if (!cmap || !hhea || !hmtx || (fvar && fvarTags(fvar).includes(ONE_WIDTH))) return false;
  const map = glyphMap(cmap), wide = (g: number) => view(hmtx).getUint16(advanceOffset(hhea, g)), space = map.get(0x20);
  const signs = Array.from({ length: 0x7e - 0x20 }, (_, i) => map.get(0x21 + i)).filter((g) => g !== undefined);
  return space !== undefined && signs.length > 1 && signs.every((g) => wide(g) === wide(space));
}

/** The line height the font gives itself, in hundredths of an em, as browsers read it on macOS (hhea). */
export function fontLeading(tables: ReadonlyMap<string, Uint8Array>): number | null {
  const hhea = tables.get("hhea"), head = tables.get("head");
  if (!hhea || !head) return null;
  const h = view(hhea), upm = view(head).getUint16(18);
  return Math.round(((h.getInt16(4) - h.getInt16(6) + h.getInt16(8)) / upm) * 100);
}

/** Glyphs GDEF classes as marks (class 3). */
export function marks(gdef: Uint8Array | undefined): Set<number> {
  const out = new Set<number>();
  if (!gdef) return out;
  const v = view(gdef), at = v.getUint16(4);
  if (!at) return out;
  if (v.getUint16(at) === 1) {
    const start = v.getUint16(at + 2), count = v.getUint16(at + 4);
    for (let i = 0; i < count; i++) if (v.getUint16(at + 6 + i * 2) === 3) out.add(start + i);
  } else {
    const count = v.getUint16(at + 2);
    for (let i = 0; i < count; i++) {
      const r = at + 4 + i * 6;
      if (v.getUint16(r + 4) === 3) for (let g = v.getUint16(r); g <= v.getUint16(r + 2); g++) out.add(g);
    }
  }
  return out;
}

/** hmtx and hhea with every advance as `next` gives it, held at 0 or more. */
function widen(tables: Map<string, Uint8Array>, next: (g: number, advance: number) => number): void {
  const hhea = tables.get("hhea")!.slice(), hmtx = tables.get("hmtx")!;
  const count = view(tables.get("maxp")!).getUint16(4);
  // Every glyph gets its own advance: a shared last one would move marks at the end with the rest.
  const out = new Uint8Array(count * 4), w = view(out), old = view(hmtx);
  let widest = 0;
  for (let g = 0; g < count; g++) {
    const advance = Math.max(0, next(g, old.getUint16(advanceOffset(hhea, g))));
    w.setUint16(g * 4, advance);
    w.setInt16(g * 4 + 2, old.getInt16(lsbOffset(hhea, g)));
    widest = Math.max(widest, advance);
  }
  const h = view(hhea);
  h.setUint16(10, widest);
  h.setUint16(34, count);
  tables.set("hhea", hhea);
  tables.set("hmtx", out);
  // The widths in whole pixels at small sizes, which old Windows apps read first, were made for the old advances.
  tables.delete("hdmx");
}

/** `tracking` (thousandths of an em) added to every advance but marks' and empty ones'. */
function track(tables: Map<string, Uint8Array>, tracking: number, upm: number): void {
  const add = Math.round((tracking / 1000) * upm), skip = marks(tables.get("GDEF"));
  widen(tables, (g, advance) => (advance === 0 || skip.has(g) ? advance : advance + add));
  // widen gave the table a copy of its own.
  const h = view(tables.get("hhea")!);
  h.setInt16(14, Math.min(h.getInt16(14), h.getInt16(14) + add));
}

/** The glyphs of the space and of the one that keeps two words together, with those the font puts in their place by itself, as a space for figures of one width. */
function spacesOf(tables: ReadonlyMap<string, Uint8Array>): Set<number> {
  const map = glyphMap(tables.get("cmap")!), own = new Set([0x20, 0xa0].flatMap((c) => map.get(c) ?? [])), gsub = tables.get("GSUB");
  if (!gsub) return own;
  try {
    const g = readGsub(gsub);
    return substitutes(g, own, aloneLookups(g));
  } catch {
    return own; // a table Fontbend cannot read
  }
}

/** How much a variation adds to a glyph's advance: its deltas for the two places beside the drawing, numbered after its `n` points. */
const adds = ({ points, dx }: Tuple, n: number): number => {
  const move = (p: number) => dx[points ? points.indexOf(p) : p] ?? 0;
  return move(n + 1) - move(n);
};

/** The least a glyph `advance` wide gets anywhere its variations reach: each is straight between the ends and peaks of the others, so it is at one of them. */
function narrowest(advance: number, tuples: readonly Tuple[], n: number): number {
  const by = tuples.map((t) => adds(t, n));
  if (by.every((d) => d >= 0)) return advance;
  const axes = tuples[0]!.peak.map((_, k) => [...new Set([0, ...tuples.flatMap((t) => [t.peak[k]!, t.start?.[k] ?? 0, t.end?.[k] ?? 0])])]);
  let least = advance;
  const walk = (at: readonly number[]): void => {
    const stops = axes[at.length];
    if (stops) stops.forEach((x) => walk([...at, x]));
    else least = Math.min(least, tuples.reduce((w, t, i) => w + scalar(t, at) * by[i]!, advance));
  };
  walk([]);
  return least;
}

/**
 * `words` (thousandths of an em) added to the spaces, which never get narrower than nothing, wherever the font's sliders
 * stand. A font that keeps the slider that brings its letters to one width loses the addition on the way there.
 */
function spaceWords(tables: Map<string, Uint8Array>, words: number, upm: number): void {
  const hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), gvar = tables.get("gvar"), ranges = axisRanges(tables), k = ranges.findIndex((a) => a.tag === ONE_WIDTH), mono = ranges[k];
  const wide = new Map<number, number>(), varied = new Map<number, readonly Written[]>();
  for (const g of spacesOf(tables)) {
    const advance = hmtx.getUint16(advanceOffset(hhea, g));
    const n = pointCount(readSource(glyphData(tables, g))), tuples = gvar && ranges.length ? readTuples(gvar, g, n + 4) : [];
    const asked = Math.round((words / 1000) * upm), add = asked < 0 ? Math.max(asked, Math.min(0, -Math.floor(narrowest(advance, tuples, n)))) : asked;
    const at = (place: number) => Math.round(add * wordShare(place)), here = mono ? at(mono.def) : add;
    wide.set(g, advance + here);
    if (!mono) continue;
    varied.set(g, ([[-1, mono.min], [1, mono.max]] as const).flatMap(([side, place]) => {
      const by = at(place) - here;
      return by ? [{ peak: ranges.map((_, i) => (i === k ? side * 0x4000 : 0)), start: null, end: null, points: null, dx: Array.from({ length: n + 4 }, (_, p) => (p === n + 1 ? by : 0)), dy: new Array<number>(n + 4).fill(0) }] : [];
    }));
  }
  widen(tables, (g, advance) => wide.get(g) ?? advance);
  if (!gvar || !varied.size) return;
  tables.set("gvar", widenGvar(gvar, 0, varied));
  // It holds the variations of the spaces as they were.
  tables.delete("HVAR");
}

/** The top of a capital H; null in a font without one. */
export function capTop(tables: Map<string, Uint8Array>): number | null {
  const cmap = tables.get("cmap"), H = cmap && glyphMap(cmap).get(0x48), points = H === undefined || !tables.has("glyf") ? [] : outline(tables, H)?.points ?? [];
  return points.length ? Math.max(...points.map((p) => p.y)) : null;
}

/** hhea and OS/2 giving lines `leading` hundredths of an em, the change split above and below; `level`: capitals in the middle of the line. */
function lead(tables: Map<string, Uint8Array>, leading: number, upm: number, level: boolean): void {
  const hhea = tables.get("hhea")!.slice(), os2 = tables.get("OS/2")!.slice();
  const h = view(hhea), o = view(os2);
  const ascender = h.getInt16(4), descender = h.getInt16(6), gap = h.getInt16(8);
  const extra = Math.round((leading / 100) * upm) - (ascender - descender + gap);
  const total = ascender - descender + gap + extra, told = os2.length >= 90 && o.getUint16(0) >= 2 ? o.getInt16(88) : 0;
  // A font cut to a few letters may lack the H.
  const cap = level ? capTop(tables) ?? (told > 0 ? told : null) : null;
  const above = cap === null ? ascender + Math.round((gap + extra) / 2) : Math.round((total + cap) / 2);
  const below = above - total;
  h.setInt16(4, above);
  h.setInt16(6, below);
  h.setInt16(8, 0);
  o.setInt16(68, above);
  o.setInt16(70, below);
  o.setInt16(72, 0);
  o.setUint16(74, Math.max(o.getUint16(74), above));
  o.setUint16(76, Math.max(o.getUint16(76), -below));
  // USE_TYPO_METRICS, defined from OS/2 version 4, which has the same fields as 2 and 3.
  if (o.getUint16(0) >= 2) { o.setUint16(0, Math.max(4, o.getUint16(0))); o.setUint16(62, o.getUint16(62) | 0x80); }
  tables.set("hhea", hhea);
  tables.set("OS/2", os2);
}

/** The tables changed for spacing and line height; `leading` null keeps the font's own. `level`: lines as tall on every system, with capitals in their middle. `words`: added to the spaces. */
export function applySpacing(tables: Map<string, Uint8Array>, tracking: number, leading: number | null, level = false, words = 0): void {
  const upm = view(tables.get("head")!).getUint16(18);
  if (tracking) track(tables, tracking, upm);
  if (words) spaceWords(tables, words, upm);
  const height = leading ?? (level ? fontLeading(tables) : null);
  if (height !== null) lead(tables, height, upm, level);
}
