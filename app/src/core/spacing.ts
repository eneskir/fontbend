/**
 * Letter spacing and line height written into a made font, so they hold in any app, as the preview
 * shows them with CSS letter-spacing and line-height. Spacing goes on each glyph's advance, after
 * it, as letter-spacing adds it; marks, which sit on the letter before them, keep theirs. Line
 * height is the font's ascender plus descender with no line gap, the change split evenly above and
 * below, so every platform reads the same height: hhea (macOS), OS/2's typo values with
 * USE_TYPO_METRICS (Windows' newer text engines), and the win values, which only grow, as they
 * also mark where Windows clips the letters.
 */
import { glyphMap } from "./cmap";
import { outline } from "./glyf";
import { advanceOffset, lsbOffset } from "./newaxes";
import { view } from "./sfnt";

/** Spacing in thousandths of an em; line height in hundredths of one (140 = 1.4 em). */
export const TRACKING = { min: -100, max: 300 } as const;
export const LEADING = { min: 80, max: 300 } as const;

/** The line height the font gives itself, in hundredths of an em, as browsers read it on macOS (hhea). */
export function fontLeading(tables: ReadonlyMap<string, Uint8Array>): number | null {
  const hhea = tables.get("hhea"), head = tables.get("head");
  if (!hhea || !head) return null;
  const h = view(hhea), upm = view(head).getUint16(18);
  return Math.round(((h.getInt16(4) - h.getInt16(6) + h.getInt16(8)) / upm) * 100);
}

/** Glyphs GDEF classes as marks (class 3). */
function marks(gdef: Uint8Array | undefined): Set<number> {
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

/** hmtx and hhea with `tracking` (thousandths of an em) added to every advance but marks' and empty ones'. */
function track(tables: Map<string, Uint8Array>, tracking: number, upm: number): void {
  const hhea = tables.get("hhea")!.slice(), hmtx = tables.get("hmtx")!;
  const count = view(tables.get("maxp")!).getUint16(4);
  const add = Math.round((tracking / 1000) * upm);
  const skip = marks(tables.get("GDEF"));
  // Every glyph gets its own advance: a shared last one would move marks at the end with the rest.
  const out = new Uint8Array(count * 4), w = view(out), old = view(hmtx);
  let widest = 0;
  for (let g = 0; g < count; g++) {
    const advance = old.getUint16(advanceOffset(hhea, g));
    const next = advance === 0 || skip.has(g) ? advance : Math.max(0, advance + add);
    w.setUint16(g * 4, next);
    w.setInt16(g * 4 + 2, old.getInt16(lsbOffset(hhea, g)));
    widest = Math.max(widest, next);
  }
  const h = view(hhea);
  h.setUint16(10, widest);
  h.setInt16(14, Math.min(h.getInt16(14), h.getInt16(14) + add));
  h.setUint16(34, count);
  tables.set("hhea", hhea);
  tables.set("hmtx", out);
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
  const total = ascender - descender + gap + extra, cap = level ? capTop(tables) : null;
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

/** The tables changed for spacing and line height; `leading` null keeps the font's own. `level`: lines as tall on every system, with capitals in their middle. */
export function applySpacing(tables: Map<string, Uint8Array>, tracking: number, leading: number | null, level = false): void {
  const upm = view(tables.get("head")!).getUint16(18);
  if (tracking) track(tables, tracking, upm);
  const height = leading ?? (level ? fontLeading(tables) : null);
  if (height !== null) lead(tables, height, upm, level);
}
