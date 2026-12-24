/**
 * New glyphs drawn from a font's own, for every place its sliders reach at once. Each number is a list: its value at the
 * font's default, then at each master (the peak of each variation of the glyphs drawn from). A shape worked out with such
 * lists has the same points everywhere, so it can be written as one glyph that varies as the font does.
 */
import { flatten } from "./flatten";
import { outline, type Glyph } from "./glyf";
import type { Written } from "./gvar";
import { order } from "./masters";
import { advanceOffset } from "./newaxes";
import { view } from "./sfnt";
import { scalar, type Tuple } from "./variation";

/** A number everywhere: at the default, then at each master. */
export type V = readonly number[];
export type Dot = { readonly x: V; readonly y: V; readonly on: boolean };
/** An outline everywhere, contour by contour. */
export type Drawn = readonly (readonly Dot[])[];
/** A glyph of the font everywhere. */
export type Own = { readonly drawn: Drawn; readonly advance: V };

/** `f` worked out everywhere. */
export const every = (f: (...n: number[]) => number, ...of: readonly V[]): V => of[0]!.map((_, i) => f(...of.map((v) => v[i]!)));

/** A drawing moved, wholly or where `picks` holds at the default. */
export const moved = (d: Drawn, x: V | null, y: V | null, picks: (x: number, y: number) => boolean = () => true): Drawn =>
  d.map((c) => c.map((p) => (picks(p.x[0]!, p.y[0]!) ? { on: p.on, x: x ? every((a, b) => a + b, p.x, x) : p.x, y: y ? every((a, b) => a + b, p.y, y) : p.y } : p)));

export type Reach = { readonly l: V; readonly r: V; readonly b: V; readonly t: V };
/** How far a drawing reaches everywhere: the places of the points that lie outermost at the default. */
export function reach(d: Drawn): Reach {
  const all = d.flat(), most = (better: (a: number, b: number) => boolean, of: (p: Dot) => V) => of(all.reduce((k, p) => (better(of(p)[0]!, of(k)[0]!) ? p : k)));
  return { l: most((a, b) => a < b, (p) => p.x), r: most((a, b) => a > b, (p) => p.x), b: most((a, b) => a < b, (p) => p.y), t: most((a, b) => a > b, (p) => p.y) };
}

type Region = Pick<Tuple, "peak" | "start" | "end">;

/**
 * The masters of the glyphs named, and those glyphs at each; `read` gives null for one the font draws in a way that
 * cannot be taken apart. `places`: where on the axes each is, as the font counts them (F2Dot14, after avar).
 */
export function masters(tables: Map<string, Uint8Array>, gids: readonly number[]): { places: readonly (readonly number[])[]; read: (gid: number) => Own | null; same: (n: number) => V; written: (d: Drawn, advance: V) => { glyph: Glyph; advance: number; tuples: Written[] } } {
  const gvar = tables.get("gvar"), hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!), axes = gvar ? view(gvar).getUint16(4) : 0;
  const flat = new Map([...new Set(gids)].map((g) => {
    const plain = gvar ? null : outline(tables, g);
    return [g, gvar ? flatten(tables, gvar, g) : plain && { glyph: plain, tuples: [] as Tuple[] }] as const;
  }));
  const regions: Region[] = [], known = new Set<string>();
  for (const f of flat.values()) for (const { peak, start, end } of f?.tuples ?? []) {
    const key = `${peak}|${start}|${end}`;
    if (!known.has(key)) { known.add(key); regions.push({ peak, start, end }); }
  }
  const weight = (at: Region, of: Region) => scalar({ ...of, points: null, dx: [], dy: [] }, at.peak);
  const at: (Region | null)[] = [null, ...regions];

  const read = (gid: number): Own | null => {
    const f = flat.get(gid);
    if (!f) return null;
    const n = f.glyph.points.length;
    // Every point's moves at each master, a list of numbers for each: letters of many small pieces have hundreds of thousands.
    const moves = at.map((m) => {
      const x = new Float64Array(n + 2), y = new Float64Array(n);
      for (const t of m ? f.tuples : []) {
        const w = scalar(t, m!.peak);
        if (!w) continue;
        for (let i = 0; i < n; i++) { x[i]! += w * t.dx[i]!; y[i]! += w * t.dy[i]!; }
        x[n]! += w * (t.dx[n] ?? 0); x[n + 1]! += w * (t.dx[n + 1] ?? 0);
      }
      return { x, y };
    });
    const dots = f.glyph.points.map((p, i): Dot => ({ on: p.on, x: moves.map((m) => p.x + m.x[i]!), y: moves.map((m) => p.y + m.y[i]!) }));
    // A glyph starts where its first phantom point is, which a variation may move.
    const wide = hmtx.getUint16(advanceOffset(hhea, gid)), origin = moves.map((m) => m.x[n]!), advance = moves.map((m) => wide + m.x[n + 1]! - m.x[n]!);
    let first = 0;
    const contours = f.glyph.ends.map((last) => { const c = dots.slice(first, last + 1); first = last + 1; return c; });
    return { drawn: moved(contours, every((o) => -o, origin), null), advance };
  };

  /** Each number's variations: a master takes what those reaching its place leave missing there. */
  const weights = regions.map((m) => regions.map((u) => weight(m, u))), turns = order(weights), reaching = weights.map((row, m) => row.flatMap((w, u) => (u !== m && w ? [{ u, w }] : [])));
  const deltas = (v: V, base: number): number[] => {
    const out = regions.map(() => 0);
    for (const m of turns) { let left = v[m + 1]! - base; for (const { u, w } of reaching[m]!) left -= w * out[u]!; out[m] = Math.round(left); }
    return out;
  };
  const written = (d: Drawn, advance: V) => {
    const points = d.flat(), ends: number[] = [];
    for (const c of d) ends.push((ends.at(-1) ?? -1) + c.length);
    const glyph: Glyph = { points: points.map((p) => ({ x: Math.round(p.x[0]!), y: Math.round(p.y[0]!), on: p.on })), ends }, wide = Math.round(advance[0]!);
    const dx = points.map((p, i) => deltas(p.x, glyph.points[i]!.x)), dy = points.map((p, i) => deltas(p.y, glyph.points[i]!.y)), more = deltas(advance, wide);
    const tuples = regions.flatMap((m, k): Written[] => {
      const x = [...dx.map((v) => v[k]!), 0, more[k]!, 0, 0], y = [...dy.map((v) => v[k]!), 0, 0, 0, 0];
      return x.some((v) => v) || y.some((v) => v) ? [{ ...m, points: null, dx: x, dy: y }] : [];
    });
    return { glyph, advance: wide, tuples: axes ? tuples : [] };
  };
  return { places: at.map((m) => m?.peak ?? Array.from({ length: axes }, () => 0)), read, same: (n) => at.map(() => n), written };
}
