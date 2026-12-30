/**
 * An alphabet made from numbers (core/kit) at the weights of a family, and the font that runs through all of them: one
 * Weight axis whose stops are the family's own drawings, so at Thin, Regular, Bold and Black it draws what those
 * fonts do.
 */
import { nameAxes } from "./axisNames";
import { cellOf, intoCell } from "./cells";
import { glyphMap } from "./cmap";
import type { Drawing, Drawings } from "./draw";
import { heavier, stopped, weighs } from "./drawnWeight";
import { writeGvar, type Written } from "./gvar";
import { evenPairs, type OtherPairs } from "./evenPairs";
import type { Kerns } from "./kern";
import { formGlyph, formOf } from "./forms";
import { EMPTY, readGsub } from "./gsub";
import { baseOf, CAP, KIT_CHARS, KIT_RANGE, kitDrawings, kitKin, kitMaster, type Kit } from "./kit";
import { EXTRA_KEYS, extrasMaster } from "./kitExtras";
import { advanceOffset, ONE, writeFvar, writeGlyphs } from "./newaxes";
import { atWeights, type Weights } from "./sameEdge";
import { seedVariable } from "./seed";
import { readTables, view, writeFont } from "./sfnt";
import type { Drawn } from "./shapes";
import { withoutKinks } from "./quads";
import { readOutline } from "./svg";
import { encodeSimple } from "./transform";

/** Thin, Regular, Bold and Black, as OpenType numbers weights. */
export const FAMILY_WEIGHTS: readonly number[] = [100, 400, 700, 900];

/** The strokes of an alphabet at each weight of a family, upright and level: what a plain one has. */
const WEIGHT_STROKES: Readonly<Record<number, readonly [number, number]>> = { 100: [26, 24], 400: [90, 78], 700: [150, 122], 900: [205, 158] };

/** The weight an alphabet made from numbers (core/kit) is nearest to, by how heavy its two uprights are together. */
export function kitWeight(kit: Kit): number {
  // With no room left to grow, nothing is heavier.
  if (kit.stem === KIT_RANGE.stem.max && kit.bar === KIT_RANGE.bar.max) return 900;
  const heavy = kit.stem * (1 + kit.second / 100) / 2, far = (w: number) => Math.abs(Math.log(heavy / WEIGHT_STROKES[w]![0]));
  return FAMILY_WEIGHTS.reduce((a, b) => (far(b) < far(a) ? b : a));
}

/**
 * The alphabet drawn at another weight: its strokes grow and shrink as a plain alphabet's do. Where the heaviest or
 * the thinnest would pass a slider's end, every step that way is made smaller, so no two weights come out the same.
 */
export function kitAt(kit: Kit, weight: number): Kit {
  const from = kitWeight(kit);
  const step = (value: number, side: 0 | 1, { min, max }: { readonly min: number; readonly max: number }) => {
    const grown = (w: number) => WEIGHT_STROKES[w]![side] / WEIGHT_STROKES[from]![side] - 1, end = grown(weight > from ? 900 : 100), last = value * (1 + end);
    const room = weight === from || (last >= min && last <= max) ? 1 : ((last > max ? max : min) / value - 1) / end;
    return Math.round(value * (1 + grown(weight) * room));
  };
  const stem = step(kit.stem, 0, KIT_RANGE.stem), bar = step(kit.bar, 1, KIT_RANGE.bar);
  // A second stroke much thinner than the first stays thick enough to be seen.
  return weight === from ? kit : { ...kit, stem, bar, second: Math.min(100, Math.max(kit.second, Math.ceil(KIT_RANGE.stem.min / stem * 100))) };
}

/** The letters the user drew for an alphabet, at another weight of its family: their strokes grow as much as its own do, and `fixed` ones keep their width. */
export function ownAt(kit: Kit, own: Drawings, weight: number, fixed = cellOf(own) !== null): Drawings {
  const made = { xHeight: kit.small, capital: CAP, stem: kit.stem, level: Math.min(1, kit.bar / kit.stem), fixed, lean: 0 }, by = (kitAt(kit, weight).stem - kit.stem) / 2;
  return Object.fromEntries(Object.entries(own).map(([c, d]) => [c, weighs(c) ? heavier(d, made, by, c) : d]));
}

/** The user's letters that stop before Thin or before Black, where their strokes would part or run together. */
export const stopShort = (kit: Kit, own: Drawings): { readonly light: readonly string[]; readonly heavy: readonly string[] } => {
  const at = (w: number) => (w === kitWeight(kit) ? [] : Object.entries(ownAt(kit, own, w)).filter(([, d]) => stopped(d)).map(([c]) => c));
  return { light: at(FAMILY_WEIGHTS[0]!), heavy: at(FAMILY_WEIGHTS.at(-1)!) };
};

/** The user's letters worked out at every weight, a few at a time: the page gets its turn in between, and ownAt then has them at hand. */
async function atTheirWeights(kit: Kit, own: Drawings): Promise<void> {
  const fixed = cellOf(own) !== null;
  let since = performance.now();
  for (const [c, d] of Object.entries(own)) {
    for (const w of FAMILY_WEIGHTS) ownAt(kit, { [c]: d }, w, fixed);
    if (performance.now() - since > 12) { await turn(); since = performance.now(); }
  }
}

/** How far off the middle of its handles a drawing's point may be at the weights its edges were moved to, in thousandths of an em. */
const MOVED = 1.5;

/** One letter's drawings at every weight, point for point; null where one can't be read. */
function drawnAtWeights(all: readonly Drawing[], now: number) {
  const read = all.map((d) => readOutline(d.d, 1000)), first = read[0];
  if (!first || read.some((g) => g?.points.length !== first.points.length)) return null;
  const drawn = read.map((g) => g!.points.map(({ x, y }) => ({ x, y }))), others = drawn.filter((_, i) => i !== now);
  const { on, ends, at } = withoutKinks({ on: first.points.map((p) => p.on), ends: first.ends, at: [drawn[now]!, ...others] }, 1, MOVED);
  return { on, ends, at: [...at.slice(1, now + 1), at[0]!, ...at.slice(now + 1)], advances: all.map((d) => d.advance) };
}

type Edge = Pick<Weights, "on" | "ends" | "at">;
const ringsOf = (ends: readonly number[]) => ends.map((end, k) => { const from = k ? ends[k - 1]! + 1 : 0; return Array.from({ length: end + 1 - from }, (_, i) => from + i); });
/** Whether the largest contour, which is ink, runs counterclockwise. */
function turnsLeft({ ends, at }: Edge, now: number): boolean {
  const areas = ringsOf(ends).map((ring) => ring.reduce((n, i, k) => { const p = at[now]![i]!, q = at[now]![ring[(k + 1) % ring.length]!]!; return n + p.x * q.y - q.x * p.y; }, 0));
  return areas.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0) > 0;
}
/** Each contour the other way round, from the same first point. */
function backwards<T extends Edge>(edge: T): T {
  const order = ringsOf(edge.ends).flatMap(([first, ...rest]) => [first!, ...rest.reverse()]);
  return { ...edge, on: order.map((i) => edge.on[i]!), at: edge.at.map((ps) => order.map((i) => ps[i]!)) };
}

/** An accented letter on one the user drew: that letter point for point, with the alphabet's accent over it; null where the accent cuts into it. */
function accentedAtWeights(all: readonly Drawing[], letters: readonly Drawn[], now: number): Weights | null {
  const under = drawnAtWeights(all, now), marks = letters.map((l, i) => ({ shapes: l.shapes.slice(all[i]!.shapes?.length ?? l.shapes.length), advance: l.advance }));
  if (!under || marks.some((m) => !m.shapes.length || m.shapes.some((s) => s.ink === "cut"))) return null;
  const marked = atWeights(marks, now), count = under.on.length;
  if (!marked) return null;
  // Where a sign lies on its letter, ink that turns the other way would cut a hole.
  const over = turnsLeft(marked, now) === turnsLeft(under, now) ? marked : backwards(marked);
  return { on: [...under.on, ...over.on], ends: [...under.ends, ...over.ends.map((e) => e + count)], at: under.at.map((ps, i) => [...ps, ...over.at[i]!]), advances: over.advances };
}

/** The Weight an alphabet's own strokes are at, and how far it goes. */
export const weightAxis = (kit: Kit) => ({ tag: "wght", min: FAMILY_WEIGHTS[0]!, default: kitWeight(kit), max: FAMILY_WEIGHTS.at(-1)! });

/**
 * The font of an alphabet (its letters drawn in, core/draw) with a Weight axis. `own`: the letters the user drew by
 * hand, whose strokes grow with the alphabet's, and `gids` the glyph of each. It takes a second or two, so the page
 * gets its turn in between.
 */
export async function withWeights(font: Uint8Array, kit: Kit, own: Drawings = {}, gids: ReadonlyMap<string, number> = new Map()): Promise<Uint8Array> {
  const tables = readTables(seedVariable(font)), out = new Map(tables), map = glyphMap(tables.get("cmap")!), hhea = tables.get("hhea")!, axis = weightAxis(kit), now = FAMILY_WEIGHTS.indexOf(axis.default);
  const alphabets: ReturnType<typeof kitMaster>[] = [];
  await atTheirWeights(kit, own);
  const yours = FAMILY_WEIGHTS.map((w) => ownAt(kit, own, w));
  for (const [i, w] of FAMILY_WEIGHTS.entries()) { const at = kitAt(kit, w), letters = kitMaster(at, yours[i]); alphabets.push(new Map([...letters, ...extrasMaster(at, yours[i]!, letters)])); await turn(); }
  const gsub = tables.has("GSUB") ? readGsub(tables.get("GSUB")!) : EMPTY;
  const spans = spansOf(kit), cell = cellOf(own);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples: Written[][] = Array.from({ length: view(tables.get("maxp")!).getUint16(4) }, () => []), hmtx = tables.get("hmtx")!.slice();
  let since = performance.now();
  for (const c of new Set([...KIT_CHARS, ...EXTRA_KEYS, ...Object.keys(own)])) {
    if (performance.now() - since > 12) { await turn(); since = performance.now(); }
    const g = c in own ? gids.get(c) : formOf(c) ? formGlyph(gsub, map, c) : map.get(c.codePointAt(0)!), letters = alphabets.map((a) => a.get(c));
    if (g === undefined || (!(c in own) && letters.some((l) => !l))) continue;
    const base = baseOf(c), accented = !(c in own) && base !== undefined && base in own ? accentedAtWeights(yours.map((all) => all[base]!), letters.map((l) => l!), now) : null;
    const edge = accented ?? (c in own ? drawnAtWeights(yours.map((all) => all[c]!), now) : atWeights(letters.map((l) => l!), now));
    if (!edge) continue;
    const { on, ends } = edge, columns = cell !== null && !(c in own);
    const at = columns ? edge.at.map((ps, i) => { const to = intoCell(ps.map((p) => p.x), edge.advances[i]!, cell); return ps.map((p) => ({ ...p, x: to(p.x) })); }) : edge.at;
    const advances = columns ? edge.advances.map(() => cell) : edge.advances, here = at[now]!;
    const data = encodeSimple({ points: here.map((p, i) => ({ ...p, on: on[i]! })), ends: [...ends] }, !!accented);
    replaced.set(g, { data, lsb: view(data).getInt16(2) });
    view(hmtx).setUint16(advanceOffset(hhea, g), advances[now]!);
    tuples[g] = at.flatMap((there, i): Written[] => {
      if (i === now) return [];
      const [start, peak, end] = spans[i]!, wider = advances[i]! - advances[now]!;
      // After its points a letter has four more: its start, the next letter's, and its top and foot.
      const dx = [...there.map((p, k) => p.x - here[k]!.x), 0, wider, 0, 0], dy = [...there.map((p, k) => p.y - here[k]!.y), 0, 0, 0, 0];
      return dx.some((d) => d) || dy.some((d) => d) ? [{ peak: [peak], start: [start], end: [end], points: null, dx, dy }] : [];
    });
  }
  tables.set("hmtx", hmtx);
  writeGlyphs(tables, out, replaced);
  out.set("gvar", writeGvar(1, FAMILY_WEIGHTS.flatMap((_, i) => (i === now ? [] : [[spans[i]![1]]])), tuples));
  out.set("fvar", writeFvar(tables.get("fvar")!, [axis]));
  nameAxes(out, ["wght"], FAMILY_WEIGHTS);
  return writeFont(font, out);
}

/** The pairs of an alphabet (core/evenPairs) at the other weights of its family, for the font of `withWeights`; `every`: those of two letters drawn by hand too. */
export async function otherPairs(kit: Kit, own: Drawings = {}, every = false): Promise<OtherPairs> {
  const others = FAMILY_WEIGHTS.filter((w) => w !== kitWeight(kit)), pairs: Kerns[] = [], spans = spansOf(kit), kin = kitKin(own);
  await atTheirWeights(kit, own);
  for (const w of others) { const yours = ownAt(kit, own, w); pairs.push(evenPairs({ ...kitDrawings(kitAt(kit, w), yours), ...yours }, kin, every ? {} : own)); await turn(); }
  return { regions: others.map((w) => [spans[FAMILY_WEIGHTS.indexOf(w)]!]), pairs };
}

/** Where on the Weight axis each weight's drawing holds: from the stop before it, through its own, to the one after, on its side of the font's own. */
function spansOf(kit: Kit): (readonly [start: number, peak: number, end: number])[] {
  const { min, default: own, max } = weightAxis(kit), stops = FAMILY_WEIGHTS.map((w) => Math.round(ONE * (w < own ? (w - own) / (own - min) : w > own ? (w - own) / (max - own) : 0)));
  return stops.map((peak, i) => { const side = peak > 0 ? 1 : -1, near = stops[i - side] ?? peak, far = stops[i + side] ?? peak; return side > 0 ? [near, peak, far] : [far, peak, near]; });
}

/** Lets the page draw and answer; a message, as timers wait a second each on a page out of sight. */
const turn = () => new Promise<void>((done) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); done(); }; port2.postMessage(null); });
