/**
 * Pair spacing: the user's own kerning, the room between two characters made wider or narrower. It is
 * written for every form the font may draw a character in (its alternates and language forms, from GSUB)
 * as one more pair positioning lookup in GPOS's kern feature, after the font's own, so it adds to
 * the font's kerning for that pair; a language system without a kern feature gets one. A value has no
 * variations, so the pair moves by the same amount at every axis value.
 */
import { glyphMap } from "./cmap";
import { featureAlternates, readGsub, substitutes, writeGsub, type Feature, type Gsub, type LangSys, type Script } from "./gsub";
import { withEmptyStore } from "./seed";
import { readTables, view, writeFont } from "./sfnt";

/** Two characters → the room added between them, in thousandths of an em (negative: closer). */
export type Kerns = Readonly<Record<string, number>>;

export const KERN_RANGE = { min: -300, max: 300 } as const;

const GPOS_EXTENSION = 9, PAIR = 2, X_ADVANCE = 4;

/** The two characters of a pair, or null when `pair` is not two characters that are neither spaces nor controls. */
export function pairChars(pair: string): [string, string] | null {
  const chars = [...pair];
  return chars.length === 2 && chars.every((c) => /^[^\p{Z}\p{C}]$|^[\u{E000}-\u{F8FF}]$/u.test(c)) ? [chars[0]!, chars[1]!] : null;
}

const hex = (c: string) => c.codePointAt(0)!.toString(16);

/** "41-56.-60,54-6f.-40": each pair's code points (hex) and its room, in code order; "" for none. */
export const kernText = (kerns: Kerns): string =>
  Object.keys(kerns).filter((p) => kerns[p] !== 0).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((p) => { const [a, b] = pairChars(p)!; return `${hex(a)}-${hex(b)}.${kerns[p]}`; }).join(",");

/** The pairs in `text`, or null when any part is not two characters with a whole room inside KERN_RANGE. */
export function readKerns(text: string): Kerns | null {
  if (!text) return {};
  const out: Record<string, number> = {};
  for (const part of text.split(",")) {
    const m = /^([0-9a-f]{1,6})-([0-9a-f]{1,6})\.(-?\d{1,3})$/.exec(part);
    if (!m) return null;
    const [a, b] = [m[1]!, m[2]!].map((h) => parseInt(h, 16));
    if (a! > 0x10ffff || b! > 0x10ffff) return null;
    const pair = String.fromCodePoint(a!, b!), room = Number(m[3]);
    if (!pairChars(pair) || room === 0 || room < KERN_RANGE.min || room > KERN_RANGE.max || pair in out) return null;
    out[pair] = room;
  }
  return out;
}

/** A PairPos format 1 subtable moving the first glyph's advance by `room` units for each pair. */
export function pairSubtable(pairs: ReadonlyMap<number, ReadonlyMap<number, number>>): Uint8Array {
  const firsts = [...pairs.keys()].sort((a, b) => a - b);
  const parts: number[] = [];
  const u16 = (n: number) => parts.push((n >> 8) & 0xff, n & 0xff);
  const sets = firsts.map((g) => [...pairs.get(g)!].sort((a, b) => a[0] - b[0]));
  const setsSize = sets.reduce((n, s) => n + 2 + s.length * 4, 0);
  const coverageAt = 10 + firsts.length * 2 + setsSize;
  u16(1); u16(coverageAt); u16(X_ADVANCE); u16(0); u16(firsts.length);
  let at = 10 + firsts.length * 2;
  for (const s of sets) { u16(at); at += 2 + s.length * 4; }
  for (const s of sets) {
    u16(s.length);
    for (const [second, room] of s) { u16(second); u16(room & 0xffff); }
  }
  u16(1); u16(firsts.length);
  for (const g of firsts) u16(g);
  if (parts.length > 0xffff) throw new RangeError("kernLetters: too many pairs for one subtable");
  return Uint8Array.from(parts);
}

/** An empty GPOS, for a font without one: no scripts, features or lookups yet. */
export const EMPTY: Gsub = { bytes: new Uint8Array(0), minor: 0, variations: 0, scripts: [], features: [], lookups: [] };

/** `font` with the pairs in `kerns` moved; pairs with a character the font lacks are left out. */
export function kernLetters(font: Uint8Array, kerns: Kerns): Uint8Array {
  const tables = readTables(font);
  const cmap = tables.get("cmap"), head = tables.get("head");
  if (!cmap || !head) throw new Error("kernLetters: no cmap or head table");
  const em = view(head).getUint16(18), map = glyphMap(cmap), gsub = tables.get("GSUB");
  const forms = (c: string): number[] => {
    const gid = map.get(c.codePointAt(0)!);
    return !gid ? [] : gsub ? [...substitutes(readGsub(gsub), [gid])] : [gid];
  };
  const pairs = new Map<number, Map<number, number>>();
  for (const [pair, room] of Object.entries(kerns)) {
    const [a, b] = pairChars(pair) ?? [];
    const units = Math.round((room * em) / 1000);
    if (!a || !b || !units) continue;
    const seconds = forms(b);
    for (const first of forms(a)) for (const second of seconds) pairs.set(first, (pairs.get(first) ?? new Map()).set(second, units));
  }
  if (!pairs.size) return font;

  const old = tables.get("GPOS");
  const g = old ? readGsub(old, GPOS_EXTENSION) : EMPTY;
  const kernFeatures = g.features.flatMap((f, i) => (f.tag === "kern" ? [i] : []));
  // A kern feature that feature variations swap at some axis values would lose the lookup there.
  if (g.variations && featureAlternates(view(g.bytes), g.variations).some((a) => kernFeatures.includes(a.feature))) {
    throw new Error("kernLetters: the font's kerning changes with its axes");
  }
  const lookup = g.lookups.length;
  const features: Feature[] = g.features.map((f) => (f.tag === "kern" ? { ...f, lookups: [...f.lookups, lookup] } : f));
  // One new kern feature for the language systems that have none.
  const fresh = features.length;
  let used = false;
  const withKern = (sys: LangSys): LangSys => {
    if (sys.features.some((f) => kernFeatures.includes(f))) return sys;
    used = true;
    return { ...sys, features: [...sys.features, fresh] };
  };
  let scripts: Script[] = g.scripts.map((s) => ({ ...s, base: s.base && withKern(s.base), langs: s.langs.map((l) => ({ ...l, sys: withKern(l.sys) })) }));
  if (!scripts.length) {
    scripts = ["DFLT", "latn"].map((tag) => ({ tag, base: { required: 0xffff, features: [fresh] }, langs: [] }));
    used = true;
  }
  if (used) features.push({ tag: "kern", lookups: [lookup], params: null });
  const gpos = writeGsub({ ...g, scripts, features, lookups: [...g.lookups, { type: PAIR, flag: 0, markSet: null, data: [pairSubtable(pairs)] }] }, GPOS_EXTENSION);
  const out = new Map(tables);
  out.set("GPOS", gpos);
  // A variable font needs GDEF's variation store for Serifs and Softness to move the pairs (core/synth).
  if (tables.has("fvar")) out.set("GDEF", withEmptyStore(tables.get("GDEF") ?? null));
  return writeFont(font, out);
}
