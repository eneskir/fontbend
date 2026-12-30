/**
 * What a font for code has and a text font does not: signs that join (core/signs), a zero told from an O by a slash or a
 * dot, and the lines, blocks and marks a terminal draws with (core/terminal). A joined sign takes no more room than its
 * characters did: all but the last become blanks as wide as they were, and the last draws the whole over them, so columns
 * stay in line and the cursor still stops at each character.
 */
import { covered } from "./alike";
import { glyphMap } from "./cmap";
import { writeCmap } from "./draw";
import { every, masters, reach, type Drawn, type Own, type V } from "./everywhere";
import { outline } from "./glyf";
import { glyphNames } from "./glyphNames";
import { addLookup, coverage, EMPTY, filterJoins, readGsub, writeGsub, writeSingles, type Gsub, type Lookup } from "./gsub";
import { widenGvar, type Written } from "./gvar";
import { moreGlyphs } from "./moreGlyphs";
import { advanceOffset, fvarTags, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { DRAWN_FROM, joined, SIGNS } from "./signs";
import { TERMINAL_CODES, terminalGlyph } from "./terminal";
import { encodeSimple } from "./transform";

export type Zero = "slash" | "dot";
/** `signs`: the texts of core/signs that join, in place of any the font joins itself; null leaves the font's as they are. */
export type Coding = { readonly signs: readonly string[] | null; readonly zero: Zero | null; readonly terminal: boolean };

/** "7ffffffff.slash.term": the signs as a number in hex, a bit for each in the order of core/signs, "-" for the font's own; then the zero; then the terminal's drawings. */
export const codingText = ({ signs, zero, terminal }: Coding): string =>
  `${signs ? SIGNS.reduce((n, s, i) => (signs.includes(s.text) ? n | (1n << BigInt(i)) : n), 0n).toString(16) : "-"}${zero ? `.${zero}` : ""}${terminal ? ".term" : ""}`;

/** What `text` says, or null when it says nothing Fontbend writes. */
export function readCoding(text: string): Coding | null {
  const m = /^(-|[0-9a-f]{1,16})(?:\.(slash|dot))?(\.term)?$/.exec(text);
  if (!m) return null;
  const bits = m[1] === "-" ? null : BigInt(`0x${m[1]}`);
  const coding = { signs: bits === null ? null : SIGNS.filter((_, i) => (bits >> BigInt(i)) & 1n).map((s) => s.text), zero: (m[2] as Zero | undefined) ?? null, terminal: !!m[3] };
  return text !== "-" && codingText(coding) === text ? coding : null;
}

/** The characters a font for code gets beside its own. */
export const codingChars = (coding: Coding | null): string => (coding?.terminal ? String.fromCodePoint(...TERMINAL_CODES) : "");

const tablesOf = (font: Uint8Array) => { const tables = readTables(font); return { tables, map: glyphMap(tables.get("cmap")!) }; };
const codeOf = (c: string) => c.codePointAt(0)!;

/** What a font can be given for code: null unless its letters are all as wide, or an axis makes them so. `zero`: its zero is told from an O by nothing yet. `lacks`: how many of the terminal's drawings it has none of. */
export function codingOffers(font: Uint8Array): { readonly zero: boolean; readonly lacks: number } | null {
  const { tables, map } = tablesOf(font), hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), fvar = tables.get("fvar");
  const widths = new Set([..."iWm.=>-"].flatMap((c) => { const g = map.get(codeOf(c)); return g === undefined ? [] : [hmtx.getUint16(advanceOffset(hhea, g))]; }));
  if (!(widths.size === 1 && map.has(codeOf("i")) && map.has(codeOf("W"))) && !(fvar && fvarTags(fvar).includes("MONO"))) return null;
  const zero = map.get(codeOf("0")), drawn = zero === undefined ? null : outline(tables, zero), own = tables.has("GSUB") && readGsub(tables.get("GSUB")!).features.some((f) => f.tag === "zero");
  return { zero: drawn?.ends.length === 2 && !own, lacks: TERMINAL_CODES.filter((c) => !map.has(c)).length };
}

/** `font` with what `coding` asks for. */
export function codingFont(font: Uint8Array, coding: Coding): Uint8Array {
  const { tables, map } = tablesOf(font), gvar = tables.get("gvar"), names = glyphNames(tables);
  const gidOf = (c: string) => map.get(codeOf(c));
  const fallback = coding.terminal && gidOf("=") === undefined && gidOf("-") === undefined ? "iW" : "";
  const { read, same, written } = masters(tables, [...`${DRAWN_FROM}0${fallback}`].flatMap((c) => gidOf(c) ?? []));
  const known = new Map<string, Own | null>();
  const own = (c: string): Own | null => {
    if (!known.has(c)) { const g = gidOf(c); known.set(c, g === undefined ? null : read(g)); }
    return known.get(c)!;
  };

  const count = view(tables.get("maxp")!).getUint16(4), cmap = new Map(map);
  const list: { readonly name: string; readonly drawn: Drawn; readonly advance: V }[] = [];
  const add = (name: string, drawn: Drawn, advance: V) => list.push({ name, drawn, advance }) + count - 1;

  // Signs that join: a blank for each character that gives way, and the whole in place of the last.
  const blanks = new Map<string, number>(), signs: { readonly text: string; readonly gid: number }[] = [];
  for (const text of coding.signs ?? []) {
    const drawn = joined(text, own), last = [...text].at(-1)!;
    if (!drawn) continue;
    for (const c of [...text].slice(0, -1)) if (!blanks.has(c)) blanks.set(c, add(`${names[gidOf(c)!]!}.blank`, [], own(c)!.advance));
    signs.push({ text, gid: add(`${names[gidOf(last)!]!}.join${signs.length + 1}`, drawn, own(last)!.advance) });
  }
  if (coding.terminal) {
    const hhea = view(tables.get("hhea")!), gap = hhea.getInt16(8) / 2, bar = own("-"), about = bar?.drawn.length ? reach(bar.drawn) : null, wide = own("=")?.advance ?? bar?.advance ?? own("i")?.advance ?? own("W")?.advance;
    if (wide) {
      const cell = { wide, foot: same(hhea.getInt16(6) - gap), top: same(hhea.getInt16(4) + gap), thick: about ? every((t, b) => t - b, about.t, about.b) : every((w) => w * 0.12, wide) };
      for (const code of TERMINAL_CODES) {
        const drawn = cmap.has(code) ? null : terminalGlyph(code, cell, own);
        if (drawn) cmap.set(code, add(`uni${code.toString(16).toUpperCase().padStart(4, "0")}`, drawn, wide));
      }
    }
  }
  const zero = coding.zero && gidOf("0") !== undefined ? marked(own, coding.zero) : null;
  if (!list.length && !zero && !coding.signs) return font;

  const { grown, out } = moreGlyphs(tables, list.map((g) => g.name)), replaced = new Map<number, { data: Uint8Array; lsb: number }>(), varied = new Map<number, readonly Written[]>();
  const wides = new Map<number, number>();
  const put = (gid: number, drawn: Drawn, advance: V) => {
    const w = written(drawn, advance), xs = w.glyph.points.map((p) => p.x);
    if (xs.length) replaced.set(gid, { data: encodeSimple(w.glyph, true), lsb: Math.min(...xs) });
    varied.set(gid, w.tuples);
    wides.set(gid, w.advance);
  };
  list.forEach((g, i) => put(count + i, g.drawn, g.advance));
  if (zero) put(gidOf("0")!, zero.drawn, zero.advance);
  writeGlyphs(grown, out, replaced);
  const hmtx = view(out.get("hmtx")!), hhea = view(out.get("hhea")!);
  for (const [g, wide] of wides) { hmtx.setUint16(advanceOffset(out.get("hhea")!, g), wide); hhea.setUint16(10, Math.max(hhea.getUint16(10), wide)); }
  if (gvar) out.set("gvar", widenGvar(gvar, 0, new Map(), varied, count + list.length));
  out.delete("HVAR");
  if (cmap.size > map.size) { out.set("cmap", writeCmap(tables.get("cmap")!, cmap)); const os2 = tables.get("OS/2"); if (os2 && os2.length >= 78) out.set("OS/2", covering(os2, cmap, view(tables.get("hhea")!))); }
  if (coding.signs) out.set("GSUB", writeGsub(joining(tables.has("GSUB") ? readGsub(tables.get("GSUB")!) : EMPTY, signs, blanks, (c) => gidOf(c)!, map)));
  return writeFont(font, out);
}

/** The zero with a slash or a dot in its counter, from the font's own slash and full stop; null when it has a mark already. */
function marked(own: (c: string) => Own | null, zero: Zero): Own | null {
  const o = own("0"), mark = own(zero === "slash" ? "/" : ".");
  if (o?.drawn.length !== 2 || !mark?.drawn.length) return null;
  const [a, b] = o.drawn.map((c) => reach([c])) as [ReturnType<typeof reach>, ReturnType<typeof reach>], counter = a.l[0]! > b.l[0]! ? a : b, now = reach(mark.drawn);
  // Sized to the counter, which a heavy weight leaves little of.
  const size = every((l, r, b, t, ml, mr, mb, mt) => (zero === "slash" ? Math.min(((t - b) * 0.62) / (mt - mb), ((r - l) * 0.9) / (mr - ml)) : Math.min(1, ((r - l) * 0.6) / (mr - ml))), counter.l, counter.r, counter.b, counter.t, now.l, now.r, now.b, now.t);
  const placed = (lo: V, hi: V, mlo: V, mhi: V) => (v: V) => every((p, l, h, ml, mh, s) => (l + h) / 2 + (p - (ml + mh) / 2) * s, v, lo, hi, mlo, mhi, size);
  const x = placed(counter.l, counter.r, now.l, now.r), y = placed(counter.b, counter.t, now.b, now.t);
  return { advance: o.advance, drawn: [...o.drawn, ...mark.drawn.map((c) => c.map((p) => ({ on: p.on, x: x(p.x), y: y(p.y) })))] };
}

const CHAINED = 6, SINGLE = 1;
/** Features a font joins signs in by itself. */
const JOINING = new Set(["calt", "liga", "clig"]);

/** `g` with the rule that joins `signs`, and without the font's own. */
function joining(g: Gsub, signs: readonly { readonly text: string; readonly gid: number }[], blanks: ReadonlyMap<string, number>, gid: (c: string) => number, map: ReadonlyMap<number, number>): Gsub {
  const marks = new Set([...map].flatMap(([c, to]) => (c > 0x20 && c < 0x7f && !/[\p{L}\p{N}]/u.test(String.fromCodePoint(c)) ? [to] : []))), v = view(g.bytes);
  const lookups = [...g.lookups], shared = new Set(g.features.filter((f) => !JOINING.has(f.tag)).flatMap((f) => f.lookups));
  const code = new Map<number, number[]>();
  for (const i of new Set(g.features.filter((f) => JOINING.has(f.tag)).flatMap((f) => f.lookups))) {
    const l = g.lookups[i]!;
    if (!first(v, l).some((x) => marks.has(x))) continue;
    const kept = l.type === 4 ? filterJoins(v, l, (parts) => !parts.every((id) => marks.has(id))) : null;
    if (!kept) code.set(i, []);
    else if (kept !== l && shared.has(i)) code.set(i, [lookups.push(kept) - 1]);
    else lookups[i] = kept;
  }
  const rest: Gsub = { ...g, lookups, features: g.features.map((f) => JOINING.has(f.tag) ? { ...f, lookups: f.lookups.flatMap((i) => code.get(i) ?? [i]) } : f) };
  if (!signs.length) return rest;

  // The swaps the rule calls: characters into blanks, and the last ones into the joined signs, as few lookups as the signs that end alike need.
  const base = rest.lookups.length, swaps: [number, number][][] = [[...blanks].map(([c, to]) => [gid(c), to])], call = new Map<string, number>();
  for (const { text, gid: to } of signs) {
    const last = gid([...text].at(-1)!);
    let k = swaps.findIndex((s, i) => i > 0 && !s.some(([from]) => from === last));
    if (k < 0) k = swaps.push([]) - 1;
    swaps[k]!.push([last, to]);
    call.set(text, base + k);
  }
  const single = (swap: [number, number][]): Lookup => ({ type: SINGLE, flag: 0, markSet: null, data: [writeSingles(swap)] });

  // A sign not picked stays as typed whole, also where a picked one is part of it: <=> is no ≤ and a >.
  const left = SIGNS.map((s) => s.text).filter((x) => [...x].every((c) => map.has(codeOf(c))) && signs.some((s) => x.includes(s.text)) && !signs.some((s) => s.text === x));
  const byLength = [...signs.map((s) => s.text), ...left].sort((a, b) => b.length - a.length), rules: Uint8Array[] = [];
  /** The most times `c` comes in a row at the start of a sign. */
  const run = (c: string) => Math.max(0, ...signs.map(({ text }) => [...text].findIndex((x, i) => x !== c || i === text.length)).map((n, i) => (n < 0 ? signs[i]!.text.length : n)));
  // A longer row of one character, as a line of hyphens under a heading, stays as typed.
  for (const c of new Set(signs.map((s) => s.text[0]!))) {
    const n = run(c), g1 = [gid(c)];
    rules.push(chained([g1], [g1], [], []), chained([], [g1], Array.from({ length: n }, () => g1), []));
  }
  for (const text of byLength) {
    const input = [...text].map((c) => [gid(c)]), last = input.at(-1)!, to = call.get(text);
    if (to === undefined) { rules.push(chained([], input, [], [])); continue; }
    // So does a sign with its last character once more, unless that is a longer sign, which came first.
    rules.push(chained([], input, [last], []), chained([], input, [], input.map((_, i) => [i, i < input.length - 1 ? base : to])));
  }
  return addLookup({ ...rest, lookups: [...rest.lookups, ...swaps.map(single)] }, "calt", { type: CHAINED, flag: 0, markSet: null, data: rules });
}

/** A chained rule on glyph sets (format 3): what comes before (the nearest first), the glyphs it takes, what follows, and which lookup changes which of them. */
function chained(before: readonly (readonly number[])[], input: readonly (readonly number[])[], after: readonly (readonly number[])[], calls: readonly (readonly [at: number, lookup: number])[]): Uint8Array {
  const sets = [before, input, after], head = 2 + sets.reduce((n, s) => n + 2 + s.length * 2, 0) + 2 + calls.length * 4, out: number[] = [], covers: number[] = [];
  const u16 = (n: number) => { if (n < 0 || n > 0xffff) throw new RangeError(`${n} does not fit 16 bits`); out.push(n >> 8, n & 0xff); };
  u16(3);
  for (const s of sets) { u16(s.length); for (const glyphs of s) { u16(head + covers.length); covers.push(...covered(glyphs)); } }
  u16(calls.length);
  for (const [at, lookup] of calls) { u16(at); u16(lookup); }
  return Uint8Array.from([...out, ...covers]);
}

/** The glyphs a lookup starts at. */
function first(v: DataView, l: Lookup): number[] {
  if (!("at" in l)) return [];
  return l.at.flatMap((at) => {
    const u16 = (k: number) => v.getUint16(at + k), third = (l.type === 5 || l.type === 6) && u16(0) === 3;
    return coverage(v, at + (!third ? u16(2) : l.type === 5 ? u16(6) : u16(4 + u16(2) * 2 + 2)));
  });
}

/** OS/2 for the characters added: the last one, their blocks, and room for drawings as tall as the line, which Windows cuts off past these. */
function covering(os2: Uint8Array, cmap: ReadonlyMap<number, number>, hhea: DataView): Uint8Array {
  const o = os2.slice(), v = view(o), gap = hhea.getInt16(8) / 2;
  v.setUint16(66, [...cmap.keys()].reduce((a, b) => (b <= 0xffff ? Math.max(a, b) : a), 0));
  v.setUint16(74, Math.max(v.getUint16(74), Math.ceil(hhea.getInt16(4) + gap))); v.setUint16(76, Math.max(v.getUint16(76), Math.ceil(gap - hhea.getInt16(6))));
  // Arrows, box drawing, blocks, shapes, dingbats, private use, Braille.
  for (const bit of [37, 43, 44, 45, 47, 60, 82]) { const at = 42 + (bit >> 5) * 4; v.setUint32(at, (v.getUint32(at) | (1 << (bit & 31))) >>> 0); }
  return o;
}
