/**
 * Figures that all take the same room, so numbers line up in tables and price lists, for a font whose figures do not and
 * that brings no such figures itself. Each keeps its drawing and sits in the middle of the room, which is the zero's, or as
 * wide as the widest figure needs. The advance itself changes, as spreadsheets and most apps never ask for a feature.
 */
import { glyphMap } from "./cmap";
import { every, masters, moved, reach, type Drawn, type Own, type V } from "./everywhere";
import { aloneLookups, readGsub, substitutes, writeGsub } from "./gsub";
import { widenGvar, type Written } from "./gvar";
import { pairSubtables } from "./kern";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { letterOptions } from "./options";
import { glyphData, outline } from "./glyf";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple, pointCount, readSource } from "./transform";
import { readTuples } from "./variation";

const FIGURES = [..."0123456789"], PAIR = 2, GPOS_EXTENSION = 9;
/** How much of a figure's height another drawing of it has at least. */
const WHOLE = 0.8;
/** What stands beside figures in a column: pair spacing with these would move one line and not the next. */
const BESIDE = [" ", "\u{A0}", ..."0123456789.,:;'%+-/=()$", ..."–−×÷€£¥₺"];

const codeOf = (c: string) => c.codePointAt(0)!;
/** The figures' glyphs, or null when one is missing or two share one. */
function figuresOf(map: ReadonlyMap<number, number>): number[] | null {
  const gids = FIGURES.flatMap((c) => map.get(codeOf(c)) ?? []);
  return new Set(gids).size === FIGURES.length ? gids : null;
}

/** The figures' other drawings that a font puts in by itself, as handwriting does so that two alike differ; smaller ones, as in fractions, are left out. */
function othersOf(tables: Map<string, Uint8Array>, gids: readonly number[]): number[] {
  const gsub = tables.get("GSUB");
  if (!gsub) return [];
  const g = readGsub(gsub), alone = aloneLookups(g), tall = (gid: number) => { const ys = (outline(tables, gid)?.points ?? []).map((p) => p.y); return ys.length ? Math.max(...ys) - Math.min(...ys) : 0; };
  return [...new Set(gids.flatMap((f) => { const least = tall(f) * WHOLE; return [...substitutes(g, [f], alone)].filter((o) => !gids.includes(o) && tall(o) >= least); }))];
}

/** Whether the glyphs are as wide as each other everywhere: at the default, and in how much each variation widens them. */
function alike(tables: Map<string, Uint8Array>, gids: readonly number[]): boolean {
  const gvar = tables.get("gvar"), hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), first = hmtx.getUint16(advanceOffset(hhea, gids[0]!));
  if (gids.some((g) => hmtx.getUint16(advanceOffset(hhea, g)) !== first)) return false;
  if (!gvar) return true;
  const wider = new Map<string, number[]>();
  gids.forEach((g, i) => {
    const n = pointCount(readSource(glyphData(tables, g)));
    for (const { peak, start, end, points, dx } of readTuples(gvar, g, n + 4)) {
      const key = `${peak}|${start}|${end}`, by = wider.get(key) ?? gids.map(() => 0), move = (p: number) => dx[points ? points.indexOf(p) : p] ?? 0;
      by[i]! += move(n + 1) - move(n);
      wider.set(key, by);
    }
  });
  return [...wider.values()].every((by) => by.every((b) => Math.abs(b - by[0]!) < 1));
}

/** How a font can line its figures up: with its own (`tnum`), made here (`made`), or not at all as they already do or it lacks some. */
export function figureOffer(font: Uint8Array): "tnum" | "made" | null {
  const tables = readTables(font), cmap = tables.get("cmap"), gids = cmap && tables.has("glyf") ? figuresOf(glyphMap(cmap)) : null;
  if (!gids) return null;
  if (alike(tables, gids)) return null;
  return letterOptions(font).some((o) => o.tag === "tnum" && FIGURES.every((c) => o.chars.includes(codeOf(c)))) ? "tnum" : "made";
}

/** The composites drawn with any of `parts`, straight or through another; they keep their figures where they were. */
function drawnWith(tables: Map<string, Uint8Array>, parts: readonly number[]): number[] {
  const count = view(tables.get("maxp")!).getUint16(4), uses = new Map<number, number[]>();
  for (let g = 0; g < count; g++) {
    const data = glyphData(tables, g);
    if (!data?.length || view(data).getInt16(0) >= 0) continue;
    const v = view(data), found: number[] = [];
    for (let at = 10, flags = 0x20; flags & 0x20;) {
      flags = v.getUint16(at);
      found.push(v.getUint16(at + 2));
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 0x08 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
    }
    uses.set(g, found);
  }
  const reached = new Set(parts);
  for (let grew = true; grew;) {
    grew = false;
    for (const [g, found] of uses) if (!reached.has(g) && found.some((p) => reached.has(p))) { reached.add(g); grew = true; }
  }
  return [...reached].filter((g) => !parts.includes(g));
}

/** The room every figure gets, everywhere: the zero's, or more where another figure's ink would come nearer its neighbours than 40% of the space beside the zero. */
function roomFor(figures: readonly Own[]): V {
  const zero = figures[0]!, around = reach(zero.drawn), beside = every((l, r, w) => Math.max(0, (l + w - r) / 2) * 0.8, around.l, around.r, zero.advance);
  return figures.reduce((most, { drawn }) => { const { l, r } = reach(drawn); return every((m, a, b, s) => Math.max(m, b - a + s), most, l, r, beside); }, zero.advance);
}

/** `font` with its figures as wide as each other at every place its sliders reach; the same bytes when they are, or one is missing. */
export function evenFigures(font: Uint8Array): Uint8Array {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), usual = figuresOf(map);
  if (!usual) return font;
  const gids = [...usual, ...othersOf(tables, usual)];
  const wholes = drawnWith(tables, gids), { read, written } = masters(tables, [...gids, ...wholes]), figures = gids.map(read);
  if (figures.some((f) => !f?.drawn.length)) return font;
  const own = figures as Own[], room = roomFor(own);

  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), varied = new Map<number, readonly Written[]>(), wides = new Map<number, number>();
  const put = (gid: number, drawn: Drawn, advance: V) => {
    const w = written(drawn, advance);
    if (w.glyph.points.length) replaced.set(gid, { data: encodeSimple(w.glyph, true), lsb: Math.min(...w.glyph.points.map((p) => p.x)) });
    varied.set(gid, w.tuples);
    wides.set(gid, w.advance);
  };
  for (const g of wholes) { const f = read(g); if (f) put(g, f.drawn, f.advance); }
  own.forEach(({ drawn, advance }, i) => put(gids[i]!, moved(drawn, every((r, a) => (r - a) / 2, room, advance), null), room));

  const out = new Map(tables), hhea = tables.get("hhea")!.slice();
  writeGlyphs(tables, out, replaced);
  const hmtx = view(out.get("hmtx")!);
  for (const [g, wide] of wides) { hmtx.setUint16(advanceOffset(hhea, g), wide); view(hhea).setUint16(10, Math.max(view(hhea).getUint16(10), wide)); }
  out.set("hhea", hhea);
  if (tables.has("gvar")) out.set("gvar", widenGvar(tables.get("gvar")!, 0, new Map(), varied));
  // It holds the old advances' variations.
  out.delete("HVAR");
  const beside = [...new Set([...BESIDE.flatMap((c) => map.get(codeOf(c)) ?? []), ...gids])];
  if (tables.has("GPOS")) out.set("GPOS", unkerned(tables.get("GPOS")!, gids, beside));
  if (tables.has("kern")) out.set("kern", unkernedOld(tables.get("kern")!, new Set(gids), new Set(beside)));
  return writeFont(font, out);
}

/** GPOS with no room added between a figure and what stands beside it: a pair found in a lookup's first subtable is looked for no further there. */
function unkerned(gpos: Uint8Array, figures: readonly number[], beside: readonly number[]): Uint8Array {
  const g = readGsub(gpos, GPOS_EXTENSION);
  if (!g.lookups.some((l) => l.type === PAIR)) return gpos;
  const none = new Map(figures.map((f) => [f, new Map(beside.map((b) => [b, 0]))]));
  for (const b of beside) if (!none.has(b)) none.set(b, new Map(figures.map((f) => [f, 0])));
  const first = pairSubtables(none);
  return writeGsub({ ...g, lookups: g.lookups.map((l) => (l.type === PAIR && "at" in l ? { ...l, first } : l)) }, GPOS_EXTENSION);
}

/** The same for the kern table of older fonts (version 0, format 0: sorted pairs with their room). */
function unkernedOld(kern: Uint8Array, figures: ReadonlySet<number>, beside: ReadonlySet<number>): Uint8Array {
  const out = kern.slice(), v = view(out);
  if (v.getUint16(0) !== 0) return kern;
  for (let t = 0, at = 4; t < v.getUint16(2) && at + 14 <= out.length; t++) {
    if (v.getUint8(at + 4) === 0) {
      const count = v.getUint16(at + 6);
      for (let p = at + 14, i = 0; i < count && p + 6 <= out.length; i++, p += 6) {
        const a = v.getUint16(p), b = v.getUint16(p + 2);
        if ((figures.has(a) && beside.has(b)) || (figures.has(b) && beside.has(a))) v.setInt16(p + 4, 0);
      }
    }
    at += v.getUint16(at + 2) || out.length;
  }
  return out;
}
