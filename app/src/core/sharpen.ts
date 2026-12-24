/**
 * Instructions that keep small text sharp on Windows. A letter a few pixels high has its flat edges between two rows
 * of pixels, which draws each as two grey rows; TrueType instructions move them onto one. Only heights change (Windows
 * draws finer than a pixel sideways): the letters' shared heights come first, so o and x stand on one line, then the
 * strokes that end there, then the strokes between, such as the bar of e. All other points go along. In a variable
 * font the heights vary with the sliders (cvar), and the rest is measured on the letter as it is drawn.
 */
import { glyphMap } from "./cmap";
import { glyphData, parseGlyph, rings, type Glyph } from "./glyf";
import { writeGlyphs } from "./newaxes";
import { view } from "./sfnt";
import { deltasFor, readTuples, type Tuple } from "./variation";

/** A height many letters end at: a flat end and, a little past it, a round one. */
type Height = { readonly top: boolean; readonly flat: string; readonly round: string };
const HEIGHTS: readonly Height[] = [
  { top: false, flat: "HIhxnzlE", round: "oOeCcS0" },
  { top: true, flat: "xzvuwy", round: "oecsan" },
  { top: true, flat: "HIEZTF", round: "OCGSQ" },
  { top: true, flat: "bdhkl", round: "f" },
  { top: true, flat: "1457", round: "03689" },
  { top: false, flat: "pq", round: "gjy" },
];
/** How far from a height an edge still counts as ending there, and how far apart points of one flat edge may lie, in ems. */
const NEAR = 0.006, FLAT = 0.002;
/** A flat edge shorter than this is a corner. */
const SHORT = 0.02;
/** The thickest a stroke may be to be kept whole pixels thick. */
const THICK = 0.28;
/** A letter of more values than this, a pattern rather than strokes, is left as drawn. */
const MOST = 1000;
/** The most outlines an n or an o may have. */
const PIECES = 6;
/** Past this many pixels an em, letters are drawn as they are. */
const LARGE = 100;

/** A level piece of a glyph's outline: its points, height and reach. `top`: the ink lies under it. `corner`: a point such as the foot of v, which is no side of a stroke. `inside`: other ink lies over it, as at the head of a T's stem. */
type Edge = { readonly points: readonly number[]; readonly y: number; readonly l: number; readonly r: number; readonly top: boolean; readonly corner: boolean; readonly inside: boolean };

/** How many times the outlines go round a place, measured along their points. */
function turnsAt(glyph: Glyph, all: readonly (readonly number[])[], x: number, y: number): number {
  let n = 0;
  for (const ring of all) for (let i = 0; i < ring.length; i++) {
    const a = glyph.points[ring[i]!]!, b = glyph.points[ring[(i + 1) % ring.length]!]!;
    if (a.y <= y === b.y <= y || a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x) <= x) continue;
    n += a.y <= y ? 1 : -1;
  }
  return n;
}

/** The level edges and round ends of a glyph; `turn` is -1 in a font whose outlines run the other way round. */
function edgesOf(glyph: Glyph, em: number, turn: number): Edge[] {
  const out: Edge[] = [], { points } = glyph, flat = FLAT * em, all = rings(glyph);
  for (const ring of all) {
    const n = ring.length, at = (i: number) => points[ring[((i % n) + n) % n]!]!;
    if (n < 3) continue;
    // Starts where a run does, so none is cut in two.
    const start = ring.findIndex((_, i) => Math.abs(at(i).y - at(i - 1).y) > flat);
    if (start < 0) continue;
    for (let i = 0; i < n;) {
      let k = 1;
      while (k < n && Math.abs(at(start + i + k).y - at(start + i).y) <= flat) k++;
      const run = Array.from({ length: k }, (_, j) => start + i + j), before = at(run[0]! - 1), after = at(run.at(-1)! + 1), { y } = at(run[0]!);
      i += k;
      const peak = before.y < y === after.y < y, straight = run.some((j, m) => m + 1 < k && at(j).on && at(j + 1).on && Math.abs(at(j + 1).x - at(j).x) >= SHORT * em);
      if (!straight && !(peak && (k > 1 || at(run[0]!).on))) continue;
      const xs = run.map((j) => at(j).x), way = k > 1 && Math.abs(xs.at(-1)! - xs[0]!) >= 1 ? xs.at(-1)! - xs[0]! : after.x - before.x;
      if (!way) continue;
      const x = straight ? (Math.min(...xs) + Math.max(...xs)) / 2 + 0.5 : xs[xs.length >> 1]! + 0.5;
      const inside = all.length > 1 && turnsAt(glyph, all, x, y + 2 * flat) !== 0 && turnsAt(glyph, all, x, y - 2 * flat) !== 0;
      const reach = straight ? xs : [...xs, (before.x + xs[0]!) / 2, (after.x + xs.at(-1)!) / 2];
      out.push({ points: run.map((j) => ring[((j % n) + n) % n]!), y, l: Math.min(...reach), r: Math.max(...reach), top: way * turn > 0, corner: k === 1, inside });
    }
  }
  return out;
}

const PUSHB = 0xb0, NPUSHB = 0x40, NPUSHW = 0x41, SRP0 = 0x10, SRP1 = 0x11, SRP2 = 0x12, SLOOP = 0x17, ALIGNRP = 0x3c, IP = 0x39, IUP_Y = 0x30, SVTCA_Y = 0x00, MDAP_ROUND = 0x2f, MIAP = 0x3e, CALL = 0x2b;

/** Values for the stack, the last on top. */
function push(values: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length;) {
    const wide = values[i]! > 255 || values[i]! < 0;
    let k = i;
    while (k < values.length && k - i < 255 && (values[k]! > 255 || values[k]! < 0) === wide) k++;
    const part = values.slice(i, k);
    if (wide) out.push(NPUSHW, part.length, ...part.flatMap((v) => [(v >> 8) & 255, v & 255]));
    else out.push(...(part.length <= 8 ? [PUSHB + part.length - 1] : [NPUSHB, part.length]), ...part);
    i = k;
  }
  return out;
}

/** A program whose values are all pushed first, as each instruction takes them. */
class Program {
  private readonly code: number[] = [SVTCA_Y];
  private readonly taken: number[] = [];
  do(op: number, ...values: number[]) { this.code.push(op); this.taken.push(...values); }
  /** The other points of an edge onto the first, which was just moved and is the reference. */
  along(points: readonly number[]) {
    if (!points.length) return;
    if (points.length > 1) this.do(SLOOP, points.length);
    this.do(ALIGNRP, ...points);
  }
  get stack() { return this.taken.length; }
  get bytes(): Uint8Array { return Uint8Array.from([...push([...this.taken].reverse()), ...this.code, IUP_Y]); }
}

/** One glyph's instructions; null when it has no level edge. `heights`: each value's place in cvt and whether it is a top. */
function programOf(glyph: Glyph, em: number, turn: number, heights: readonly { readonly cvt: number; readonly value: number; readonly top: boolean; readonly lo: number; readonly hi: number }[]): Program | null {
  const found = edgesOf(glyph, em, turn), edges = found.filter((e) => !e.inside), near = NEAR * em, flat = FLAT * em;
  if (!edges.length) return null;
  const program = new Program();
  /** The edges as one: what is level at one height moves as one. */
  type Group = { readonly y: number; readonly top: boolean; readonly corner: boolean; readonly edges: Edge[]; readonly points: number[]; done: boolean };
  const groups: Group[] = [];
  for (const e of [...edges].sort((a, b) => a.y - b.y)) {
    const g = groups.find((o) => o.top === e.top && o.corner === e.corner && Math.abs(o.y - e.y) <= flat);
    if (g) { g.edges.push(e); g.points.push(...e.points); } else groups.push({ y: e.y, top: e.top, corner: e.corner, edges: [e], points: [...e.points], done: false });
  }
  const over = (a: Edge, b: Edge) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0;
  /** The other side of the stroke an edge is on. */
  const across = (g: Group): Group | null => {
    let best: Group | null = null;
    if (g.corner) return null;
    for (const e of g.edges) {
      const facing = groups.filter((o) => o !== g && !o.corner && (g.top ? o.y < g.y : o.y > g.y) && Math.abs(o.y - g.y) <= THICK * em && o.edges.some((x) => over(e, x)));
      const first = facing.reduce<Group | null>((a, b) => (!a || Math.abs(b.y - g.y) < Math.abs(a.y - g.y) ? b : a), null);
      if (first && first.top !== g.top && (!best || Math.abs(first.y - g.y) < Math.abs(best.y - g.y))) best = first;
    }
    return best;
  };
  const stroke = (from: Group, to: Group) => { program.do(SRP0, from.points[0]!); program.do(CALL, 0, from.points[0]!, to.points[0]!); program.along(to.points.slice(1)); to.done = true; };
  const placed: Group[] = [];
  for (const g of groups) {
    const h = heights.filter((x) => x.top === g.top && g.y >= x.lo - near && g.y <= x.hi + near).reduce<(typeof heights)[number] | null>((a, b) => (!a || Math.abs(b.value - g.y) < Math.abs(a.value - g.y) ? b : a), null);
    if (!h) continue;
    program.do(MIAP, h.cvt, g.points[0]!); program.along(g.points.slice(1));
    g.done = true; placed.push(g);
  }
  for (const g of [...placed]) { const other = across(g); if (other && !other.done) { stroke(g, other); placed.push(other); } }
  for (const g of groups) {
    if (g.done || g.top) continue;
    const other = across(g);
    if (!other || other.done || across(other) !== g) continue;
    const under = placed.filter((p) => p.y < g.y).reduce<Group | null>((a, b) => (!a || b.y > a.y ? b : a), null), above = placed.filter((p) => p.y > other.y).reduce<Group | null>((a, b) => (!a || b.y < a.y ? b : a), null);
    if (under && above) { program.do(SRP1, under.points[0]!); program.do(SRP2, above.points[0]!); program.do(IP, g.points[0]!); }
    program.do(MDAP_ROUND, g.points[0]!); program.along(g.points.slice(1));
    g.done = true; stroke(g, other); placed.push(g, other);
  }
  // What other ink covers keeps its place in it.
  if (placed.length > 1) for (const e of found) {
    if (!e.inside) continue;
    const under = placed.reduce((a, b) => (b.y <= e.y && (a.y > e.y || b.y > a.y) ? b : a)), above = placed.reduce((a, b) => (b.y >= e.y && (a.y < e.y || b.y < a.y) ? b : a));
    if (under.y < e.y && above.y > e.y) { program.do(SRP1, under.points[0]!); program.do(SRP2, above.points[0]!); for (const p of e.points) program.do(IP, p); }
  }
  return placed.length ? program : null;
}

/** A letter made of parts, without instructions left over from the font's own, which would call its functions. */
function partsOnly(data: Uint8Array): Uint8Array {
  const WORDS = 1, SCALE = 8, MORE = 0x20, XY_SCALE = 0x40, TWO_BY_TWO = 0x80, INSTRUCTIONS = 0x100;
  if (data.length < 10 || view(data).getInt16(0) >= 0) return data;
  let at = 10, any = false;
  const out = data.slice();
  for (let flags = MORE; flags & MORE;) {
    flags = view(data).getUint16(at);
    if (flags & INSTRUCTIONS) { any = true; view(out).setUint16(at, flags & ~INSTRUCTIONS); }
    at += 4 + (flags & WORDS ? 4 : 2) + (flags & SCALE ? 2 : flags & XY_SCALE ? 4 : flags & TWO_BY_TWO ? 8 : 0);
  }
  return any ? out.slice(0, at) : data;
}

/** Whether a font is without instructions, which Fontbend's changes leave none of, and has TrueType outlines. */
export const canSharpen = (tables: ReadonlyMap<string, Uint8Array>): boolean => tables.has("glyf") && tables.has("cmap") && !tables.has("fpgm") && !tables.has("cvt ");

/** The tables with instructions for every letter; as they are for a font that has its own, or no letter to take its heights from. */
export function sharpen(tables: Map<string, Uint8Array>): Map<string, Uint8Array> {
  if (!canSharpen(tables)) return tables;
  const map = glyphMap(tables.get("cmap")!), em = view(tables.get("head")!).getUint16(18), gvar = tables.get("gvar"), count = view(tables.get("maxp")!).getUint16(4);
  const simple = (g: number) => { const data = glyphData(tables, g); return data && data.length > 10 && view(data).getInt16(0) > 0 ? parseGlyph(data) : null; };
  const area = (g: Glyph) => rings(g).map((r) => r.reduce((n, i, k) => { const a = g.points[i]!, b = g.points[r[(k + 1) % r.length]!]!; return n + a.x * b.y - b.x * a.y; }, 0)).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
  // Letters built of many small pieces, such as Handjet's, have no strokes to keep whole.
  if ([..."no"].some((c) => { const g = map.get(c.codePointAt(0)!), glyph = g === undefined ? null : simple(g); return glyph && rings(glyph).length > PIECES; })) return tables;
  const likely = [..."HnolI"].flatMap((c) => { const g = map.get(c.codePointAt(0)!), glyph = g === undefined ? null : simple(g); return glyph ? [area(glyph)] : []; });
  const turn = likely.filter((a) => a > 0).length > likely.length / 2 ? -1 : 1;
  const cvt: { value: number; tuples: { t: Tuple; by: number }[] }[] = [], heights: { cvt: number; value: number; top: boolean; lo: number; hi: number }[] = [], pairs: [number, number][] = [];
  for (const { top, flat, round } of HEIGHTS) {
    /** The middle one of the letters' ends, with the point that makes it. */
    const end = (chars: string) => {
      const all = [...chars].flatMap((c) => {
        const gid = map.get(c.codePointAt(0)!), glyph = gid === undefined ? null : simple(gid);
        if (!glyph || gid === undefined) return [];
        const at = glyph.points.reduce((a, p, i) => ((top ? p.y > glyph.points[a]!.y : p.y < glyph.points[a]!.y) ? i : a), 0);
        return [{ gid, glyph, at, y: glyph.points[at]!.y }];
      }).sort((a, b) => a.y - b.y);
      return all[all.length >> 1] ?? null;
    };
    const f = end(flat) ?? end(round), o = end(round) ?? f;
    if (!f || !o || Math.abs(f.y - o.y) > 0.05 * em) continue;
    // Figures as tall as capitals, and ascenders too, share their height.
    if (heights.some((h) => h.top === top && Math.abs(h.value - f.y) <= NEAR * em)) continue;
    const put = (e: typeof f) => cvt.push({ value: e.y, tuples: gvar ? readTuples(gvar, e.gid, e.glyph.points.length + 4).map((t) => ({ t, by: Math.round(deltasFor(t, e.glyph)[1][e.at]!) })) : [] }) - 1;
    const pair: [number, number] = [put(f), put(o)], lo = Math.min(f.y, o.y), hi = Math.max(f.y, o.y);
    pairs.push(pair);
    heights.push({ cvt: pair[0], value: f.y, top, lo, hi }, { cvt: pair[1], value: o.y, top, lo, hi });
  }
  if (!heights.length) return tables;
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>();
  let stack = 8, longest = 0;
  for (let g = 0; g < count; g++) {
    const data = glyphData(tables, g), glyph = simple(g), found = glyph && programOf(glyph, em, turn, heights), program = found && found.stack <= MOST ? found : null;
    if (!data) continue;
    if (!glyph) { const bare = partsOnly(data); if (bare !== data) replaced.set(g, { data: bare, lsb: 0 }); continue; }
    const bytes = program?.bytes ?? new Uint8Array(0), at = 10 + 2 * view(data).getInt16(0), old = view(data).getUint16(at);
    if (!bytes.length && !old) continue;
    const made = new Uint8Array(data.length - old + bytes.length);
    made.set(data.subarray(0, at)); view(made).setUint16(at, bytes.length); made.set(bytes, at + 2); made.set(data.subarray(at + 2 + old), at + 2 + bytes.length);
    replaced.set(g, { data: made, lsb: view(data).getInt16(2) });
    stack = Math.max(stack, program?.stack ?? 0); longest = Math.max(longest, bytes.length);
  }
  const out = new Map(tables), own = new Map(tables);
  // A letter keeps the room it has: its side bearing is written as it was.
  const hmtx = tables.get("hmtx")!;
  writeGlyphs(own, out, replaced);
  out.set("hmtx", hmtx);
  const values = new Uint8Array(cvt.length * 2);
  cvt.forEach((c, i) => view(values).setInt16(i * 2, c.value));
  out.set("cvt ", values);
  out.set("fpgm", STROKE);
  out.set("prep", prepOf(pairs));
  out.set("gasp", Uint8Array.from([0, 1, 0, 1, 255, 255, 0, 15]));
  const maxp = (out.get("maxp") ?? tables.get("maxp")!).slice(), m = view(maxp);
  m.setUint16(14, 2); m.setUint16(20, 1); m.setUint16(24, stack + 4); m.setUint16(26, Math.max(longest, 1));
  out.set("maxp", maxp);
  const varies = cvarOf(cvt);
  if (varies) out.set("cvar", varies);
  return out;
}

/**
 * The other side of a stroke, from the point it is measured from: a stroke within a third of whole pixels becomes that,
 * any other keeps its thickness, so thin letters stay thin and only the side that was moved is sharp.
 */
const STROKE = (() => {
  const FDEF = 0x2c, ENDF = 0x2d, DUP = 0x20, SWAP = 0x23, CINDEX = 0x25, MD_DRAWN = 0x4a, ABS = 0x64, ROUND = 0x68, SUB = 0x61, LTEQ = 0x51, GTEQ = 0x53, AND = 0x5a, IF = 0x58, ELSE = 0x1b, EIF = 0x59, MDRP = 0xd0, MDRP_WHOLE = 0xdc;
  return Uint8Array.from([
    ...push([0]), FDEF,
    ...push([2]), CINDEX, SWAP, MD_DRAWN, ABS,
    DUP, DUP, ROUND, SUB, ABS, ...push([20]), LTEQ, SWAP, ...push([44]), GTEQ, AND,
    IF, MDRP_WHOLE, ELSE, MDRP, EIF, ENDF,
  ]);
})();

/** Run once a size: the shared heights onto whole pixels, a round end one further only where its reach past the flat one is half a pixel. */
function prepOf(pairs: readonly (readonly [number, number])[]): Uint8Array {
  const RCVT = 0x45, WCVTP = 0x44, ROUND = 0x68, ADD = 0x60, SUB = 0x61, SWAP = 0x23, MPPEM = 0x4b, GT = 0x52, IF = 0x58, EIF = 0x59, INSTCTRL = 0x8e, SCANCTRL = 0x85, SCANTYPE = 0x8d;
  return Uint8Array.from([
    ...push([511]), SCANCTRL, ...push([4]), SCANTYPE,
    // Windows' own way of drawing, in which heights move as they are told.
    ...push([4, 3]), INSTCTRL,
    MPPEM, ...push([LARGE]), GT, IF, ...push([1, 1]), INSTCTRL, EIF,
    ...pairs.flatMap(([f, o]) => [
      ...push([o, o, f]), RCVT, SWAP, RCVT, SWAP, SUB, ROUND, ...push([f]), RCVT, ROUND, ADD, WCVTP,
      ...push([f, f]), RCVT, ROUND, WCVTP,
    ]),
  ]);
}

/** How the heights vary: each value's tuples from the letter it was taken from, those of one region together. */
function cvarOf(cvt: readonly { readonly tuples: readonly { readonly t: Tuple; readonly by: number }[] }[]): Uint8Array | null {
  const regions = new Map<string, { readonly t: Tuple; readonly by: number[] }>();
  cvt.forEach(({ tuples }, i) => {
    for (const { t, by } of tuples) {
      const key = [t.peak, t.start, t.end].join("|"), r = regions.get(key) ?? { t, by: cvt.map(() => 0) };
      r.by[i]! += by; regions.set(key, r);
    }
  });
  const all = [...regions.values()].filter((r) => r.by.some((v) => v));
  if (!all.length) return null;
  const words = (xs: readonly number[]) => xs.flatMap((v) => [(v >> 8) & 255, v & 255]);
  // Every value has a delta in each (the point count 0), as words.
  const datas = all.map((r) => { const runs: number[] = [0]; for (let i = 0; i < r.by.length; i += 64) { const part = r.by.slice(i, i + 64); runs.push(0x40 | (part.length - 1), ...words(part)); } return runs; });
  const heads = all.flatMap((r, i) => [...words([datas[i]!.length, 0x8000 | 0x2000 | (r.t.start ? 0x4000 : 0)]), ...words(r.t.peak), ...(r.t.start ? [...words(r.t.start), ...words(r.t.end!)] : [])]);
  return Uint8Array.from([0, 1, 0, 0, ...words([all.length, 8 + heads.length]), ...heads, ...datas.flat()]);
}
