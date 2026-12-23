/**
 * An alphabet made from numbers (core/kit) at the weights of a family, and the font that runs through all of them: one
 * Weight axis whose stops are the family's own drawings, so at Thin, Regular, Bold and Black it draws what those
 * fonts do.
 */
import { glyphMap } from "./cmap";
import type { Drawings } from "./draw";
import { writeGvar, type Written } from "./gvar";
import { evenPairs, type OtherPairs } from "./evenPairs";
import type { Kerns } from "./kern";
import { formGlyph, formOf } from "./forms";
import { EMPTY, readGsub } from "./gsub";
import { KIT_CHARS, KIT_RANGE, kitDrawings, kitKin, kitMaster, type Kit } from "./kit";
import { EXTRA_KEYS, extrasMaster } from "./kitExtras";
import { addNames } from "./names";
import { advanceOffset, ONE, writeFvar, writeGlyphs } from "./newaxes";
import { atWeights } from "./sameEdge";
import { seedVariable } from "./seed";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple } from "./transform";

/** Thin, Regular, Bold and Black, as OpenType numbers weights. */
export const FAMILY_WEIGHTS: readonly number[] = [100, 400, 700, 900];

/** What each weight of a family is called in a font; the same in every language, as type names are. */
export const WEIGHT_NAMES: Readonly<Record<number, string>> = { 100: "Thin", 400: "Regular", 700: "Bold", 900: "Black" };

/** The strokes of an alphabet at each weight of a family, upright and level: what a plain one has. */
const WEIGHT_STROKES: Readonly<Record<number, readonly [number, number]>> = { 100: [26, 24], 400: [90, 78], 700: [150, 122], 900: [205, 158] };

/** The weight an alphabet made from numbers (core/kit) is nearest to, by how heavy its two uprights are together. */
export function kitWeight(kit: Kit): number {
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

/** The Weight an alphabet's own strokes are at, and how far it goes. */
export const weightAxis = (kit: Kit) => ({ tag: "wght", min: FAMILY_WEIGHTS[0]!, default: kitWeight(kit), max: FAMILY_WEIGHTS.at(-1)! });

/**
 * The font of an alphabet (its letters drawn in, core/draw) with a Weight axis. `own`: the letters the user drew by
 * hand, which stay as they are at every weight; an accent on one still changes with the alphabet. It takes a second or
 * two, so the page gets its turn in between.
 */
export async function withWeights(font: Uint8Array, kit: Kit, own: Drawings = {}): Promise<Uint8Array> {
  const tables = readTables(seedVariable(font)), out = new Map(tables), map = glyphMap(tables.get("cmap")!), hhea = tables.get("hhea")!, axis = weightAxis(kit), now = FAMILY_WEIGHTS.indexOf(axis.default);
  const alphabets: ReturnType<typeof kitMaster>[] = [];
  for (const w of FAMILY_WEIGHTS) { const at = kitAt(kit, w), letters = kitMaster(at, own); alphabets.push(new Map([...letters, ...extrasMaster(at, own, letters)])); await turn(); }
  const gsub = tables.has("GSUB") ? readGsub(tables.get("GSUB")!) : EMPTY;
  const spans = spansOf(kit);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples: Written[][] = Array.from({ length: view(tables.get("maxp")!).getUint16(4) }, () => []), hmtx = tables.get("hmtx")!.slice();
  let since = performance.now();
  for (const c of [...KIT_CHARS, ...EXTRA_KEYS]) {
    if (performance.now() - since > 12) { await turn(); since = performance.now(); }
    const g = formOf(c) ? formGlyph(gsub, map, c) : map.get(c.codePointAt(0)!), letters = alphabets.map((a) => a.get(c));
    if (g === undefined || letters.some((l) => !l)) continue;
    const edge = atWeights(letters.map((l) => l!), now);
    if (!edge) continue;
    const { on, ends, at, advances } = edge, here = at[now]!;
    const data = encodeSimple({ points: here.map((p, i) => ({ ...p, on: on[i]! })), ends: [...ends] }, false);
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
  const { name, ids } = addNames(tables.get("name")!, ["Weight", ...FAMILY_WEIGHTS.map((w) => WEIGHT_NAMES[w]!)]);
  out.set("name", name);
  out.set("fvar", namedFvar(writeFvar(tables.get("fvar")!, [axis]), ids));
  out.set("STAT", weightStat(ids));
  return writeFont(font, out);
}

/** The pairs of an alphabet (core/evenPairs) at the other weights of its family, for the font of `withWeights`. */
export async function otherPairs(kit: Kit, own: Drawings = {}): Promise<OtherPairs> {
  const others = FAMILY_WEIGHTS.filter((w) => w !== kitWeight(kit)), pairs: Kerns[] = [], spans = spansOf(kit), kin = kitKin(own);
  for (const w of others) { pairs.push(evenPairs({ ...kitDrawings(kitAt(kit, w), own), ...own }, kin)); await turn(); }
  return { regions: others.map((w) => [spans[FAMILY_WEIGHTS.indexOf(w)]!]), pairs };
}

/** Where on the Weight axis each weight's drawing holds: from the stop before it, through its own, to the one after, on its side of the font's own. */
function spansOf(kit: Kit): (readonly [start: number, peak: number, end: number])[] {
  const { min, default: own, max } = weightAxis(kit), stops = FAMILY_WEIGHTS.map((w) => Math.round(ONE * (w < own ? (w - own) / (own - min) : w > own ? (w - own) / (max - own) : 0)));
  return stops.map((peak, i) => { const side = peak > 0 ? 1 : -1, near = stops[i - side] ?? peak, far = stops[i + side] ?? peak; return side > 0 ? [near, peak, far] : [far, peak, near]; });
}

/** Lets the page draw and answer; a message, as timers wait a second each on a page out of sight. */
const turn = () => new Promise<void>((done) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); done(); }; port2.postMessage(null); });

/** An fvar of one axis with its name and its named weights, which design apps list as styles. */
function namedFvar(fvar: Uint8Array, [axis, ...weights]: readonly number[]): Uint8Array {
  const size = 8, at = fvar.length, out = new Uint8Array(at + weights.length * size), w = view(out);
  out.set(fvar);
  w.setUint16(34, axis!); w.setUint16(12, weights.length); w.setUint16(14, size);
  weights.forEach((id, i) => { w.setUint16(at + i * size, id); w.setInt32(at + i * size + 4, FAMILY_WEIGHTS[i]! * 65536); });
  return out;
}

/** The STAT table: the axis and what each of its named weights is called; Regular goes unsaid beside other names. */
function weightStat([axis, ...weights]: readonly number[]): Uint8Array {
  const axes = 20, offsets = axes + 8, values = offsets + weights.length * 2, out = new Uint8Array(values + weights.length * 12), w = view(out);
  w.setUint16(0, 1); w.setUint16(2, 1); w.setUint16(4, 8); w.setUint16(6, 1); w.setUint32(8, axes); w.setUint16(12, weights.length); w.setUint32(14, offsets);
  w.setUint16(18, weights[FAMILY_WEIGHTS.indexOf(400)]!);
  out.set([..."wght"].map((c) => c.charCodeAt(0)), axes);
  w.setUint16(axes + 4, axis!);
  weights.forEach((id, i) => {
    const at = values + i * 12;
    w.setUint16(offsets + i * 2, at - offsets);
    w.setUint16(at, 1); w.setUint16(at + 4, FAMILY_WEIGHTS[i] === 400 ? 2 : 0); w.setUint16(at + 6, id); w.setInt32(at + 8, FAMILY_WEIGHTS[i]! * 65536);
  });
  return out;
}
