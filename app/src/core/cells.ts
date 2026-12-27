/** A font whose letters were all drawn to one width stands in columns: the signs added to it, its space and what it says of itself go along. */
import { glyphMap } from "./cmap";
import type { Drawing, Drawings } from "./draw";
import { advanceOffset } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { readOutline } from "./svg";

const LETTERS = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"];
/** How much of its width a sign may fill. */
const FULL = 0.96;

/** The width all letters and figures in `own` have; null where one is missing or they differ. */
export function cellOf(own: Drawings): number | null {
  const cell = own.n?.advance;
  return cell && LETTERS.every((c) => own[c]?.advance === cell) ? cell : null;
}

/** Where an x goes for a letter whose ink runs over `xs` to stand in the middle of a width of `cell`, made narrower where it is wider. */
export function intoCell(xs: readonly number[], advance: number, cell: number): (x: number) => number {
  const l = Math.min(...xs), r = Math.max(...xs), k = Math.min(1, cell * FULL / (r - l));
  const by = k < 1 ? (cell - (r - l) * k) / 2 - l * k : Math.min(cell - r, Math.max(-l, (cell - advance) / 2));
  return (x) => Math.round(x * k + by);
}

/** `drawing` in the middle of a width of `cell`. */
function fitted(drawing: Drawing, cell: number): Drawing {
  const xs = readOutline(drawing.d, 1000)?.points.map((p) => p.x) ?? [];
  if (!xs.length) return { ...drawing, advance: cell };
  const to = intoCell(xs, drawing.advance, cell);
  return { d: drawing.d.replace(/(-?[0-9.]+) (-?[0-9.]+)/g, (_, x: string, y: string) => `${to(Number(x))} ${y}`), advance: cell };
}

/** `drawings` with all but the user's `own` at the width of theirs. */
export const inCells = (drawings: Drawings, own: Drawings, cell: number): Drawings =>
  Object.fromEntries(Object.entries(drawings).map(([c, d]) => [c, own[c] ? d : fitted(d, cell)]));

/** `font` with a space as wide as its letters, saying that all its letters are `cell` wide. */
export function withCells(font: Uint8Array, cell: number): Uint8Array {
  const tables = readTables(font), out = new Map(tables), hhea = tables.get("hhea")!, hmtx = tables.get("hmtx")!.slice(), space = glyphMap(tables.get("cmap")!).get(0x20);
  if (space !== undefined) view(hmtx).setUint16(advanceOffset(hhea, space), cell);
  out.set("hmtx", hmtx);
  sayCells(out, cell);
  return writeFont(font, out);
}

/** What programs read to know a font for columns: its post table and the PANOSE of a text font (9: every letter as wide). */
export function sayCells(out: Map<string, Uint8Array>, cell: number): void {
  const post = out.get("post")?.slice(), os2 = out.get("OS/2")?.slice();
  if (post) { view(post).setUint32(12, 1); out.set("post", post); }
  if (os2) { view(os2).setInt16(2, cell); if (os2[32]! <= 2) { os2[32] = 2; os2[35] = 9; } out.set("OS/2", os2); }
}
