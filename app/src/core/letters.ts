/**
 * A font's letters as it draws them at any point of its design space, in thousandths of an em: what the Draw view
 * shows beside a letter, and what it takes apart when the user changes one (core/shapes).
 */
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import { segments } from "./glyf";
import { EMPTY, readGsub, swappedAt } from "./gsub";
import { joined, joins } from "./ligatures";
import { advanceOffset } from "./newaxes";
import { united, type Contours } from "./planar";
import { readTables, view } from "./sfnt";
import { kernRows } from "./ufo";
import { normalizer, outlineAt, scalar } from "./variation";

/** The clean edge of a letter's ink, the ink on its left, and its advance. */
export type Letter = { readonly ink: Contours; readonly advance: number };
/** A character, or a few the font joins into one glyph (core/ligatures), at axis values (user units, by tag); null for one the font lacks or that can't be read. */
export type Letters = (char: string, values: Readonly<Record<string, number>>) => Letter | null;

/** The room a font's own pair spacing adds between two characters, in thousandths of an em. */
export type Pairs = (a: string, b: string) => number;
/** Read once the first pair is asked for. */
export function pairsOf(font: Uint8Array): Pairs {
  let ready: { map: ReturnType<typeof glyphMap>; rows: ReturnType<typeof kernRows>; k: number } | null = null;
  return (a, b) => {
    if (!ready) {
      const tables = readTables(font), cmap = tables.get("cmap"), head = tables.get("head"), maxp = tables.get("maxp");
      ready = { map: cmap ? glyphMap(cmap) : new Map(), rows: kernRows(tables.get("GPOS"), maxp ? view(maxp).getUint16(4) : 0), k: head ? 1000 / view(head).getUint16(18) : 1 };
    }
    const left = ready.map.get([...a].at(-1)?.codePointAt(0) ?? 0), right = ready.map.get(b.codePointAt(0) ?? 0);
    return left === undefined || right === undefined ? 0 : (ready.rows.get(left)?.[right] ?? 0) * ready.k;
  };
}

/** `clean`: overlapping parts joined into one edge; left as they are they come much faster, for measuring only. */
export function lettersOf(font: Uint8Array, clean = true): Letters {
  const tables = readTables(font), gvar = tables.get("gvar"), cmap = tables.get("cmap"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), head = tables.get("head");
  if (!cmap || !hhea || !hmtx || !head || !tables.has("glyf")) return () => null;
  const map = glyphMap(cmap), coordsAt = tables.has("fvar") ? normalizer(tables) : () => [], k = 1000 / view(head).getUint16(18);
  const read = new Map<number, ReturnType<typeof flatten>>(), gsub = tables.get("GSUB"), subs = gsub ? readGsub(gsub) : EMPTY;
  const glyphOf = (key: string): number | undefined => {
    if (!joins(key)) return map.get(key.codePointAt(0)!);
    const parts = [...key].map((c) => map.get(c.codePointAt(0)!));
    const one = parts.every((p) => p !== undefined) ? joined(subs, parts) : [];
    return one.length === 1 ? one[0] : undefined;
  };
  return (char, values) => {
    const plain = glyphOf(char), coords = coordsAt(values);
    if (plain === undefined) return null;
    const g = swappedAt(subs, plain, coords);
    if (!read.has(g)) read.set(g, flatten(tables, gvar ?? null, g));
    const flat = read.get(g);
    if (!flat) return null;
    const glyph = outlineAt(flat.glyph, flat.tuples, coords), n = glyph.points.length;
    // After its points a letter has two more: where it starts and where the next one does.
    const moved = (at: number) => flat.tuples.reduce((sum, t) => sum + scalar(t, coords) * t.dx[n + at]!, 0);
    const from = moved(0), advance = view(hmtx).getUint16(advanceOffset(hhea, g)) + moved(1) - from;
    const parts = segments({ ends: glyph.ends, points: glyph.points.map((p) => ({ ...p, x: (p.x - from) * k, y: p.y * k })) }), ink = clean ? united(parts) : parts;
    return ink && { ink, advance: advance * k };
  };
}
