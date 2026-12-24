/**
 * Letters drawn by hand (core/draw) in a font that has weights. A drawing is one weight, so the others are drawn from
 * it: its strokes grow and shrink as much as the font's own do between the two weights (core/thicken moves the edges).
 * At its home, the weight it was drawn beside, it stays exactly as the user drew it.
 */
import { codingOffers } from "./coding";
import { donorLetters, measure } from "./addScript";
import type { Drawing, Drawings } from "./draw";
import { outline, type Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { keyText, readKey } from "./ligatures";
import { advanceOffset, ONE, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import type { Shape } from "./shapes";
import { readOutline, type Outline, type Pt } from "./svg";
import { reweighed } from "./thicken";
import { encodeSimple } from "./transform";
import { axisRanges, readTuples } from "./variation";

/** The Weight each drawn letter was drawn beside, by its key; one without stays as drawn at every weight. */
export type Homes = Readonly<Record<string, number>>;
/** What the letters beside it are like. */
export type Strokes = Parameters<typeof reweighed>[1];

/** Whether a drawing takes part in the weights: any character but a symbol of the user's own, such as a logo. */
export const weighs = (key: string): boolean => !/^\p{Co}/u.test(key);

/** The most an edge moves at once, as a share of the stem: past it the letter is looked at again, so its strokes and white are measured as they now are. */
const AT_ONCE = 0.1;
/** The letter is this much larger while it is worked on, so the many small steps do not add up what each rounds off. */
const FINE = 16;

/** "61.700,62.400": each key (hex) and its home, in order; "" for none. Only letters that are drawn count. */
export const homesText = (homes: Homes, drawings: Drawings): string =>
  Object.keys(homes).filter((c) => c in drawings).sort().map((c) => `${keyText(c)}.${homes[c]!}`).join(",");

/** The homes in `text`, or null when any part is not a key and a weight. */
export function readHomes(text: string): Homes | null {
  if (text === "") return {};
  const out: Record<string, number> = {};
  for (const part of text.split(",")) {
    const m = /^([0-9a-f-]+)[.]([0-9]{1,4})$/.exec(part), c = m ? readKey(m[1]!) : "";
    if (!m || !c || c in out || Number(m[2]) < 1 || Number(m[2]) > 1000) return null;
    out[c] = Number(m[2]);
  }
  return out;
}

/** How a glyph's points move, and how much wider it is, once each edge goes out by `by`. */
type Moves = { readonly dx: readonly number[]; readonly dy: readonly number[]; readonly width: number };

function moves(glyph: Glyph, made: Strokes, by: number, advance: number): Moves {
  const steps = Math.max(1, Math.ceil(Math.abs(by) / (AT_ONCE * made.stem)));
  const large = { ...made, xHeight: made.xHeight * FINE, capital: made.capital * FINE };
  let points = glyph.points.map((p) => ({ ...p, x: p.x * FINE, y: p.y * FINE })), wide = advance * FINE;
  for (let k = 0; k < steps; k++) {
    const m = reweighed({ points, ends: glyph.ends }, { ...large, stem: (made.stem + (2 * by * k) / steps) * FINE }, (by * FINE) / steps, { left: 0, right: wide });
    if (!m) break;
    points = points.map((p, i) => ({ ...p, x: p.x + m.dx[i]!, y: p.y + m.dy[i]! }));
    wide += m.width;
  }
  return { dx: points.map((p, i) => Math.round(p.x / FINE) - glyph.points[i]!.x), dy: points.map((p, i) => Math.round(p.y / FINE) - glyph.points[i]!.y), width: Math.round(wide / FINE) - advance };
}

const moved = (glyph: Glyph, m: Moves): Glyph => ({ points: glyph.points.map((p, i) => ({ ...p, x: p.x + m.dx[i]!, y: p.y + m.dy[i]! })), ends: glyph.ends });

/** A glyph as an Outline's path, each contour closed by its first point, so drawings of one letter have the same steps at every weight. */
function pathOf({ points, ends }: Glyph): string {
  return ends.map((end, k) => {
    const ring = points.slice(k ? ends[k - 1]! + 1 : 0, end + 1), at = (i: number) => { const p = ring[i % ring.length]!; return `${Math.round(p.x)} ${Math.round(p.y)}`; };
    let d = `M${at(0)}`;
    for (let i = 1; i <= ring.length; i++) d += ring[i % ring.length]!.on ? `L${at(i)}` : `Q${at(i)} ${at(++i)}`;
    return `${d}Z`;
  }).join("");
}

/** The glyph as shapes to edit or set an accent on, one for each contour, in the order and with the ink `first` gives them: the letters of one drawing have the same sides at every weight. */
function shapesAt({ points, ends }: Glyph, first: Glyph): Shape[] {
  const ring = (g: Glyph, k: number) => g.points.slice(k ? g.ends[k - 1]! + 1 : 0, g.ends[k]! + 1), size = (k: number) => ring(first, k).reduce((n, p, i, all) => { const q = all[(i + 1) % all.length]!; return n + p.x * q.y - q.x * p.y; }, 0);
  return ends.map((_, k) => ({ k, size: size(k) })).sort((a, b) => Math.abs(b.size) - Math.abs(a.size)).map(({ k, size: turns }): Shape => {
    const all = ring({ points, ends }, k), toward = (p: Pt, c: Pt): Pt => ({ x: p.x + (2 / 3) * (c.x - p.x), y: p.y + (2 / 3) * (c.y - p.y) });
    return {
      ink: turns < 0 ? "add" : "cut",
      nodes: all.flatMap((p, i) => {
        if (!p.on) return [];
        const before = all.at(i - 1)!, after = all[(i + 1) % all.length]!;
        return [{ x: p.x, y: p.y, ...(!before.on && { in: toward(p, before) }), ...(!after.on && { out: toward(p, after) }) }];
      }),
    };
  });
}

/** A drawing with each edge of its strokes `by` further out (thousandths of an em), beside letters like `made`. */
export function heavier(drawing: Outline, made: Strokes, by: number): Drawing {
  const glyph = readOutline(drawing.d, 1000);
  if (!glyph) return drawing;
  const m = moves(glyph, made, by, drawing.advance), to = moved(glyph, m);
  return { d: pathOf(to), shapes: shapesAt(to, glyph), advance: Math.round(drawing.advance + m.width) };
}

/**
 * `font` with its drawn letters following its own Weight axis from their homes. `plain`: the font without them, whose
 * letters say how thick a stem is at each weight; `gids`: the glyph of each drawing.
 */
export function followWeight(font: Uint8Array, plain: Uint8Array, homes: Homes, gids: ReadonlyMap<string, number>): Uint8Array {
  const tables = readTables(font), gvar = tables.get("gvar"), axes = axisRanges(tables), k = axes.findIndex((a) => a.tag === "wght"), keys = Object.keys(homes).filter((c) => gids.has(c));
  if (!gvar || k < 0 || !keys.length) return font;
  const own = readTables(plain), { at, place, map } = donorLetters(plain), fixed = !!codingOffers(plain), axis = axes[k]!;
  const along = (n: number) => axes.map((_, i) => (i === k ? n : 0));
  // Where the font's own letters turn on the way from one end to the other.
  const n = map.get(0x6e), ownGvar = own.get("gvar"), turns = n === undefined || !ownGvar ? [] : readTuples(ownGvar, n, 0).filter((t) => t.peak.every((p, i) => (p !== 0) === (i === k))).map((t) => t.peak[k]!);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples = new Map<number, Written[]>(), advances = new Map<number, number>();
  for (const c of keys) {
    const g = gids.get(c)!, glyph = outline(tables, g), home = place({ wght: homes[c]! })[k]!;
    const look = (m: number) => { const small = measure(at(along(m)), true), big = measure(at(along(m)), false); return /^\p{Lu}/u.test(c) ? big ?? small : small ?? big; };
    const here = look(home), hmtx = view(tables.get("hmtx")!), advance = hmtx.getUint16(advanceOffset(tables.get("hhea")!, g));
    if (!glyph || !here) continue;
    const small = measure(at(along(home)), true), big = measure(at(along(home)), false);
    const made: Strokes = { xHeight: (small ?? here).tall, capital: (big ?? here).tall, stem: here.stem, level: here.level, fixed, lean: here.lean };
    const stops = [...new Set([0, home, ...turns, ...(axis.min < axis.def ? [-ONE] : []), ...(axis.max > axis.def ? [ONE] : [])])].sort((a, b) => a - b);
    const drawn = stops.map((s) => (s === home ? { dx: glyph.points.map(() => 0), dy: glyph.points.map(() => 0), width: 0 } : moves(glyph, made, ((look(s) ?? here).stem - here.stem) / 2, advance)));
    const base = drawn[stops.indexOf(0)]!, data = encodeSimple(moved(glyph, base), true);
    replaced.set(g, { data, lsb: view(data).getInt16(2) });
    advances.set(g, advance + base.width);
    tuples.set(g, stops.flatMap((peak, i): Written[] => {
      if (!peak) return [];
      const m = drawn[i]!, near = stops[peak > 0 ? i - 1 : i + 1]!, far = stops[peak > 0 ? i + 1 : i - 1] ?? peak;
      const dx = [...m.dx.map((v, p) => v - base.dx[p]!), 0, m.width - base.width, 0, 0], dy = [...m.dy.map((v, p) => v - base.dy[p]!), 0, 0, 0, 0];
      return dx.some((v) => v) || dy.some((v) => v) ? [{ peak: along(peak), start: along(Math.min(near, far)), end: along(Math.max(near, far)), points: null, dx, dy }] : [];
    }));
  }
  if (!replaced.size) return font;
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  const hhea = tables.get("hhea")!.slice(), hmtx = view(out.get("hmtx")!);
  for (const [g, w] of advances) { hmtx.setUint16(advanceOffset(hhea, g), w); view(hhea).setUint16(10, Math.max(view(hhea).getUint16(10), w)); }
  out.set("hhea", hhea);
  out.set("gvar", widenGvar(gvar, 0, new Map(), tuples));
  out.delete("HVAR");
  return writeFont(font, out);
}
