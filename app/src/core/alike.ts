/**
 * Glyphs that sit in a line as another one does: a letter's other shapes take the pair spacing and the places for
 * marks the letter has. GPOS names every glyph it moves, so a new one would stand without them.
 */
import { coverage, readGsub, writeGsub, type Lookup } from "./gsub";
import { SUBTABLE_MAX } from "./kern";
import { view } from "./sfnt";

/** Glyph → the glyphs that sit as it does. */
export type Alike = ReadonlyMap<number, readonly number[]>;

const PAIR = 2, MARK_TO_BASE = 4, GPOS_EXTENSION = 9, VARIATION_INDEX = 0x8000;

/** GPOS with `alike`'s glyphs moved as their own ones are, in pairs and under marks. */
export function withAlike(gpos: Uint8Array, alike: Alike): Uint8Array {
  const g = readGsub(gpos, GPOS_EXTENSION), v = view(g.bytes);
  const lookups = g.lookups.map((l): Lookup => {
    if (!("at" in l) || (l.type !== PAIR && l.type !== MARK_TO_BASE)) return l;
    const data = l.at.flatMap((at) => (l.type === MARK_TO_BASE ? marks(v, at, alike) : v.getUint16(at) === 1 ? pairs(v, at, alike) : groups(v, at, alike)));
    return { type: l.type, flag: l.flag, markSet: l.markSet, data };
  });
  return writeGsub({ ...g, lookups }, GPOS_EXTENSION);
}

/** Bytes that name places further on in the same table, each written once however often it is named. */
class Table {
  readonly bytes: number[] = [];
  private readonly slots: { at: number; from: number; key: string }[] = [];
  private readonly parts = new Map<string, readonly number[]>();
  u16(...ns: number[]): this { for (const n of ns) this.bytes.push((n >> 8) & 0xff, n & 0xff); return this; }
  /** An offset, counted from `from`, to `part`; 0 for none. */
  to(part: readonly number[] | null, from = 0): this {
    if (part) { const key = part.join(); this.parts.set(key, part); this.slots.push({ at: this.bytes.length, from, key }); }
    return this.u16(0);
  }
  /** Puts the parts named so far here. */
  put(): this {
    const at = new Map([...this.parts].map(([key, part]) => { const here = this.bytes.length; for (const b of part) this.bytes.push(b); return [key, here]; }));
    for (const s of this.slots) {
      const n = at.get(s.key)! - s.from;
      if (n > 0xffff) throw new RangeError(`offset ${n} does not fit 16 bits`);
      this.bytes[s.at] = n >> 8; this.bytes[s.at + 1] = n & 0xff;
    }
    this.parts.clear(); this.slots.length = 0;
    return this;
  }
}

/** One subtable of `n` rows, or, where its offsets outgrow 16 bits, its two halves made by `part`. */
function fitted(whole: () => readonly number[], n: number, part: (from: number, until: number) => Uint8Array[]): Uint8Array[] {
  try { return [Uint8Array.from(whole())]; } catch (e) {
    if (!(e instanceof RangeError) || n < 2) throw e;
    return [...part(0, n >> 1), ...part(n >> 1, n)];
  }
}

const bytesOf = (v: DataView, at: number, n: number): number[] => Array.from({ length: n }, (_, i) => v.getUint8(at + i));

/** A Device or VariationIndex table's own bytes. */
function device(v: DataView, at: number): number[] {
  const format = v.getUint16(at + 4), sizes = v.getUint16(at + 2) - v.getUint16(at) + 1;
  return bytesOf(v, at, format === VARIATION_INDEX ? 6 : 6 + 2 * Math.ceil((sizes * 2 ** format) / 16));
}

/** A Coverage table of sorted glyphs, as a list or as ranges, whichever is shorter. */
export function covered(glyphs: readonly number[]): number[] {
  const runs: [number, number, number][] = [];
  glyphs.forEach((g, i) => { const last = runs.at(-1); if (last && last[1] === g - 1) last[1] = g; else runs.push([g, g, i]); });
  return new Table().u16(...(runs.length * 3 < glyphs.length ? [2, runs.length, ...runs.flat()] : [1, glyphs.length, ...glyphs])).bytes;
}

/** Every glyph with those that sit as it does, sorted, each with what `of` gives for the one it is like. */
const spread = <T>(own: Iterable<readonly [number, T]>, alike: Alike): (readonly [number, T])[] => {
  const all = new Map<number, T>();
  for (const [g, t] of own) for (const like of [g, ...(alike.get(g) ?? [])]) if (!all.has(like)) all.set(like, t);
  return [...all].sort((a, b) => a[0] - b[0]);
};

/** The fields a value has by its format: which are plain numbers and which name a device table. */
const fieldsOf = (format: number): boolean[] => Array.from({ length: 8 }, (_, bit) => bit).filter((bit) => format & (1 << bit)).map((bit) => bit >= 4);

/** PairPos format 1: pairs of two glyphs. In as many subtables as they need. */
function pairs(v: DataView, at: number, alike: Alike): Uint8Array[] {
  const formats = [v.getUint16(at + 4), v.getUint16(at + 6)] as const, fields = formats.flatMap(fieldsOf), size = 2 + fields.length * 2;
  const setOf = (k: number): number[] => {
    const set = at + v.getUint16(at + 10 + k * 2), t = new Table();
    const own = Array.from({ length: v.getUint16(set) }, (_, i) => [v.getUint16(set + 2 + i * size), set + 4 + i * size] as const), all = spread(own, alike);
    t.u16(all.length);
    for (const [second, values] of all) {
      t.u16(second);
      fields.forEach((isDevice, i) => { const n = v.getUint16(values + i * 2); if (isDevice) t.to(n ? device(v, set + n) : null); else t.u16(n); });
    }
    return t.put().bytes;
  };
  const sets = coverage(v, at + v.getUint16(at + 2)).map((g, k) => [g, setOf(k)] as const), out: Uint8Array[] = [];
  let batch: (readonly [number, number[]])[] = [], full = 0;
  const flush = () => {
    const all = spread(batch, alike), t = new Table().u16(1).to(covered(all.map(([g]) => g))).u16(...formats, all.length);
    for (const [, set] of all) t.to(set);
    if (batch.length) out.push(Uint8Array.from(t.put().bytes));
    batch = []; full = 0;
  };
  for (const s of sets) {
    const own = s[1].length + 4 * (1 + (alike.get(s[0])?.length ?? 0));
    if (full + own > SUBTABLE_MAX) flush();
    batch.push(s); full += own;
  }
  flush();
  return out;
}

/** The class of each glyph a ClassDef table names. */
export function classes(v: DataView, at: number): [number, number][] {
  const n = (k: number) => v.getUint16(at + k);
  if (n(0) === 1) return Array.from({ length: n(4) }, (_, i) => [n(2) + i, n(6 + i * 2)]);
  return Array.from({ length: n(2) }, (_, i) => 4 + i * 6).flatMap((r) => Array.from({ length: n(r + 2) - n(r) + 1 }, (_, i): [number, number] => [n(r) + i, n(r + 4)]));
}
/** A ClassDef of sorted glyphs, as ranges of one class or as every glyph's class in a row, whichever is shorter. */
export function classDef(of: readonly (readonly [glyph: number, group: number])[]): number[] {
  const runs: [number, number, number][] = [];
  for (const [g, c] of of) {
    const last = runs.at(-1);
    if (!c) continue;
    if (last && last[1] === g - 1 && last[2] === c) last[1] = g; else runs.push([g, g, c]);
  }
  const from = runs[0]?.[0] ?? 0, count = (runs.at(-1)?.[1] ?? -1) - from + 1;
  if (runs.length * 3 <= count) return new Table().u16(2, runs.length, ...runs.flat()).bytes;
  const row = new Array<number>(count).fill(0);
  for (const [a, b, c] of runs) row.fill(c, a - from, b - from + 1);
  return new Table().u16(1, from, count, ...row).bytes;
}

/** PairPos format 2: pairs of two groups. A glyph joins the groups of the one it is like. The first groups go to more than one subtable where one cannot hold them. */
function groups(v: DataView, at: number, alike: Alike): Uint8Array[] {
  const u16 = (k: number) => v.getUint16(at + k), fields = [u16(4), u16(6)].flatMap(fieldsOf), row = u16(14) * fields.length;
  const group = new Map(classes(v, at + u16(8))), firsts = spread(coverage(v, at + u16(2)).map((g) => [g, group.get(g) ?? 0] as const), alike);
  const seconds = classDef(spread(classes(v, at + u16(10)), alike));
  const build = (from: number, until: number): Uint8Array[] => {
    const some = firsts.filter(([, c]) => c >= from && c < until);
    if (!some.length) return [];
    const t = new Table().u16(2).to(covered(some.map(([g]) => g))).u16(u16(4), u16(6)).to(classDef(some.map(([g, c]) => [g, c - from] as const))).to(seconds).u16(until - from, u16(14));
    for (let k = from * row; k < until * row; k++) {
      const n = u16(16 + k * 2);
      if (fields[k % fields.length]) t.to(n ? device(v, at + n) : null); else t.u16(n);
    }
    return fitted(() => t.put().bytes, until - from, (a, b) => build(from + a, from + b));
  };
  return build(0, u16(12));
}

/** An Anchor table with its device tables behind it. */
function anchor(v: DataView, at: number): number[] {
  const format = v.getUint16(at), t = new Table().u16(format, v.getUint16(at + 2), v.getUint16(at + 4));
  if (format === 2) t.u16(v.getUint16(at + 6));
  if (format === 3) for (const k of [6, 8]) { const n = v.getUint16(at + k); t.to(n ? device(v, at + n) : null); }
  return t.put().bytes;
}

/** MarkBasePos: where marks sit on letters. The letters go to more than one subtable where one cannot hold them. */
function marks(v: DataView, at: number, alike: Alike): Uint8Array[] {
  const u16 = (k: number) => v.getUint16(at + k), kinds = u16(6), markArray = at + u16(8), baseArray = at + u16(10);
  const own = new Table().u16(v.getUint16(markArray));
  for (let i = 0; i < v.getUint16(markArray); i++) own.u16(v.getUint16(markArray + 2 + i * 4)).to(anchor(v, markArray + v.getUint16(markArray + 4 + i * 4)));
  const held = own.put().bytes, build = (letters: readonly (readonly [glyph: number, row: number])[]): Uint8Array[] => {
    const bases = new Table().u16(letters.length);
    for (const [, k] of letters) for (let kind = 0; kind < kinds; kind++) { const n = v.getUint16(baseArray + 2 + (k * kinds + kind) * 2); bases.to(n ? anchor(v, baseArray + n) : null); }
    return fitted(() => new Table().u16(1).to(covered(coverage(v, at + u16(2)))).to(covered(letters.map(([g]) => g))).u16(kinds).to(held).to(bases.put().bytes).put().bytes,
      letters.length, (from, until) => build(letters.slice(from, until)));
  };
  return build(spread(coverage(v, at + u16(4)).map((g, k) => [g, k] as const), alike));
}
