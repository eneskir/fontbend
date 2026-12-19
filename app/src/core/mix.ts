/**
 * Letters taken from another font: each chosen character's glyph is replaced by the donor's,
 * scaled so a small letter takes this font's x-height and a capital its cap height (by the em
 * when either font lacks them), so it sits in a line of this font's letters. Where the donor has an axis of the same tag, the letter follows it:
 * the donor is drawn at this font's default and at each end of that axis (clamped to the donor's
 * range), and the differences become this font's tuples on that axis. An axis only one of them
 * has leaves the letter as the donor's default draws it.
 *
 * The letter keeps the donor's advance, except in a monospaced font or a glyph past the font's
 * own advances, where it is centred in the old one. Composites that use the glyph (á on a) follow
 * it; kerning, alternates and HVAR's advances of the old letter do not, so HVAR goes.
 */
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import type { Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { advanceOffset, fvarTags, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple } from "./transform";
import { deltasFor, normalizer, scalar, type Tuple } from "./variation";

const ONE = 16384;

/** The donor's letters for some characters of this font. */
export type Donor = { readonly bytes: Uint8Array; readonly chars: string };

type Axis = { tag: string; min: number; def: number; max: number };

/** x-height and cap height from OS/2 (version 2 on), or null. */
function heights(t: ReadonlyMap<string, Uint8Array>): { x: number; cap: number } | null {
  const os2 = t.get("OS/2");
  if (!os2 || os2.length < 90 || view(os2).getUint16(0) < 2) return null;
  const x = view(os2).getInt16(86), cap = view(os2).getInt16(88);
  return x > 0 && cap > 0 ? { x, cap } : null;
}

/** Which height a character is drawn to: its x-height, its cap height, or neither. */
const caseOf = (c: string): "x" | "cap" | null => (c.toLowerCase() === c && c.toUpperCase() !== c ? "x" : c.toUpperCase() === c && c.toLowerCase() !== c ? "cap" : null);

function axesOf(fvar: Uint8Array): Axis[] {
  const v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  return fvarTags(fvar).map((tag, k) => ({ tag, min: v.getInt32(at + k * size + 4) / 65536, def: v.getInt32(at + k * size + 8) / 65536, max: v.getInt32(at + k * size + 12) / 65536 }));
}

/** A phantom point's x delta (0 left, 1 right). */
function phantom(t: Tuple, n: number, which: 0 | 1): number {
  if (!t.points) return t.dx[n + which] ?? 0;
  const i = t.points.indexOf(n + which);
  return i < 0 ? 0 : t.dx[i]!;
}

/** The donor's letter at some axis values: its points from its origin, and its advance. */
type Drawn = { xs: number[]; ys: number[]; advance: number };

export function mixLetters(target: Uint8Array, donors: readonly Donor[]): Uint8Array {
  if (!donors.some((d) => d.chars)) return target;
  const tables = readTables(target);
  const need = (tag: string) => tables.get(tag) ?? (() => { throw new Error(`mixLetters: no ${tag} table`); })();
  const fvar = need("fvar"), gvar = need("gvar"), hhea = need("hhea"), hmtx = need("hmtx");
  const axes = axesOf(fvar), em = view(need("head")).getUint16(18), map = glyphMap(need("cmap"));
  const fixed = tables.has("post") && view(tables.get("post")!).getUint32(12) !== 0;
  const metrics = view(hhea).getUint16(34), own = heights(tables);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples = new Map<number, Written[]>(), advances = new Map<number, number>();

  for (const donor of donors) {
    const d = readTables(donor.bytes);
    const dfvar = d.get("fvar"), dgvar = d.get("gvar"), dcmap = d.get("cmap"), dhead = d.get("head"), dhmtx = d.get("hmtx"), dhhea = d.get("hhea");
    if (!dfvar || !dgvar || !dcmap || !dhead || !dhmtx || !dhhea) continue;
    const dmap = glyphMap(dcmap), daxes = axesOf(dfvar), norm = normalizer(d);
    const byEm = em / view(dhead).getUint16(18), theirs = heights(d);
    for (const c of new Set(donor.chars)) {
      const kind = caseOf(c);
      const scale = own && theirs && kind ? own[kind] / theirs[kind] : byEm;
      const g = map.get(c.codePointAt(0)!), dg = dmap.get(c.codePointAt(0)!);
      if (g === undefined || dg === undefined) continue;
      const f = flatten(d, dgvar, dg);
      if (!f || !f.glyph.points.length) continue;
      const n = f.glyph.points.length;
      const deltas = f.tuples.map((t) => deltasFor(t, f.glyph));
      const width = view(dhmtx).getUint16(advanceOffset(dhhea, dg));
      /** The donor at this font's values, each clamped to the donor's range. */
      const at = (values: Readonly<Record<string, number>>): Drawn => {
        const coords = norm(Object.fromEntries(daxes.map((a) => [a.tag, Math.min(a.max, Math.max(a.min, values[a.tag] ?? a.def))])));
        const xs = f.glyph.points.map((p) => p.x), ys = f.glyph.points.map((p) => p.y);
        let left = 0, right = width;
        f.tuples.forEach((t, k) => {
          const s = scalar(t, coords);
          if (!s) return;
          for (let i = 0; i < n; i++) { xs[i]! += s * deltas[k]![0][i]!; ys[i]! += s * deltas[k]![1][i]!; }
          left += s * phantom(t, n, 0); right += s * phantom(t, n, 1);
        });
        return { xs: xs.map((x) => (x - left) * scale), ys: ys.map((y) => y * scale), advance: (right - left) * scale };
      };
      const defaults = Object.fromEntries(axes.map((a) => [a.tag, a.def]));
      const base = at(defaults);
      // Kept advance: the letter centred in the old one, at every axis value.
      const keep = fixed || g >= metrics;
      const old = view(hmtx).getUint16(advanceOffset(hhea, g));
      const shift = (s: Drawn) => (keep ? (old - s.advance) / 2 : 0);
      const glyph: Glyph = { points: base.xs.map((x, i) => ({ x: Math.round(x + shift(base)), y: Math.round(base.ys[i]!), on: f.glyph.points[i]!.on })), ends: f.glyph.ends };
      const written: Written[] = [];
      axes.forEach((a, k) => {
        if (!daxes.some((x) => x.tag === a.tag)) return;
        for (const [sign, end] of [[1, a.max], [-1, a.min]] as const) {
          if (end === a.def) continue;
          const e = at({ ...defaults, [a.tag]: end });
          const dx = e.xs.map((x, i) => Math.round(x + shift(e)) - glyph.points[i]!.x), dy = e.ys.map((y, i) => Math.round(y) - glyph.points[i]!.y);
          const da = keep ? 0 : Math.round(e.advance) - Math.round(base.advance);
          if (dx.every((x) => !x) && dy.every((y) => !y) && !da) continue;
          const peak = axes.map((_, j) => (j === k ? sign * ONE : 0));
          written.push({ peak, start: null, end: null, points: null, dx: [...dx, 0, da, 0, 0], dy: [...dy, 0, 0, 0, 0] });
        }
      });
      const data = encodeSimple(glyph, true);
      replaced.set(g, { data, lsb: view(data).getInt16(2) });
      tuples.set(g, written);
      if (!keep) advances.set(g, Math.round(base.advance));
    }
  }
  if (!replaced.size) return target;
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  const metricsOut = out.get("hmtx")!;
  for (const [g, adv] of advances) view(metricsOut).setUint16(advanceOffset(hhea, g), adv);
  out.set("gvar", widenGvar(gvar, 0, new Map(), tuples));
  for (const tag of ["HVAR", "VVAR"]) out.delete(tag);
  return writeFont(target, out);
}

