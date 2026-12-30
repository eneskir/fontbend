/**
 * GPOS and GDEF under transform.ts's map. Anchors and ligature carets are points
 * (x' = a·x + b·y + c); value records are moves (x' = a·x + b·y), so a slant gives a move that
 * had only y an x too. Their variations map the same way, through new items of GDEF's variation
 * store; y keeps its old items.
 *
 * Each positioning subtable (lookup types 1-6) is written anew at the back of GPOS and reached
 * through an Extension subtable of a new lookup list, which goes before the old table, so it may
 * grow without moving anything else, and is cut in parts where it outgrows its offsets. The old
 * bytes left behind are unreachable; HarfBuzz drops them when it makes a download.
 * Device tables for hinting (none in the catalog) are dropped with the rest of hinting.
 *
 * Measured on the catalog (29 files, 12° and 80%, 3 instances each): shaped marks and kerning
 * land within 2.4 units of the mapped original (unmapped, a slant moved marks by 31-116); the
 * file grows 5-69% by the unreachable bytes, a download 0-6%.
 */
import type { Shear } from "./transform";
import { classDef as classDefOf, classes as classesOf, covered } from "./alike";
import { coverage as glyphsOf } from "./gsub";
import { view } from "./sfnt";
import { VarStore, varRef, type VarRef } from "./varstore";

const EXTENSION = 9, VARIATION_INDEX = 0x8000, MARK_SET = 0x10;
// Value record fields, in their order in the record.
export const X_PLA = 1, Y_PLA = 2, X_ADV = 4, Y_ADV = 8, X_PLA_DEV = 0x10, Y_PLA_DEV = 0x20, X_ADV_DEV = 0x40, Y_ADV_DEV = 0x80;

function fail(why: string): never {
  throw new Error(`layout: ${why}`);
}

/** A table being written: bytes, and offsets to other tables that `pack` fills in. */
class Node {
  readonly data: number[] = [];
  readonly links: { at: number; to: Node }[] = [];
  id = -1;
  u16(...xs: number[]): this {
    for (const x of xs) this.data.push((x >> 8) & 0xff, x & 0xff);
    return this;
  }
  i16(x: number): this {
    if (x < -32768 || x > 32767) fail(`${x} does not fit 16 bits`);
    return this.u16(x);
  }
  off(to: Node | null): this {
    if (to) this.links.push({ at: this.data.length, to });
    return this.u16(0);
  }
}

/**
 * Lays out a table and everything it points to, each shared table once and after every table
 * that points to it (offsets are unsigned). Offsets are 16 bits, so orders are tried until one
 * keeps them all short: breadth first; breadth first with small tables first (a table whose
 * many small children come before its few large ones, as class kerning's devices before its
 * class definitions); depth first. Null when none does.
 */
function pack(root: Node): Uint8Array | null {
  for (const order of ORDERS) {
    const out = place(root, order);
    if (out) return out;
  }
  return null;
}

type Order = { readonly lifo: boolean; readonly small: boolean };
const ORDERS: readonly Order[] = [{ lifo: false, small: false }, { lifo: false, small: true }, { lifo: true, small: false }];

function place(root: Node, how: Order): Uint8Array | null {
  const waiting = new Map<Node, number>(), seen = new Set([root]), stack = [root];
  while (stack.length) {
    for (const l of stack.pop()!.links) {
      waiting.set(l.to, (waiting.get(l.to) ?? 0) + 1);
      if (!seen.has(l.to)) { seen.add(l.to); stack.push(l.to); }
    }
  }
  const order: Node[] = [], ready = [root];
  let head = 0;
  while (head < ready.length) {
    const n = how.lifo ? ready.pop()! : ready[head++]!;
    order.push(n);
    const children = how.small ? [...n.links].sort((x, y) => x.to.data.length - y.to.data.length) : how.lifo ? [...n.links].reverse() : n.links;
    for (const l of children) {
      const left = waiting.get(l.to)! - 1;
      waiting.set(l.to, left);
      if (left === 0) ready.push(l.to);
    }
  }
  const at = new Map<Node, number>();
  let size = 0;
  for (const n of order) { at.set(n, size); size += n.data.length; }
  const out = new Uint8Array(size);
  for (const n of order) {
    const base = at.get(n)!;
    out.set(n.data, base);
    for (const l of n.links) {
      const off = at.get(l.to)! - base;
      if (off > 0xffff) return null;
      out[base + l.at] = off >> 8; out[base + l.at + 1] = off & 0xff;
    }
  }
  return out;
}

type Value = { xPla: number; yPla: number; xAdv: number; yAdv: number; xPlaDev: VarRef | null; yPlaDev: VarRef | null; xAdvDev: VarRef | null; yAdvDev: VarRef | null };

/** How a map moves x in GPOS and GDEF; y changes only where `base` makes an accent's place vary. A result's `xr` is the new x variation. */
export type LayoutMap = {
  /** An anchor. */
  point(x: number, y: number, xr: VarRef | null, yr: VarRef | null): { x: number; xr: VarRef | null };
  /** A placement or an advance. */
  move(dx: number, dy: number, xr: VarRef | null, yr: VarRef | null): { x: number; xr: VarRef | null };
  /** The fields a value record of this format gets. */
  format(f: number): number;
  /** A ligature caret, a point on the baseline; null leaves carets as they are. */
  caret: ((x: number, r: VarRef | null) => { x: number; r: VarRef | null }) | null;
  /** Where an accent now holds on to a letter that was drawn anew. */
  replacement?(gid: number, x: number, y: number): { x: number; y: number } | undefined;
  /** The new y variation of a letter's anchor for an accent. */
  base?(gid: number, y: number, yr: VarRef | null): VarRef | null;
};

/** GPOS and GDEF mapped by `t`. */
export function mapLayout(tables: ReadonlyMap<string, Uint8Array>, t: Shear): Map<string, Uint8Array> {
  return rewriteLayout(tables, (store) => {
    const combine = (terms: readonly (readonly [VarRef | null, number])[]) => {
      if (terms.every(([r, k]) => !r || k === 0)) return null;
      return (store ?? fail("a variation device with no variation store")).combine(terms);
    };
    return {
      point: (x, y, xr, yr) => ({ x: Math.round(t.a * x + t.b * y + t.c), xr: combine([[xr, t.a], [yr, t.b]]) }),
      move: (dx, dy, xr, yr) => ({ x: Math.round(t.a * dx + t.b * dy), xr: combine([[xr, t.a], [yr, t.b]]) }),
      // A slant gives every y field an x field.
      format: (f) => (t.b !== 0 ? f | ((f & (Y_PLA | Y_ADV | Y_PLA_DEV | Y_ADV_DEV)) >> 1) : f),
      caret: (x, r) => ({ x: Math.round(t.a * x + t.c), r: combine([[r, t.a]]) }),
    };
  });
}

/**
 * GPOS and GDEF rewritten by the map `make` builds over GDEF's variation store (null when the font
 * has none); `addedAxes` new axes join the store's regions, and a font whose kerning never varied gets
 * a store for them. Else only the tables the font has.
 */
export function rewriteLayout(tables: ReadonlyMap<string, Uint8Array>, make: (store: VarStore | null) => LayoutMap, addedAxes = 0): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const gpos = tables.get("GPOS"), gdef = gpos && addedAxes > 0 ? withRoom(tables.get("GDEF"), view(tables.get("fvar") ?? fail("no fvar table")).getUint16(8)) : tables.get("GDEF");
  const store = gdef ? gdefStore(gdef, addedAxes) : null;
  const m = make(store);

  if (gpos) out.set("GPOS", mapGpos(gpos, m));
  if (gdef) {
    const carets = m.caret ? mapCarets(gdef, m.caret) : gdef.slice();
    out.set("GDEF", store && (store.changed || addedAxes > 0) ? withStore(carets, store) : carets);
  }
  return out;
}

/** GDEF with `addedAxes` new axes in its variation store's regions, unused; GPOS's items keep their indices. */
export function widenGdef(gdef: Uint8Array, addedAxes: number): Uint8Array {
  const store = gdefStore(gdef, addedAxes);
  return store ? withStore(gdef, store) : gdef;
}

function gdefStore(gdef: Uint8Array, addedAxes: number): VarStore | null {
  const g = view(gdef);
  const at = gdef.length >= 18 && g.getUint16(0) === 1 && g.getUint16(2) >= 3 ? g.getUint32(14) : 0;
  return at ? new VarStore(gdef.subarray(at), addedAxes) : null;
}

/** GDEF with a variation store, an empty one of `axes` axes when it has none; without a GDEF, one that holds nothing else. */
function withRoom(gdef: Uint8Array | undefined, axes: number): Uint8Array {
  if (gdef && gdefStore(gdef, 0)) return gdef;
  const HEADER = 18, old = gdef ? view(gdef) : null, minor = old ? old.getUint16(2) : 0, had = !old ? 0 : minor >= 3 ? 18 : minor >= 2 ? 14 : 12;
  const body = gdef ? gdef.subarray(had) : new Uint8Array(0), at = HEADER + body.length + (body.length & 1);
  const out = new Uint8Array(at + 12), v = view(out);
  v.setUint16(0, 1); v.setUint16(2, 3);
  for (let k = 4; k < Math.min(had, 14); k += 2) {
    const to = old!.getUint16(k);
    if (to + HEADER - had > 0xffff) fail("GDEF no longer fits 16-bit offsets");
    if (to) v.setUint16(k, to + HEADER - had);
  }
  out.set(body, HEADER);
  v.setUint32(14, at);
  // Format 1, its region list right behind it, no item data; the list has no region yet.
  v.setUint16(at, 1); v.setUint32(at + 2, 8); v.setUint16(at + 8, axes);
  return out;
}

/** GDEF pointing at `store`, written after its other data; the old store's bytes stay, unreachable. */
function withStore(gdef: Uint8Array, store: VarStore): Uint8Array {
  const s = store.write(), at = gdef.length + (gdef.length & 1);
  const next = new Uint8Array(at + s.length);
  next.set(gdef); next.set(s, at);
  view(next).setUint32(14, at);
  return next;
}

/** Ligature carets, in place: a caret is where its line meets the baseline, so it maps as the point (x, 0). */
function mapCarets(gdef: Uint8Array, caret: NonNullable<LayoutMap["caret"]>): Uint8Array {
  const out = gdef.slice(), v = view(out), was = view(gdef);
  const list = v.getUint16(8);
  if (!list) return out;
  const done = new Set<number>();
  for (let i = 0; i < v.getUint16(list + 2); i++) {
    const lig = list + v.getUint16(list + 4 + i * 2);
    for (let k = 0; k < v.getUint16(lig); k++) {
      const cv = lig + v.getUint16(lig + 2 + k * 2);
      if (done.has(cv)) continue;
      done.add(cv);
      const format = v.getUint16(cv);
      if (format === 2) continue; // a contour point, which moves with its glyph
      if (format !== 1 && format !== 3) fail(`unknown caret format ${format}`);
      const dev = format === 3 && v.getUint16(cv + 4) ? cv + v.getUint16(cv + 4) : 0;
      // Read from the old table, as carets may share a device that is rewritten already.
      const old = dev && was.getUint16(dev + 4) === VARIATION_INDEX ? varRef(was.getUint16(dev), was.getUint16(dev + 2)) : null;
      const mapped = caret(v.getInt16(cv + 2), old);
      v.setInt16(cv + 2, mapped.x);
      if (!dev || done.has(dev)) continue;
      done.add(dev);
      // Only carets point at caret devices, and all of them map alike, so a device is rewritten in place once.
      if (mapped.r) { v.setUint16(dev, mapped.r.outer); v.setUint16(dev + 2, mapped.r.inner); v.setUint16(dev + 4, VARIATION_INDEX); }
      else v.setUint16(cv + 4, 0);
    }
  }
  return out;
}

function mapGpos(gpos: Uint8Array, m: LayoutMap): Uint8Array {
  const v = view(gpos), u16 = (at: number) => v.getUint16(at), i16 = (at: number) => v.getInt16(at);
  const memo = new Map<string, Node>();
  const intern = (n: Node): Node => {
    const key = n.data.join() + "|" + n.links.map((l) => `${l.at}:${l.to.id}`).join();
    const had = memo.get(key);
    if (had) return had;
    n.id = memo.size;
    memo.set(key, n);
    return n;
  };
  const raw = (at: number, size: number) => { const n = new Node(); n.data.push(...gpos.subarray(at, at + size)); return intern(n); };
  const coverage = (at: number) => raw(at, 4 + u16(at + 2) * (u16(at) === 1 ? 2 : 6));
  const classDef = (at: number) => raw(at, u16(at) === 1 ? 6 + u16(at + 4) * 2 : 4 + u16(at + 2) * 6);
  const deviceAt = (base: number, off: number): VarRef | null =>
    off && u16(base + off + 4) === VARIATION_INDEX ? varRef(u16(base + off), u16(base + off + 2)) : null;
  const device = (r: VarRef | null) => (r ? intern(new Node().u16(r.outer, r.inner, VARIATION_INDEX)) : null);

  const anchor = (at: number | null, gid?: number): Node | null => {
    if (at === null) return null;
    const format = u16(at), ax = i16(at + 2), ay = i16(at + 4);
    if (format < 1 || format > 3) fail(`unknown anchor format ${format}`);
    const fixed = gid === undefined ? undefined : m.replacement?.(gid, ax, ay);
    if (fixed) return intern(new Node().u16(1).i16(fixed.x).i16(fixed.y));
    const xr = format === 3 ? deviceAt(at, u16(at + 6)) : null, had = format === 3 ? deviceAt(at, u16(at + 8)) : null;
    const yr = gid === undefined || !m.base ? had : m.base(gid, ay, had), p = m.point(ax, ay, xr, yr);
    const n = new Node();
    if (p.xr || yr) n.u16(3).i16(p.x).i16(ay).off(device(p.xr)).off(device(yr));
    else if (format === 2) n.u16(2).i16(p.x).i16(ay).u16(u16(at + 6));
    else n.u16(1).i16(p.x).i16(ay);
    return intern(n);
  };
  const anchorAt = (base: number, off: number, gid?: number) => (off ? anchor(base + off, gid) : null);

  const format = (f: number) => m.format(f);
  const recordSize = (f: number) => popcount(f) * 2;
  const readValue = (at: number, f: number, base: number): Value => {
    const val: Value = { xPla: 0, yPla: 0, xAdv: 0, yAdv: 0, xPlaDev: null, yPlaDev: null, xAdvDev: null, yAdvDev: null };
    let p = at;
    const next = (bit: number) => { if (!(f & bit)) return null; p += 2; return p - 2; };
    let q: number | null;
    if ((q = next(X_PLA)) !== null) val.xPla = i16(q);
    if ((q = next(Y_PLA)) !== null) val.yPla = i16(q);
    if ((q = next(X_ADV)) !== null) val.xAdv = i16(q);
    if ((q = next(Y_ADV)) !== null) val.yAdv = i16(q);
    if ((q = next(X_PLA_DEV)) !== null) val.xPlaDev = deviceAt(base, u16(q));
    if ((q = next(Y_PLA_DEV)) !== null) val.yPlaDev = deviceAt(base, u16(q));
    if ((q = next(X_ADV_DEV)) !== null) val.xAdvDev = deviceAt(base, u16(q));
    if ((q = next(Y_ADV_DEV)) !== null) val.yAdvDev = deviceAt(base, u16(q));
    return val;
  };
  const putValue = (n: Node, val: Value, f: number) => {
    const pla = m.move(val.xPla, val.yPla, val.xPlaDev, val.yPlaDev), adv = m.move(val.xAdv, val.yAdv, val.xAdvDev, val.yAdvDev);
    if (f & X_PLA) n.i16(pla.x);
    if (f & Y_PLA) n.i16(val.yPla);
    if (f & X_ADV) n.i16(adv.x);
    if (f & Y_ADV) n.i16(val.yAdv);
    if (f & X_PLA_DEV) n.off(device(pla.xr));
    if (f & Y_PLA_DEV) n.off(device(val.yPlaDev));
    if (f & X_ADV_DEV) n.off(device(adv.xr));
    if (f & Y_ADV_DEV) n.off(device(val.yAdvDev));
  };
  /** Copies `count` value records (or pairs of them) starting at `at`, devices measured from `base`. */
  const values = (n: Node, at: number, count: number, formats: readonly number[], base: number, glyph: boolean) => {
    let p = at;
    for (let i = 0; i < count; i++) {
      if (glyph) { n.u16(u16(p)); p += 2; }
      for (const f of formats) { putValue(n, readValue(p, f, base), format(f)); p += recordSize(f); }
    }
  };
  /** A mark or base array: each record a class (marks) or an anchor per class (bases), measured from the array. */
  const marks = (at: number) => {
    const n = new Node().u16(u16(at));
    for (let i = 0; i < u16(at); i++) n.u16(u16(at + 2 + i * 4)).off(anchorAt(at, u16(at + 4 + i * 4)));
    return intern(n);
  };
  const anchors = (at: number, classes: number, from = 0, to = u16(at), bases?: readonly number[]) => {
    const n = new Node().u16(to - from);
    for (let i = from * classes; i < to * classes; i++) n.off(anchorAt(at, u16(at + 2 + i * 2), bases?.[Math.floor(i / classes)]));
    return intern(n);
  };

  /** The records a subtable can be cut between: its pair sets or first classes, or its bases; 1 for one that can't be. */
  const records = (type: number, at: number) => (type === 2 ? u16(at + (u16(at) === 1 ? 8 : 12)) : type >= 4 ? u16(at + u16(at + 10)) : 1);
  /** The subtable, with only its records `from` to `to`; null when no glyph comes with them. */
  const subtable = (type: number, at: number, from: number, to: number): Node | null => {
    const f = u16(at), n = new Node().u16(f), whole = from === 0 && to === records(type, at);
    const node = (bytes: readonly number[]) => { const x = new Node(); x.data.push(...bytes); return intern(x); };
    const some = (cov: number) => (whole ? coverage(cov) : node(covered(glyphsOf(v, cov).slice(from, to))));
    const bad = () => fail(`unknown format ${f} of lookup type ${type}`);
    switch (type) {
      case 1: {
        const vf = u16(at + 4);
        n.off(coverage(at + u16(at + 2))).u16(format(vf));
        if (f === 1) values(n, at + 6, 1, [vf], at, false);
        else if (f === 2) { n.u16(u16(at + 6)); values(n, at + 8, u16(at + 6), [vf], at, false); }
        else bad();
        break;
      }
      case 2: {
        const vf1 = u16(at + 4), vf2 = u16(at + 6);
        if (f === 1) {
          n.off(some(at + u16(at + 2))).u16(format(vf1), format(vf2), to - from);
          for (let i = from; i < to; i++) {
            const set = at + u16(at + 10 + i * 2), s = new Node().u16(u16(set));
            values(s, set + 2, u16(set), [vf1, vf2], set, true);
            n.off(intern(s));
          }
        } else if (f === 2) {
          const c2 = u16(at + 14), row = c2 * (recordSize(vf1) + recordSize(vf2));
          let cov: Node, firsts: Node;
          if (whole) { cov = coverage(at + u16(at + 2)); firsts = classDef(at + u16(at + 8)); }
          else {
            const group = new Map(classesOf(v, at + u16(at + 8)));
            const own = glyphsOf(v, at + u16(at + 2)).map((g) => [g, (group.get(g) ?? 0) - from] as const).filter(([, c]) => c >= 0 && c < to - from);
            if (!own.length) return null;
            cov = node(covered(own.map(([g]) => g)));
            firsts = node(classDefOf(own));
          }
          n.off(cov).u16(format(vf1), format(vf2)).off(firsts).off(classDef(at + u16(at + 10))).u16(to - from, c2);
          values(n, at + 16 + from * row, (to - from) * c2, [vf1, vf2], at, false);
        } else bad();
        break;
      }
      case 3: {
        if (f !== 1) bad();
        n.off(coverage(at + u16(at + 2))).u16(u16(at + 4));
        for (let i = 0; i < u16(at + 4) * 2; i++) n.off(anchorAt(at, u16(at + 6 + i * 2)));
        break;
      }
      case 4: case 5: case 6: {
        if (f !== 1) bad();
        const classes = u16(at + 6);
        n.off(coverage(at + u16(at + 2))).off(some(at + u16(at + 4))).u16(classes).off(marks(at + u16(at + 8)));
        const second = at + u16(at + 10);
        if (type !== 5) n.off(anchors(second, classes, from, to, type === 4 && (m.base || m.replacement) ? glyphsOf(v, at + u16(at + 4)) : undefined));
        else {
          const ligs = new Node().u16(to - from);
          const glyphs = m.base ? glyphsOf(v, at + u16(at + 4)) : null;
          // Every part of a joined letter moves with the whole of it.
          for (let i = from; i < to; i++) { const lig = second + u16(second + 2 + i * 2); ligs.off(anchors(lig, classes, 0, u16(lig), glyphs ? Array<number>(u16(lig)).fill(glyphs[i]!) : undefined)); }
          n.off(intern(ligs));
        }
        break;
      }
      default: fail(`lookup type ${type}`);
    }
    return n;
  };

  /** A subtable's bytes; where its 16-bit offsets can't hold it, those of the parts it is cut into, each with some of its records. */
  const pieces = (type: number, at: number, from = 0, to = records(type, at)): Uint8Array[] => {
    const table = subtable(type, at, from, to);
    if (!table) return [];
    const bytes = pack(table);
    if (bytes) return [bytes];
    if (to - from < 2) fail("a subtable no longer fits 16-bit offsets");
    const mid = (from + to) >> 1;
    return [...pieces(type, at, from, mid), ...pieces(type, at, mid, to)];
  };

  // Every lookup again, each of its subtables an Extension to where that one's bytes are: new ones behind the old
  // table, or, for a type that holds no positions of its own (contexts), in it.
  const reuse = (type: number) => m.replacement ? type !== 4 : type > 6;
  type Sub = { readonly type: number; readonly made: readonly Uint8Array[]; readonly old: number };
  const list = u16(8), lookups = Array.from({ length: u16(list) }, (_, i) => {
    const at = list + u16(list + 2 + i * 2), type = u16(at), flag = u16(at + 2), count = u16(at + 4);
    const subs = Array.from({ length: count }, (_, k): Sub => {
      const sub = at + u16(at + 6 + k * 2), extended = type === EXTENSION, inner = extended ? u16(sub + 2) : type, old = extended ? sub + v.getUint32(sub + 4) : sub;
      return { type: inner, old, made: inner >= 1 && !reuse(inner) ? pieces(inner, old) : [] };
    });
    return { type, flag, subs, stubs: subs.reduce((n, x) => n + (x.made.length || Number(reuse(x.type))), 0), markSet: flag & MARK_SET ? u16(at + 6 + count * 2) : null };
  });
  const header = u16(2) >= 1 ? 14 : 10, sizes = lookups.map((l) => 6 + l.stubs * 10 + (l.markSet === null ? 0 : 2));
  const front = header + 2 + lookups.length * 2 + sizes.reduce((n, x) => n + x, 0), behind = front + gpos.length + (gpos.length & 1);
  const news = lookups.flatMap((l) => l.subs.flatMap((x) => x.made));
  const full = new Uint8Array(behind + news.reduce((n, x) => n + x.length + (x.length & 1), 0)), w = view(full);
  const near = (at: number) => (at > 0xffff ? fail("the lookups no longer fit 16-bit offsets") : at);
  full.set(gpos.subarray(0, header));
  full.set(gpos, front);
  for (const k of [4, 6]) if (u16(k)) w.setUint16(k, near(u16(k) + front));
  w.setUint16(8, header);
  if (header === 14 && v.getUint32(10)) w.setUint32(10, v.getUint32(10) + front);
  w.setUint16(header, lookups.length);
  let at = header + 2 + lookups.length * 2, tail = behind;
  lookups.forEach((l, i) => {
    w.setUint16(header + 2 + i * 2, near(at - header));
    w.setUint16(at, l.stubs ? EXTENSION : l.type); w.setUint16(at + 2, l.flag); w.setUint16(at + 4, l.stubs);
    if (l.markSet !== null) w.setUint16(at + 6 + l.stubs * 2, l.markSet);
    let k = 0;
    const stubsAt = at + sizes[i]! - l.stubs * 8;
    const point = (type: number, to: number) => {
      const stub = stubsAt + k * 8;
      w.setUint16(at + 6 + k * 2, near(stub - at));
      w.setUint16(stub, 1); w.setUint16(stub + 2, type); w.setUint32(stub + 4, to - stub);
      k++;
    };
    for (const x of l.subs) {
      if (reuse(x.type)) point(x.type, x.old + front);
      for (const bytes of x.made) { full.set(bytes, tail); point(x.type, tail); tail += bytes.length + (bytes.length & 1); }
    }
    at += sizes[i]!;
  });
  return full;
}

function popcount(x: number): number {
  let n = 0;
  for (let b = x & 0xff; b; b >>= 1) n += b & 1;
  return n;
}
