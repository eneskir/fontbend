/**
 * The GSUB table: its scripts, language systems, features and lookups, read as lists, and written
 * again with language systems, features and lookups added. The old table is kept whole at the
 * back of the new one: every old lookup becomes a small Extension lookup that points into it,
 * so old subtables are never rewritten and their lookup indices stay. Features are written
 * sorted by tag, as OpenType requires, so the indices that point to them are renumbered.
 */
import { tagAt, view } from "./sfnt";

export type LangSys = { readonly required: number; readonly features: readonly number[] };
export type Script = { readonly tag: string; readonly base: LangSys | null; readonly langs: readonly { readonly tag: string; readonly sys: LangSys }[] };
export type Feature = { readonly tag: string; readonly lookups: readonly number[]; readonly params: Uint8Array | null };
/** A lookup; `at` holds its subtables' offsets in the table (through any Extension), `data` the bytes of a new one's. */
export type Lookup = { readonly type: number; readonly flag: number; readonly markSet: number | null } & ({ readonly at: readonly number[]; readonly first?: readonly Uint8Array[] } | { readonly data: readonly Uint8Array[] });
export type Gsub = { readonly bytes: Uint8Array; readonly minor: number; readonly variations: number; readonly scripts: readonly Script[]; readonly features: readonly Feature[]; readonly lookups: readonly Lookup[] };

const SINGLE = 1, ALTERNATE = 3, CONTEXT_SUB = 5, EXTENSION = 7, USE_MARK_FILTERING_SET = 0x10;

function fail(why: string): never {
  throw new Error(`GSUB: ${why}`);
}

/** Size of a feature's parameters, which only some features have; null when the format is unknown. */
function paramsSize(tag: string, v: DataView, at: number): number | null {
  if (tag === "size") return 10;
  if (/^ss\d\d$/.test(tag)) return 4;
  if (/^cv\d\d$/.test(tag)) return 14 + 3 * v.getUint16(at + 12);
  return null;
}

/** `extension`: the Extension lookup type, 7 in GSUB and 9 in GPOS, whose tables are read and written the same way. */
export function readGsub(bytes: Uint8Array, extension = EXTENSION): Gsub {
  const v = view(bytes), u16 = (at: number) => v.getUint16(at);
  const minor = u16(2), scriptList = u16(4), featureList = u16(6), lookupList = u16(8);
  const variations = minor >= 1 ? v.getUint32(10) : 0;
  const langSys = (at: number): LangSys => ({ required: u16(at + 2), features: Array.from({ length: u16(at + 4) }, (_, i) => u16(at + 6 + i * 2)) });
  const scripts = Array.from({ length: scriptList ? u16(scriptList) : 0 }, (_, i) => {
    const rec = scriptList + 2 + i * 6, at = scriptList + u16(rec + 4);
    return {
      tag: tagAt(bytes, rec),
      base: u16(at) ? langSys(at + u16(at)) : null,
      langs: Array.from({ length: u16(at + 2) }, (_, k) => ({ tag: tagAt(bytes, at + 4 + k * 6), sys: langSys(at + u16(at + 4 + k * 6 + 4)) })),
    };
  });
  const features = Array.from({ length: featureList ? u16(featureList) : 0 }, (_, i) => {
    const rec = featureList + 2 + i * 6, tag = tagAt(bytes, rec), at = featureList + u16(rec + 4);
    let params: Uint8Array | null = null;
    if (u16(at)) {
      const size = paramsSize(tag, v, at + u16(at));
      if (size === null) throw new Error(`feature ${tag} has parameters of an unknown format`);
      params = bytes.slice(at + u16(at), at + u16(at) + size);
    }
    return { tag, params, lookups: Array.from({ length: u16(at + 2) }, (_, k) => u16(at + 4 + k * 2)) };
  });
  const lookups = Array.from({ length: lookupList ? u16(lookupList) : 0 }, (_, i): Lookup => {
    const at = lookupList + u16(lookupList + 2 + i * 2);
    let type = u16(at);
    const flag = u16(at + 2), count = u16(at + 4);
    const subs = Array.from({ length: count }, (_, k) => at + u16(at + 6 + k * 2));
    const markSet = flag & USE_MARK_FILTERING_SET ? u16(at + 6 + count * 2) : null;
    if (type === extension) {
      type = count ? u16(subs[0]! + 2) : 0;
      return { type, flag, markSet, at: subs.map((s) => s + v.getUint32(s + 4)) };
    }
    return { type, flag, markSet, at: subs };
  });
  return { bytes, minor, variations, scripts, features, lookups };
}

/** The glyphs of the Coverage table at `at`, in its order. */
export function coverage(v: DataView, at: number): number[] {
  const format = v.getUint16(at), n = v.getUint16(at + 2), out: number[] = [];
  if (format === 1) for (let i = 0; i < n; i++) out.push(v.getUint16(at + 4 + i * 2));
  else if (format === 2) for (let i = 0; i < n; i++) {
    const r = at + 4 + i * 6;
    for (let g = v.getUint16(r); g <= v.getUint16(r + 2); g++) out.push(g);
  }
  return out;
}

/** What the single substitution subtable at `at` turns `gid`, the `k`th glyph of its coverage, into. */
export function singleTarget(v: DataView, at: number, gid: number, k: number): number {
  return v.getUint16(at) === 1 ? (gid + v.getInt16(at + 4)) & 0xffff : v.getUint16(at + 6 + k * 2);
}

/** Features an app turns on by itself; the ones that join letters are not among them. */
const ALONE = new Set(["ccmp", "locl", "rvrn", "rclt", "calt"]);

/** The lookups that run without being asked for, and those they call. */
export function aloneLookups(g: Gsub): Set<number> {
  const v = view(g.bytes), out = new Set(g.features.filter((f) => ALONE.has(f.tag)).flatMap((f) => f.lookups));
  for (const i of out) { const l = g.lookups[i]; if (l && (l.type === CONTEXT_SUB || l.type === CONTEXT_SUB + 1)) for (const k of called(v, l)) out.add(k); }
  return out;
}

/** `from` and the glyphs single and alternate substitutions turn them into, in any feature or context, or only in the lookups `among`. */
export function substitutes(g: Gsub, from: Iterable<number>, among?: ReadonlySet<number>): Set<number> {
  const v = view(g.bytes), out = new Set(from), pairs: [number, number][] = [];
  for (const [i, l] of g.lookups.entries()) {
    if (!("at" in l) || (l.type !== SINGLE && l.type !== ALTERNATE) || among?.has(i) === false) continue;
    for (const at of l.at) {
      coverage(v, at + v.getUint16(at + 2)).forEach((gid, k) => {
        if (l.type === ALTERNATE) {
          const set = at + v.getUint16(at + 6 + k * 2);
          for (let j = 0; j < v.getUint16(set); j++) pairs.push([gid, v.getUint16(set + 2 + j * 2)]);
        } else pairs.push([gid, singleTarget(v, at, gid, k)]);
      });
    }
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const [a, b] of pairs) {
      if (out.has(a) && !out.has(b)) {
        out.add(b);
        grew = true;
      }
    }
  }
  return out;
}

/** The lookups the subtables of a contextual or chained contextual lookup call, in any rule. */
export const called = (v: DataView, lookup: Lookup): number[] => calledAt(v, lookup).map((at) => v.getUint16(at));

/** Where in the table those are written. */
function calledAt(v: DataView, lookup: Lookup): number[] {
  if (!("at" in lookup)) return [];
  const out: number[] = [], u16 = (at: number) => v.getUint16(at);
  const records = (at: number, count: number) => { for (let k = 0; k < count; k++) out.push(at + k * 4 + 2); };
  // A rule: [backtrack count, glyphs,] input count, input glyphs after the first, [lookahead count, glyphs,] then its records.
  const rule = (at: number) => {
    if (lookup.type === CONTEXT_SUB) return records(at + 4 + (u16(at) - 1) * 2, u16(at + 2));
    let p = at + 2 + u16(at) * 2;
    p += 2 + (u16(p) - 1) * 2;
    p += 2 + u16(p) * 2;
    records(p + 2, u16(p));
  };
  const sets = (at: number, list: number) => {
    for (let k = 0; k < u16(at + list); k++) {
      const set = u16(at + list + 2 + k * 2);
      if (set) for (let r = 0; r < u16(at + set); r++) rule(at + set + u16(at + set + 2 + r * 2));
    }
  };
  for (const at of lookup.at) {
    const format = u16(at);
    if (format === 1) sets(at, 4);
    else if (format === 2) sets(at, lookup.type === CONTEXT_SUB ? 6 : 10);
    else if (format === 3 && lookup.type === CONTEXT_SUB) records(at + 6 + u16(at + 2) * 2, u16(at + 4));
    else if (format === 3) {
      let p = at + 4 + u16(at + 2) * 2;
      p += 2 + u16(p) * 2;
      p += 2 + u16(p) * 2;
      records(p + 2, u16(p));
    }
  }
  return out;
}

/** Where the alternates of feature variations name their lookups. */
function alternatesAt(v: DataView, at: number): number[] {
  const out: number[] = [];
  for (let r = 0; at && r < v.getUint32(at + 4); r++) {
    const fts = at + v.getUint32(at + 8 + r * 8 + 4);
    for (let k = 0; k < v.getUint16(fts + 4); k++) {
      const ft = fts + v.getUint32(fts + 6 + k * 6 + 2);
      for (let j = 0; j < v.getUint16(ft + 2); j++) out.push(ft + 4 + j * 2);
    }
  }
  return out;
}

/** The features that feature variations swap, each with the lookups of one alternate. */
export function featureAlternates(v: DataView, at: number): { feature: number; lookups: number[] }[] {
  if (!at) return [];
  const out: { feature: number; lookups: number[] }[] = [];
  for (let r = 0; r < v.getUint32(at + 4); r++) {
    const fts = at + v.getUint32(at + 8 + r * 8 + 4);
    for (let k = 0; k < v.getUint16(fts + 4); k++) {
      const ft = fts + v.getUint32(fts + 6 + k * 6 + 2);
      out.push({ feature: v.getUint16(fts + 6 + k * 6), lookups: Array.from({ length: v.getUint16(ft + 2) }, (_, j) => v.getUint16(ft + 4 + j * 2)) });
    }
  }
  return out;
}

/** An empty GSUB or GPOS, for a font without one: no scripts, features or lookups yet. */
export const EMPTY: Gsub = { bytes: new Uint8Array(0), minor: 0, variations: 0, scripts: [], features: [], lookups: [] };

/** `g` with room for a lookup at `index`: each one from there on moves up, wherever the table names it. */
function opened(g: Gsub, index: number): Gsub {
  const bytes = g.bytes.slice(), v = view(bytes), up = (l: number) => (l >= index ? l + 1 : l);
  const named = new Set([...g.lookups.flatMap((l) => (l.type === CONTEXT_SUB || l.type === CONTEXT_SUB + 1 ? calledAt(v, l) : [])), ...alternatesAt(v, g.variations)]);
  for (const at of named) v.setUint16(at, up(v.getUint16(at)));
  return { ...g, bytes, features: g.features.map((f) => ({ ...f, lookups: f.lookups.map(up) })) };
}

/** `font` with `lookup` in its `tag` features, in every language system, and a feature for those without one. `index`: its turn among the lookups; the last when left out. */
export function addLookup(font: Gsub, tag: string, lookup: Lookup, index = font.lookups.length): Gsub {
  const g = index < font.lookups.length ? opened(font, index) : font;
  const own = g.features.flatMap((f, i) => (f.tag === tag ? [i] : []));
  // A feature that feature variations swap at some axis values would lose the lookup there.
  if (g.variations && featureAlternates(view(g.bytes), g.variations).some((a) => own.includes(a.feature))) fail(`the font's ${tag} changes with its axes`);
  const fresh = g.features.length;
  const features: Feature[] = g.features.map((f) => (f.tag === tag ? { ...f, lookups: [...f.lookups, index].sort((a, b) => a - b) } : f));
  let used = !g.scripts.length;
  const having = (sys: LangSys): LangSys => {
    if (sys.features.some((f) => own.includes(f))) return sys;
    used = true;
    return { ...sys, features: [...sys.features, fresh] };
  };
  const scripts: readonly Script[] = g.scripts.length
    ? g.scripts.map((s) => ({ ...s, base: s.base && having(s.base), langs: s.langs.map((l) => ({ ...l, sys: having(l.sys) })) }))
    : ["DFLT", "latn"].map((t) => ({ tag: t, base: { required: 0xffff, features: [fresh] }, langs: [] }));
  if (used) features.push({ tag, lookups: [index], params: null });
  return { ...g, scripts, features, lookups: [...g.lookups.slice(0, index), lookup, ...g.lookups.slice(index)] };
}

export type Lig = { readonly glyph: number; readonly parts: readonly number[] };

/** The ligatures of one ligature substitution subtable, in the order the shaper tries them. */
export function readLigatures(v: DataView, at: number): Lig[] {
  const firsts = coverage(v, at + v.getUint16(at + 2)), out: Lig[] = [];
  firsts.forEach((first, i) => {
    const set = at + v.getUint16(at + 6 + i * 2);
    for (let k = 0; k < v.getUint16(set); k++) {
      const lig = set + v.getUint16(set + 2 + k * 2), count = v.getUint16(lig + 2);
      out.push({ glyph: v.getUint16(lig), parts: [first, ...Array.from({ length: count - 1 }, (_, c) => v.getUint16(lig + 4 + c * 2))] });
    }
  });
  return out;
}

/** A ligature substitution subtable; each first glyph's ligatures keep their order. */
export function writeLigatures(ligs: readonly Lig[]): Uint8Array {
  const sets = new Map<number, Lig[]>();
  for (const l of ligs) sets.set(l.parts[0]!, [...(sets.get(l.parts[0]!) ?? []), l]);
  const firsts = [...sets.keys()].sort((a, b) => a - b);
  const out: number[] = [];
  const u16 = (n: number) => { if (n < 0 || n > 0xffff) throw new RangeError(`${n} does not fit 16 bits`); out.push(n >> 8, n & 0xff); };
  const fill = (at: number, n: number) => { if (n > 0xffff) throw new RangeError(`offset ${n} does not fit 16 bits`); out[at] = n >> 8; out[at + 1] = n & 0xff; };
  u16(1); const coverageSlot = out.length; u16(0); u16(firsts.length);
  const setSlots = firsts.map(() => { const s = out.length; u16(0); return s; });
  firsts.forEach((first, i) => {
    const set = out.length, list = sets.get(first)!;
    fill(setSlots[i]!, set);
    u16(list.length);
    const slots = list.map(() => { const s = out.length; u16(0); return s; });
    list.forEach((l, k) => { fill(slots[k]!, out.length - set); u16(l.glyph); u16(l.parts.length); for (const p of l.parts.slice(1)) u16(p); });
  });
  fill(coverageSlot, out.length);
  u16(1); u16(firsts.length); for (const f of firsts) u16(f);
  return Uint8Array.from(out);
}

/** The same lookup without the unwanted joins, or null if none remain. */
export function filterJoins(v: DataView, l: Lookup, keep: (parts: readonly number[]) => boolean): Lookup | null {
  if (l.type !== 4 || !("at" in l)) return l;
  const rules = l.at.map((at) => readLigatures(v, at));
  const kept = rules.map((set) => set.filter((r) => keep(r.parts)));
  if (kept.every((set, k) => set.length === rules[k]!.length)) return l;
  const data = kept.filter((set) => set.length).map(writeLigatures);
  return data.length ? { type: l.type, flag: l.flag, markSet: l.markSet, data } : null;
}

/** Leave required and shared lookups intact. Filter the input, since optional styles can use the same output. */
export function forDrawings(bytes: Uint8Array, drawn: ReadonlySet<number>, latin: ReadonlySet<number>): Uint8Array {
  const g = readGsub(bytes), v = view(bytes), standard = new Set<number>(), automatic = new Set<number>(), shared = new Set<number>();
  const required = new Set(g.scripts.flatMap((s) => [s.base, ...s.langs.map((l) => l.sys)].map((sys) => sys?.required)));
  g.features.forEach((f, i) => {
    const set = f.tag === "liga" && !required.has(i) ? standard : shared;
    for (const id of f.lookups) set.add(id);
  });
  for (const a of featureAlternates(v, g.variations)) {
    const set = g.features[a.feature]?.tag === "rvrn" ? automatic : shared;
    for (const id of a.lookups) set.add(id);
  }
  for (const l of g.lookups) if (l.type === CONTEXT_SUB || l.type === CONTEXT_SUB + 1) for (const id of called(v, l)) shared.add(id);
  const lookups = g.lookups.map((l, i) => {
    if (shared.has(i) || !("at" in l)) return l;
    const header = { type: l.type, flag: l.flag, markSet: l.markSet };
    if (l.type === SINGLE && automatic.has(i) && !standard.has(i)) {
      const sets = l.at.map((at) => coverage(v, at + v.getUint16(at + 2)));
      if (!sets.some((ids) => ids.some((id) => drawn.has(id)))) return l;
      const data = sets.map((ids, j) => writeSingles(ids.flatMap((id, k) =>
        drawn.has(id) ? [] : [[id, singleTarget(v, l.at[j]!, id, k)] as const])));
      return { ...header, data };
    }
    if (l.type !== 4 || !standard.has(i) || automatic.has(i) || !latin.size) return l;
    return filterJoins(v, l, (parts) => !parts.some((id) => latin.has(id))) ?? { ...header, data: [writeLigatures([])] };
  });
  return lookups.some((l, i) => l !== g.lookups[i]) ? writeGsub({ ...g, lookups }) : bytes;
}

/** The glyphs the font puts in a glyph's place at some axis values (an s for large sizes), before any other rule runs. */
export function swapped(g: Gsub): ReadonlyMap<number, readonly number[]> {
  const v = view(g.bytes), out = new Map<number, number[]>();
  for (const i of new Set(featureAlternates(v, g.variations).flatMap((a) => a.lookups))) {
    const l = g.lookups[i];
    if (l?.type !== 1 || !("at" in l)) continue;
    for (const at of l.at) coverage(v, at + v.getUint16(at + 2)).forEach((gid, k) => out.set(gid, [...(out.get(gid) ?? []), singleTarget(v, at, gid, k)]));
  }
  return out;
}

/** The glyph the font shows in `gid`'s place at the normalized coordinates `coords`: the first record that holds there swaps. */
export function swappedAt(g: Gsub, gid: number, coords: readonly number[]): number {
  if (!g.variations) return gid;
  const v = view(g.bytes), at = g.variations;
  const holds = (set: number): boolean => Array.from({ length: v.getUint16(set) }, (_, i) => set + v.getUint32(set + 2 + i * 4)).every((c) => {
    const n = coords[v.getUint16(c + 2)] ?? 0;
    return v.getUint16(c) === 1 && n >= v.getInt16(c + 4) && n <= v.getInt16(c + 6);
  });
  for (let r = 0; r < v.getUint32(at + 4); r++) {
    const set = v.getUint32(at + 8 + r * 8), swaps = at + v.getUint32(at + 12 + r * 8);
    if (set && !holds(at + set)) continue;
    const lookups = Array.from({ length: v.getUint16(swaps + 4) }, (_, k) => swaps + v.getUint32(swaps + 8 + k * 6)).flatMap((ft) => Array.from({ length: v.getUint16(ft + 2) }, (_, j) => v.getUint16(ft + 4 + j * 2)));
    return [...new Set(lookups)].sort((a, b) => a - b).reduce((now, i) => {
      const l = g.lookups[i];
      if (l?.type !== 1 || !("at" in l)) return now;
      for (const s of l.at) { const k = coverage(v, s + v.getUint16(s + 2)).indexOf(now); if (k >= 0) return singleTarget(v, s, now, k); }
      return now;
    }, gid);
  }
  return gid;
}

/** What a font's `tag` feature puts in the place of glyph `gid`; undefined where it leaves it. */
export function singleOf(g: Gsub, tag: string, gid: number): number | undefined {
  const v = view(g.bytes);
  for (const i of new Set(g.features.filter((f) => f.tag === tag).flatMap((f) => f.lookups))) {
    const l = g.lookups[i];
    if (l?.type !== 1 || !("at" in l)) continue;
    for (const at of l.at) { const k = coverage(v, at + v.getUint16(at + 2)).indexOf(gid); if (k >= 0) return singleTarget(v, at, gid, k); }
  }
  return undefined;
}

/** `font` with `lookup` at `index` of its `tag` feature in the Latin script's `languages` only, before the rules every language has. */
export function addForLanguages(font: Gsub, languages: readonly string[], tag: string, lookup: Lookup, index: number): Gsub {
  const g = opened(font, index), features = [...g.features], copies = new Map<number, number>();
  const withLookup = (sys: LangSys): LangSys => ({ ...sys, features: sys.features.map((i) => {
    if (g.features[i]!.tag !== tag) return i;
    if (!copies.has(i)) copies.set(i, features.push({ ...g.features[i]!, lookups: [...g.features[i]!.lookups, index].sort((a, b) => a - b) }) - 1);
    return copies.get(i)!;
  }) });
  const scripts = g.scripts.map((s) => (s.tag !== "latn" ? s : { ...s, langs: [
    ...s.langs.map((l) => (languages.includes(l.tag) ? { ...l, sys: withLookup(l.sys) } : l)),
    ...(s.base ? languages.filter((tag) => !s.langs.some((l) => l.tag === tag)).map((tag) => ({ tag, sys: withLookup(s.base!) })) : []),
  ] }));
  return { ...g, scripts, features, lookups: [...g.lookups.slice(0, index), lookup, ...g.lookups.slice(index)] };
}

/** A single substitution subtable: each glyph and the one put in its place. */
export function writeSingles(swaps: readonly (readonly [from: number, to: number])[]): Uint8Array {
  const sorted = [...swaps].sort((a, b) => a[0] - b[0]), n = sorted.length, out = new Uint8Array(6 + n * 2 + 4 + n * 2), v = view(out);
  v.setUint16(0, 2); v.setUint16(2, 6 + n * 2); v.setUint16(4, n);
  v.setUint16(6 + n * 2, 1); v.setUint16(8 + n * 2, n);
  sorted.forEach(([from, to], i) => { v.setUint16(6 + i * 2, to); v.setUint16(10 + n * 2 + i * 2, from); });
  return out;
}

class Writer {
  private parts: number[] = [];
  get length() { return this.parts.length; }
  u16(n: number) { if (n < 0 || n > 0xffff) throw new RangeError(`${n} does not fit 16 bits`); this.parts.push(n >> 8, n & 0xff); }
  u32(n: number) { this.u16(Math.floor(n / 0x10000)); this.u16(n % 0x10000); }
  tag(t: string) { for (let i = 0; i < 4; i++) this.parts.push(t.charCodeAt(i)); }
  bytes(b: Uint8Array) { for (const x of b) this.parts.push(x); }
  /** Reserves a 16-bit slot to fill once the place it points to is known. */
  slot() { const at = this.parts.length; this.u16(0); return at; }
  fill(at: number, n: number) { if (n < 0 || n > 0xffff) throw new RangeError(`offset ${n} does not fit 16 bits`); this.parts[at] = n >> 8; this.parts[at + 1] = n & 0xff; }
  fill32(at: number, n: number) { this.parts[at] = n >>> 24; this.parts[at + 1] = (n >>> 16) & 0xff; this.parts[at + 2] = (n >>> 8) & 0xff; this.parts[at + 3] = n & 0xff; }
  done() { return Uint8Array.from(this.parts); }
}

/** The table again, with whatever was added to its lists. Throws RangeError when an offset doesn't fit. */
export function writeGsub(g: Gsub, extension = EXTENSION): Uint8Array {
  const w = new Writer();
  w.u16(1); w.u16(g.variations ? 1 : 0);
  const scriptSlot = w.slot(), featureSlot = w.slot(), lookupSlot = w.slot();
  const variationsSlot = g.variations ? w.length : -1;
  if (g.variations) w.u32(0);

  // Features sorted by tag, a feature's old index first among equal tags; `index` renumbers the old indices.
  const order = g.features.map((_, i) => i).sort((a, b) => (g.features[a]!.tag < g.features[b]!.tag ? -1 : g.features[a]!.tag > g.features[b]!.tag ? 1 : a - b));
  const index = new Map(order.map((old, k) => [old, k]));
  const renumber = (old: number) => index.get(old) ?? fail(`a language system or variation points to feature ${old}, which does not exist`);

  // Scripts, each with its language systems sorted by tag (shapers search them).
  const scriptList = w.length;
  w.fill(scriptSlot, scriptList);
  w.u16(g.scripts.length);
  const scriptSlots = g.scripts.map((s) => { w.tag(s.tag); return w.slot(); });
  const langSys = (sys: LangSys) => { w.u16(0); w.u16(sys.required === 0xffff ? 0xffff : renumber(sys.required)); w.u16(sys.features.length); for (const f of sys.features) w.u16(renumber(f)); };
  g.scripts.forEach((s, i) => {
    const at = w.length;
    w.fill(scriptSlots[i]!, at - scriptList);
    const baseSlot = w.slot();
    const langs = [...s.langs].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
    w.u16(langs.length);
    const slots = langs.map((l) => { w.tag(l.tag); return w.slot(); });
    if (s.base) { w.fill(baseSlot, w.length - at); langSys(s.base); }
    langs.forEach((l, k) => { w.fill(slots[k]!, w.length - at); langSys(l.sys); });
  });

  const featureList = w.length;
  w.fill(featureSlot, featureList);
  w.u16(g.features.length);
  const sorted = order.map((i) => g.features[i]!);
  const featureSlots = sorted.map((f) => { w.tag(f.tag); return w.slot(); });
  sorted.forEach((f, i) => {
    const at = w.length;
    w.fill(featureSlots[i]!, at - featureList);
    w.u16(f.params ? 4 + f.lookups.length * 2 : 0);
    w.u16(f.lookups.length);
    for (const l of f.lookups) w.u16(l);
    if (f.params) w.bytes(f.params);
  });

  // Lookups: every one an Extension lookup whose 32-bit offsets reach the old table or the new subtables behind it.
  const lookupList = w.length;
  w.fill(lookupSlot, lookupList);
  w.u16(g.lookups.length);
  const lookupSlots = g.lookups.map(() => w.slot());
  // Each extension record's 32-bit offset is filled once the old table and the new subtables have their places.
  const targets: { slot: number; ext: number; old?: number; fresh?: number }[] = [];
  const fresh: Uint8Array[] = [];
  // The lookups come first and their extension records behind them, in one order: both are reached with 16 bits, and scripts such as Gujarati have thousands of each.
  const records = g.lookups.map((l, i) => {
    const at = w.length;
    w.fill(lookupSlots[i]!, at - lookupList);
    const added = (data: readonly Uint8Array[]) => data.map((d) => ({ fresh: fresh.push(d) - 1 }));
    const subs: ({ old: number } | { fresh: number })[] = "at" in l ? [...added(l.first ?? []), ...l.at.map((a) => ({ old: a }))] : added(l.data);
    w.u16(extension); w.u16(l.flag); w.u16(subs.length);
    const subSlots = subs.map(() => w.slot());
    if (l.markSet !== null) w.u16(l.markSet);
    return { at, type: l.type, subs, subSlots };
  });
  for (const { at, type, subs, subSlots } of records) {
    subs.forEach((s, k) => {
      const ext = w.length;
      w.fill(subSlots[k]!, ext - at);
      w.u16(1); w.u16(type);
      targets.push({ slot: w.length, ext, ...s });
      w.u16(0); w.u16(0);
    });
  }

  // The renumbered feature variations come just before the old table: their offsets reach forward into it.
  const variationsAt = g.variations ? renumberedVariations(w, g.bytes, g.variations, renumber) : 0;
  const old = w.length;
  w.bytes(g.bytes);
  const freshAt = fresh.map((d) => { const at = w.length; w.bytes(d); return at; });
  for (const t of targets) w.fill32(t.slot, (t.old !== undefined ? old + t.old : freshAt[t.fresh!]!) - t.ext);
  if (g.variations) w.fill32(variationsSlot, variationsAt);
  return w.done();
}

/**
 * Writes the feature variations again with the feature indices they swap renumbered, and returns
 * where. Their condition sets and alternate feature tables stay in the old table, which the
 * caller writes right after.
 */
function renumberedVariations(w: Writer, bytes: Uint8Array, at: number, renumber: (i: number) => number): number {
  const v = view(bytes), count = v.getUint32(at + 4), start = w.length;
  const records = Array.from({ length: count }, (_, r) => at + v.getUint32(at + 8 + r * 8 + 4));
  const old = start + 8 + count * 8 + records.reduce((n, fts) => n + 6 + v.getUint16(fts + 4) * 6, 0);
  w.u16(v.getUint16(at)); w.u16(v.getUint16(at + 2)); w.u32(count);
  const slots = Array.from({ length: count }, (_, r) => {
    const conditions = v.getUint32(at + 8 + r * 8);
    w.u32(conditions ? old + at + conditions - start : 0);
    const slot = w.length;
    w.u32(0);
    return slot;
  });
  slots.forEach((slot, r) => {
    const fts = records[r]!, here = w.length;
    w.fill32(slot, here - start);
    const n = v.getUint16(fts + 4);
    const swaps = Array.from({ length: n }, (_, k) => ({ feature: renumber(v.getUint16(fts + 6 + k * 6)), table: old + fts + v.getUint32(fts + 6 + k * 6 + 2) }));
    // Records are searched by feature index, so they stay in its order.
    swaps.sort((a, b) => a.feature - b.feature);
    w.u16(v.getUint16(fts)); w.u16(v.getUint16(fts + 2)); w.u16(n);
    for (const s of swaps) { w.u16(s.feature); w.u32(s.table - here); }
  });
  if (w.length !== old) fail("the feature variations came out a different size than counted");
  return start;
}
