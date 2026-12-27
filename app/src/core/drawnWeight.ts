/**
 * Letters drawn by hand (core/draw) in a font that has weights. A drawing is one weight, so the others are drawn from
 * it: its strokes grow and shrink as much as the font's own do between the two weights (core/thicken moves the edges).
 * At its home, the weight it was drawn beside, it stays exactly as the user drew it.
 */
import { codingOffers } from "./coding";
import { donorLetters, measure } from "./addScript";
import type { Drawing, Drawings } from "./draw";
import { outline, segments, type Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { keyText, readKey } from "./ligatures";
import { advanceOffset, ONE, writeGlyphs } from "./newaxes";
import { pointAt, united } from "./planar";
import { readTables, view, writeFont } from "./sfnt";
import type { Shape } from "./shapes";
import { readOutline, type Outline, type Pt } from "./svg";
import { reweighed, signOf } from "./thicken";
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
/** The thinnest a stroke gets, as a share of the capitals' height; one drawn thinner stays as it is. */
const THIN = 0.03;
/** Ink or white smaller than this, in square thousandths of an em, is no piece of a letter. */
const SPECK = 40;
/** The narrowest white a letter closes in, on average over its length, in thousandths of an em; one drawn narrower may stay so. */
const EYE = 24;
/** The weights of one drawing kept at hand. */
const KNOWN = 12;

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
type Moves = { readonly dx: readonly number[]; readonly dy: readonly number[]; readonly width: number; /** It stopped on the way. */ readonly short?: boolean };

/** What makes a letter that letter: how many pieces of ink it has, how much white they close in, and how narrow each white is; null where its edges do not say. */
function looks(glyph: Glyph): { readonly pieces: number; readonly eyes: readonly number[] } | null {
  const ink = united(segments(glyph));
  if (!ink) return null;
  const parts = ink.map((c) => {
    let area = 0, length = 0;
    for (const s of c) {
      const m = pointAt(s, 0.5);
      area += (s.x0 * m.y - m.x * s.y0 + m.x * s.y1 - s.x1 * m.y) / 2;
      length += Math.hypot(m.x - s.x0, m.y - s.y0) + Math.hypot(s.x1 - m.x, s.y1 - m.y);
    }
    return { area, wide: (2 * Math.abs(area)) / length };
  }).filter((p) => Math.abs(p.area) > SPECK), most = parts.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a), { area: 0, wide: 0 });
  const eyes = parts.filter((p) => p.area * most.area < 0);
  return { pieces: parts.length - eyes.length, eyes: eyes.map((p) => p.wide).sort((a, b) => a - b) };
}

/** The contours of a letter and of what stands clear above it, or null for one with nothing there. */
function topApart(glyph: Glyph): readonly [readonly number[], readonly number[]] | null {
  const tall = glyph.ends.map((end, k) => { const ys = glyph.points.slice(k ? glyph.ends[k - 1]! + 1 : 0, end + 1).map((p) => p.y); return { k, b: Math.min(...ys), t: Math.max(...ys) }; }).sort((a, b) => a.b - b.b);
  let top = tall[0]?.t ?? 0;
  const over = tall.findIndex(({ b, t }) => { if (b > top + 2) return true; top = Math.max(top, t); return false; });
  return over < 1 ? null : [tall.slice(0, over).map(({ k }) => k).sort((a, b) => a - b), tall.slice(over).map(({ k }) => k).sort((a, b) => a - b)];
}

/** Letters with a dot over them, their accents apart. */
const DOTTED = /[ij\u0307\u0308]/u;

/** Two dots run together long before their letter does, so what stands above it moves by itself; as one where that changes the letter's look. */
function moves(glyph: Glyph, made: Strokes, by: number, advance: number, c: string, low = false): Moves {
  const apart = by ? topApart(glyph) : null;
  if (!apart) return movesOf(glyph, made, by, advance, true, low);
  const from = (k: number) => (k ? glyph.ends[k - 1]! + 1 : 0), dx: number[] = [], dy: number[] = [];
  // A letter cut into bands has pieces as low as a dot or a dash, which are neither.
  const sign = !/[\p{L}\p{N}]/u.test(c), alone = (contours: readonly number[], signs: boolean): Part => {
    const at = contours.flatMap((k) => Array.from({ length: glyph.ends[k]! + 1 - from(k) }, (_, i) => from(k) + i)), points = at.map((i) => glyph.points[i]!);
    let end = -1;
    const part: Glyph = { points, ends: contours.map((k) => (end += glyph.ends[k]! + 1 - from(k))) };
    // The bars of = are as long as each other at every weight, however high the upper one stands.
    return { at, points, m: sign ? moves(part, made, by, advance, c, true) : movesOf(part, made, by, advance, signs) };
  }, letter = alone(apart[0], sign), over = alone(apart[1], sign || DOTTED.test(c.normalize("NFD")));
  const middle = ({ points, m }: Part, share: number) => { const xs = points.map((p, i) => p.x + m.dx[i]! * share); return (Math.min(...xs) + Math.max(...xs)) / 2; }, shift = Math.round(middle(letter, 1) - middle(letter, 0) - middle(over, 1) + middle(over, 0));
  for (const [{ at, m }, x] of [[letter, 0], [over, shift]] as const) at.forEach((to, i) => { dx[to] = m.dx[i]! + x; dy[to] = m.dy[i]!; });
  const out = { dx, dy, width: letter.m.width, short: !!letter.m.short || !!over.m.short }, was = looks(glyph), now = looks(moved(glyph, out));
  return was && now && was.pieces === now.pieces && was.eyes.length === now.eyes.length ? out : movesOf(glyph, made, by, advance);
}
type Part = { readonly at: readonly number[]; readonly points: Glyph["points"]; readonly m: Moves };

/** `signs`: it may be a dot or a dash, which grow their own way; `low`: a dash at any height. */
function movesOf(glyph: Glyph, made: Strokes, by: number, advance: number, signs = true, low = false): Moves {
  const steps = Math.max(1, Math.ceil(Math.abs(by) / (AT_ONCE * made.stem)));
  const large = { ...made, xHeight: made.xHeight * FINE, capital: made.capital * FINE };
  const foot = low ? Math.min(...glyph.points.map((p) => p.y)) : 0;
  const sign = !signs ? null : signOf({ points: glyph.points.map((p) => ({ ...p, x: p.x * FINE, y: (p.y - foot) * FINE })), ends: glyph.ends }, large);
  const step = (points: Glyph["points"], wide: number, k: number) => reweighed({ points, ends: glyph.ends }, { ...large, stem: (made.stem + (2 * by * k) / steps) * FINE }, (by * FINE) / steps, { left: 0, right: wide }, THIN * large.capital, sign);
  type At = { readonly points: Glyph["points"]; readonly wide: number };
  const way: At[] = [{ points: glyph.points.map((p) => ({ ...p, x: p.x * FINE, y: p.y * FINE })), wide: advance * FINE }];
  for (let k = 0; k < steps; k++) {
    const { points, wide } = way[k]!, m = step(points, wide, k);
    if (!m) break;
    way.push({ points: points.map((p, i) => ({ ...p, x: p.x + m.dx[i]!, y: p.y + m.dy[i]! })), wide: wide + m.width });
  }
  const whole = ({ points }: At): Glyph => ({ points: points.map((p) => ({ ...p, x: Math.round(p.x / FINE), y: Math.round(p.y / FINE) })), ends: glyph.ends }), first = by ? looks(glyph) : null;
  const holds = (at: At) => { const now = looks(whole(at)); return !!now && !!first && now.pieces === first.pieces && now.eyes.length === first.eyes.length && now.eyes.every((w, i) => w >= Math.min(EYE, first.eyes[i]!) - 1); };
  // A letter stops where its strokes would part or run together: a little off its neighbours' weight, but still that letter.
  // Looked at on the way too, as white that has closed all over looks whole again.
  let last = way.length - 1;
  for (let k = first ? 2 - (last % 2) : way.length; k <= last; k += 2) if (!holds(way[k]!)) { last = k > 1 && !holds(way[k - 1]!) ? k - 2 : k - 1; break; }
  const end = way[Math.max(0, last)]!, { points } = whole(end);
  return { dx: points.map((p, i) => p.x - glyph.points[i]!.x), dy: points.map((p, i) => p.y - glyph.points[i]!.y), width: Math.round(end.wide / FINE) - advance, short: last < steps };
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

/** Each drawing at the weights it was worked out at, as only the letter just changed needs it anew. */
const known = new WeakMap<Outline, Map<string, Drawing>>();
const short = new WeakSet<Drawing>();
/** Whether a drawing that `heavier` made stopped before its weight, as its strokes would have parted or run together. */
export const stopped = (d: Drawing): boolean => short.has(d);

/** A drawing with each edge of its strokes `by` further out (thousandths of an em), beside letters like `made`; `c`: what it is a drawing of. */
export function heavier(drawing: Outline, made: Strokes, by: number, c = ""): Drawing {
  const all = known.get(drawing) ?? new Map<string, Drawing>(), key = JSON.stringify([made, by, c]), had = all.get(key);
  if (had) return had;
  const glyph = readOutline(drawing.d, 1000);
  if (!glyph) return drawing;
  const m = moves(glyph, made, by, drawing.advance, c), to = moved(glyph, m), out: Drawing = { d: pathOf(to), shapes: shapesAt(to, glyph), advance: Math.round(drawing.advance + m.width) };
  if (m.short) short.add(out);
  if (all.size >= KNOWN) all.clear();
  known.set(drawing, all.set(key, out));
  return out;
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
    const drawn = stops.map((s) => (s === home ? { dx: glyph.points.map(() => 0), dy: glyph.points.map(() => 0), width: 0 } : moves(glyph, made, ((look(s) ?? here).stem - here.stem) / 2, advance, c)));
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
