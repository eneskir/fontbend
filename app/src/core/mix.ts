/**
 * Letters taken from another font: each chosen character's glyph is replaced by the donor's,
 * scaled so a small letter takes this font's x-height and a capital its cap height (by the em
 * when either font lacks them), so it sits in a line of this font's letters. Where the donor has an axis of the same tag, the letter follows it:
 * the donor is drawn at this font's default and at each end of that axis (clamped to the donor's
 * range), and the differences become this font's tuples on that axis. An axis only one of them
 * has leaves the letter as the donor's default draws it. Where both have a weight axis, the donor is drawn
 * that many units heavier or lighter so its l's stem, scaled, matches this font's l at the default.
 *
 * The letter keeps the donor's advance, except in a monospaced font or a glyph past the font's
 * own advances, where it is centred in the old one, as wide as that is at each end of an axis; a font whose
 * slider brings its letters to one width takes it there the same way. Composites that use the glyph (á on a) follow
 * it; kerning, alternates and HVAR's advances of the old letter do not, so HVAR goes.
 */
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import type { Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { advanceOffset, fvarTags, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple } from "./transform";
import { ONE_WIDTH } from "./spacing";
import { stemAt } from "./stem";
import { deltasFor, normalizer, scalar, variableGlyph, type Tuple } from "./variation";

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

/** The l's stem at mid x-height of `font`, times `scale`, as a function of axis values; null without an l or an x-height. */
function lStem(font: Uint8Array, xHeight: number | undefined, scale: number): ((values: Readonly<Record<string, number>>) => number | null) | null {
  const l = xHeight ? variableGlyph(font, 0x6c) : null;
  if (!l) return null;
  return (values) => {
    const w = stemAt(l(values), xHeight! / 2);
    return w === null ? null : w * scale;
  };
}

/**
 * How many weight units the donor is drawn off this font's value so the strokes match: the donor weight whose
 * scaled l stem is nearest this font's at its default, less that default. 0 when either has no weight axis or l.
 */
function weightOffset(target: Uint8Array, axes: readonly Axis[], own: { x: number } | null, donor: Uint8Array, daxes: readonly Axis[], theirs: { x: number } | null, scale: number): number {
  const w = axes.find((a) => a.tag === "wght"), dw = daxes.find((a) => a.tag === "wght");
  if (!w || !dw) return 0;
  const goal = lStem(target, own?.x, 1)?.({}) ?? null, stem = lStem(donor, theirs?.x, scale);
  if (goal === null || !stem) return 0;
  const at = (v: number) => stem({ wght: v });
  let lo = dw.min, hi = dw.max;
  const low = at(lo), high = at(hi);
  if (low === null || high === null || high <= low) return 0;
  if (goal <= low || goal >= high) return (goal <= low ? lo : hi) - w.def;
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2, s = at(mid);
    if (s === null) return 0;
    if (s < goal) lo = mid; else hi = mid;
  }
  return Math.round((lo + hi) / 2) - w.def;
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
  const metrics = view(hhea).getUint16(34), sharing = metrics < view(need("maxp")).getUint16(4), own = heights(tables), place = normalizer(tables);
  /** A glyph's own advance at some axis values. */
  const advanceOf = (g: number) => {
    const plain = view(hmtx).getUint16(advanceOffset(hhea, g)), f = flatten(tables, gvar, g), n = f?.glyph.points.length ?? 0;
    return (values: Readonly<Record<string, number>>) => {
      const coords = place(values);
      return (f?.tuples ?? []).reduce((w, t) => w + scalar(t, coords) * (phantom(t, n, 1) - phantom(t, n, 0)), plain);
    };
  };
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples = new Map<number, Written[]>(), advances = new Map<number, number>();

  for (const donor of donors) {
    const d = readTables(donor.bytes);
    const dfvar = d.get("fvar"), dgvar = d.get("gvar"), dcmap = d.get("cmap"), dhead = d.get("head"), dhmtx = d.get("hmtx"), dhhea = d.get("hhea");
    if (!dfvar || !dgvar || !dcmap || !dhead || !dhmtx || !dhhea) continue;
    const dmap = glyphMap(dcmap), daxes = axesOf(dfvar), norm = normalizer(d);
    const byEm = em / view(dhead).getUint16(18), theirs = heights(d);
    const heavier = weightOffset(target, axes, own, donor.bytes, daxes, theirs, own && theirs ? own.x / theirs.x : byEm);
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
        const coords = norm(Object.fromEntries(daxes.map((a) => [a.tag, Math.min(a.max, Math.max(a.min, a.tag in values ? values[a.tag]! + (a.tag === "wght" ? heavier : 0) : a.def))])));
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
      // The last width written out is that of every glyph after it too.
      const keep = fixed || g >= metrics - Number(sharing), old = advanceOf(g);
      /** The letter where it stands: in the old advance, or on the way to it as the slider that brings letters to one width moves. */
      const standing = (values: Readonly<Record<string, number>>): Drawn => {
        const s = at(values), share = keep ? 1 : Math.min(1, Math.max(0, values[ONE_WIDTH] ?? 0)), by = share && share * (old(values) - s.advance);
        return { xs: s.xs.map((x) => x + by / 2), ys: s.ys, advance: s.advance + by };
      };
      const base = standing(defaults), wide = Math.round(base.advance);
      const glyph: Glyph = { points: base.xs.map((x, i) => ({ x: Math.round(x), y: Math.round(base.ys[i]!), on: f.glyph.points[i]!.on })), ends: f.glyph.ends };
      const written: Written[] = [];
      type Move = { k: number; sign: number; end: number; dx: number[]; dy: number[]; da: number };
      const moves = axes.flatMap((a, k) => ([[1, a.max], [-1, a.min]] as const).filter(([, end]) => end !== a.def).map(([sign, end]): Move => {
        const e = standing({ ...defaults, [a.tag]: end });
        return { k, sign, end, dx: e.xs.map((x, i) => Math.round(x) - glyph.points[i]!.x), dy: e.ys.map((y, i) => Math.round(y) - glyph.points[i]!.y), da: Math.round(e.advance) - wide };
      }));
      const add = (of: readonly Move[], dx: number[], dy: number[], da: number) => {
        if (dx.every((x) => !x) && dy.every((y) => !y) && !da) return;
        written.push({ peak: axes.map((_, j) => (of.find((m) => m.k === j)?.sign ?? 0) * ONE), start: null, end: null, points: null, dx: [...dx, 0, da, 0, 0], dy: [...dy, 0, 0, 0, 0] });
      };
      for (const m of moves) add([m], m.dx, m.dy, m.da);
      // On the way to one width, what another axis adds to the advance fades: said where both stand at their ends.
      if (!keep) for (const one of moves.filter((m) => axes[m.k]!.tag === ONE_WIDTH)) for (const m of moves.filter((o) => o.k !== one.k)) {
        const e = standing({ ...defaults, [ONE_WIDTH]: one.end, [axes[m.k]!.tag]: m.end });
        add([one, m], e.xs.map((x, i) => Math.round(x) - glyph.points[i]!.x - one.dx[i]! - m.dx[i]!), e.ys.map((y, i) => Math.round(y) - glyph.points[i]!.y - one.dy[i]! - m.dy[i]!), Math.round(e.advance) - wide - one.da - m.da);
      }
      const data = encodeSimple(glyph, true);
      replaced.set(g, { data, lsb: view(data).getInt16(2) });
      tuples.set(g, written);
      if (!keep) advances.set(g, wide);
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

