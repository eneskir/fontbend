/**
 * Effects drawn into the finished letters: Outline keeps their edge, Inline opens a line along the middle of
 * their strokes, Stencil opens their counters with bridges, Shadow stands them on a side of their own, Glitch moves
 * slices of them sideways. A cut puts points where the letter has none, and how many depends on its weight, so an
 * effect is drawn on a font of fixed values, after HarfBuzz pinned them (core/build).
 * Lengths are in thousandths of an em, as letter spacing is, so a value means the same in any font.
 */
import { glyphMap } from "./cmap";
import { colourTables, isColour, TEXT, type Colour, type Layer } from "./colour";
import { moved, side, toGlyph, without } from "./cut";
import { glyphData, outline, segments, type Segment } from "./glyf";
import { advanceOffset, lsbOffset, writeGlyphs } from "./newaxes";
import { moreGlyphs } from "./moreGlyphs";
import { cast, grown, inset, pointAt, reversed, swept, united, wayAt } from "./planar";
import { polygons, ray, type Poly } from "./polygons";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple } from "./transform";

type Range = { readonly key: string; readonly min: number; readonly default: number; readonly max: number };

/** The effects and what each lets the user set. */
export const EFFECTS = {
  outline: [{ key: "line", min: 8, default: 28, max: 80 }],
  inline: [{ key: "line", min: 8, default: 28, max: 80 }],
  stencil: [{ key: "gap", min: 15, default: 45, max: 120 }],
  shadow: [{ key: "depth", min: 20, default: 70, max: 150 }, { key: "gap", min: 8, default: 22, max: 50 }],
  glitch: [{ key: "shift", min: 10, default: 60, max: 150 }, { key: "slices", min: 1, default: 3, max: 10 }],
} as const satisfies Record<string, readonly Range[]>;

export type EffectId = keyof typeof EFFECTS;
export const EFFECT_IDS = Object.keys(EFFECTS) as EffectId[];
export type EffectKey = (typeof EFFECTS)[EffectId][number]["key"];
/** An effect with its values, in the order EFFECTS lists them; `colours`: the letter's and that of what the effect draws, or none for one colour. */
export type Effect = { readonly id: EffectId; readonly values: readonly number[]; readonly colours?: readonly [Colour, Colour] };
/** The colours an effect starts with once it has two: the letter as the text is, so it shows on any page. */
export const STARTING_COLOURS: Record<EffectId, readonly [Colour, Colour]> = { outline: ["f2b134", TEXT], inline: [TEXT, "f2b134"], stencil: [TEXT, "e4572e"], shadow: [TEXT, "e4572e"], glitch: [TEXT, "e4572e"] };
/** The least a value may be: a side of another colour needs no white between it and the letter. */
export const leastOf = (e: Pick<Effect, "id" | "colours">, i: number): number => (e.id === "shadow" && i === 1 && e.colours ? 0 : EFFECTS[e.id][i]!.min);

export const startingEffect = (id: EffectId): Effect => ({ id, values: EFFECTS[id].map((r) => r.default) });

/** The effect in two colours, or in one with null. In two, a side needs no gap and starts without one; in one it gets its gap back. */
export function inColours(effect: Effect, colours: readonly [Colour, Colour] | null): Effect {
  const { id, values } = effect, next = { id, values, ...(colours ? { colours } : {}) };
  if (id !== "shadow" || !colours === !effect.colours) return next;
  const [depth, gap] = values as [number, number], usual = EFFECTS.shadow[1].default;
  return { ...next, values: [depth, colours ? (gap === usual ? 0 : gap) : gap < EFFECTS.shadow[1].min ? usual : gap] };
}

/** "glitch.60.3", or "glitch.60.3.text.e4572e": the effect, its values and its colours. */
export const effectText = (e: Effect): string => [e.id, ...e.values, ...(e.colours ?? [])].join(".");

/** The effect in `text`, or null when it names none, a value is not a whole number in range or a colour is none. */
export function readEffect(text: string): Effect | null {
  const [name, ...rest] = text.split(".");
  const id = EFFECT_IDS.find((k) => k === name);
  if (!id) return null;
  const count = EFFECTS[id].length, numbers = rest.slice(0, count), [letter, other, ...more] = rest.slice(count);
  if (numbers.length !== count || !numbers.every((v) => /^\d+$/.test(v)) || more.length || (letter !== undefined && (!other || !isColour(letter) || !isColour(other)))) return null;
  const values = numbers.map(Number), effect: Effect = { id, values, ...(letter && other ? { colours: [letter, other] as const } : {}) };
  return values.every((v, i) => v >= leastOf(effect, i) && v <= EFFECTS[id][i]!.max) ? effect : null;
}

type Contours = Segment[][];
/** A letter with an effect: `whole`, all its ink, and for one in two colours the parts that carry them, the lowest first. */
type Drawn = { readonly whole: Contours; readonly parts: readonly { readonly ink: Contours; readonly letter: boolean }[] };
const plain = (letter: Contours): Drawn => ({ whole: letter, parts: [{ ink: letter, letter: true }] });

/** How far each slice goes, as a share of the shift, and how much of its room it takes: uneven, or the letters look combed. */
const SHIFTS = [-0.9, 1, -0.55, 0.8, -1, 0.6, -0.7, 0.95, -0.5, 0.75];
const TAKES = [0.42, 0.55, 0.3, 0.38, 0.5, 0.34, 0.46, 0.3, 0.52, 0.4];
/** Where slices lie, in thousandths of an em: from just over the baseline to near the top of a capital. */
const FROM = 60, TO = 700;

/** Slices at the same heights in every letter, so a line of text breaks along straight lines. */
function glitch(letter: Contours, [shift, slices]: readonly number[], em: number): Drawn {
  const room = (TO - FROM) / slices!, unit = em / 1000;
  const still: Contours = [], slid: Contours = [];
  // Half a unit off, so no corner lies on a cut; each piece runs a hair under the next, so no gap shows between them.
  const cut = (y: number) => Math.round(y * unit) + 0.5;
  let from = -Infinity;
  const take = (to: number, dx: number) => {
    const low = from === -Infinity ? letter : side(letter, "y", from - Math.ceil(3 * unit), true);
    (dx ? slid : still).push(...moved(to === Infinity ? low : side(low, "y", to, false), dx));
    from = to;
  };
  for (let i = 0; i < slices!; i++) {
    const low = FROM + room * (i + (1 - TAKES[i]!) / 2);
    take(cut(low), 0);
    take(cut(low + room * TAKES[i]!), Math.round(SHIFTS[i]! * shift! * unit));
  }
  take(Infinity, 0);
  return { whole: [...still, ...slid], parts: [{ ink: still, letter: true }, { ink: slid, letter: false }] };
}

/** The letter as cells of ink on a grid, for finding the white it closes in. */
class Ink {
  readonly cell: number;
  readonly x0: number;
  readonly y0: number;
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;

  constructor(polys: readonly Poly[], em: number) {
    this.cell = em / 160;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of polys) for (const { x, y } of p) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    this.x0 = minX - this.cell; this.y0 = minY - this.cell;
    this.w = Math.ceil((maxX - minX) / this.cell) + 2; this.h = Math.ceil((maxY - minY) / this.cell) + 2;
    this.cells = new Uint8Array(this.w * this.h);
    for (let row = 0; row < this.h; row++) {
      const y = this.y0 + (row + 0.5) * this.cell + 0.001;
      const hits: { x: number; turn: number }[] = [];
      for (const p of polys) for (let i = 0; i < p.length; i++) {
        const a = p[(i + p.length - 1) % p.length]!, b = p[i]!;
        if (a.y > y !== b.y > y) hits.push({ x: a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x), turn: b.y > a.y ? 1 : -1 });
      }
      hits.sort((a, b) => a.x - b.x);
      let winding = 0;
      hits.forEach((hit, i) => {
        winding += hit.turn;
        if (!winding || i + 1 === hits.length) return;
        const to = Math.ceil((hits[i + 1]!.x - this.x0) / this.cell - 0.5);
        for (let c = Math.max(0, Math.ceil((hit.x - this.x0) / this.cell - 0.5)); c < to; c++) this.cells[row * this.w + c] = 1;
      });
    }
  }

  column(x: number): number { return Math.min(this.w - 1, Math.max(0, Math.floor((x - this.x0) / this.cell))); }

  /** The white closed in on all sides: each counter's box, in cells, and how many cells it has. */
  counters(): { left: number; right: number; bottom: number; top: number; size: number }[] {
    const seen = this.cells.slice(), out = [];
    for (let start = 0; start < seen.length; start++) {
      if (seen[start]) continue;
      const stack = [start];
      seen[start] = 1;
      let left = Infinity, right = 0, bottom = Infinity, top = 0, size = 0;
      while (stack.length) {
        const i = stack.pop()!, x = i % this.w, y = (i - x) / this.w;
        size++;
        left = Math.min(left, x); right = Math.max(right, x); bottom = Math.min(bottom, y); top = Math.max(top, y);
        for (const [n, ok] of [[i - 1, x > 0], [i + 1, x < this.w - 1], [i - this.w, y > 0], [i + this.w, y < this.h - 1]] as const) if (ok && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
      // The white around the letter reaches the grid's edge.
      if (left > 0) out.push({ left, right, bottom, top, size });
    }
    return out;
  }
}

/** A counter this many thousandths of an em wide and high is left alone: a bridge would be wider than it. */
const SMALL = 40;
/** A shape with more counters is a pattern, as the shaded blocks of a code font are, and is left alone. */
const MOST = 6;
/** Open round letters and figures, cut like the closed ones beside them. */
const ROUND = new Set("CGScs");

type Bridge = { readonly x: number; readonly bottom: number; readonly top: number };

/** Where bridges go: over and under each counter to the letter's edge, and through the open round letters. */
function bridges(letter: Contours, polys: readonly Poly[], em: number, round: readonly [number, number] | null): Bridge[] {
  const ink = new Ink(polys, em), unit = em / 1000;
  const least = ((SMALL * unit) / ink.cell) ** 2;
  const counters = ink.counters().filter((c) => c.size >= least);
  if (counters.length > MOST) return [];
  if (!counters.length) {
    if (!round) return [];
    const xs = letter.flatMap((c) => c.flatMap((s) => (s.y0 >= round[0] && s.y0 <= round[1] ? [s.x0] : [])));
    return xs.length ? [{ x: (Math.min(...xs) + Math.max(...xs)) / 2, bottom: round[0], top: round[1] }] : [];
  }
  const middle = (c: { left: number; right: number }) => ink.x0 + ((c.left + c.right + 1) / 2) * ink.cell;
  const found = counters.map((c) => {
    // Counters over each other, as in B and 8, share one line.
    const stack = counters.filter((d) => d.left <= c.right && d.right >= c.left);
    const x = stack.reduce((n, d) => n + middle(d), 0) / stack.length, col = ink.column(x);
    const filled = (row: number) => row >= 0 && row < ink.h && ink.cells[row * ink.w + col] === 1;
    let top = c.top, bottom = c.bottom;
    while (top < ink.h && !filled(top)) top++;
    while (filled(top)) top++;
    while (bottom >= 0 && !filled(bottom)) bottom--;
    while (filled(bottom)) bottom--;
    return { x, bottom: ink.y0 + bottom * ink.cell, top: ink.y0 + (top + 1) * ink.cell };
  });
  return [...new Set(found.map((b) => b.x))].map((x) => {
    const same = found.filter((b) => b.x === x);
    return { x, bottom: Math.min(...same.map((b) => b.bottom)), top: Math.max(...same.map((b) => b.top)) };
  });
}

function stencil(letter: Contours, polys: readonly Poly[], [gap]: readonly number[], em: number, round: readonly [number, number] | null): Drawn {
  const half = (gap! * em) / 2000;
  const edge = (v: number) => Math.floor(v) + 0.5;
  const boxes = bridges(letter, polys, em, round).map((b) => ({ left: edge(b.x - half), right: edge(b.x + half), bottom: edge(b.bottom), top: edge(b.top) }));
  const across = boxes.flatMap((b) => side(side(side(side(letter, "x", b.left, true), "x", b.right, false), "y", b.bottom, true), "y", b.top, false));
  return { whole: boxes.reduce(without, letter), parts: [{ ink: letter, letter: true }, { ink: across, letter: false }] };
}

/** A contour's width or height, the larger. */
const across = (c: readonly Segment[]) => Math.max(...(["x0", "y0"] as const).map((a) => Math.max(...c.map((s) => s[a])) - Math.min(...c.map((s) => s[a]))));

/** The letter's edge alone, `width` thick inside it; strokes thinner than two of them stay solid. */
function outlined(letter: Contours, [width]: readonly number[], em: number): Drawn {
  const clean = united(letter), inside = clean && inset(clean, (width! * em) / 1000);
  // The edge with its ink on the right, as TrueType has it, and what lies inside it running the other way: a hole.
  if (!inside?.length) return { whole: letter, parts: [{ ink: letter, letter: false }] };
  // The letter's colour lies on the line's, not under it, or its edge would show round the line.
  return { whole: [...reversed(clean!), ...inside], parts: [{ ink: letter, letter: false }, { ink: reversed(inside), letter: true }] };
}

/** How thick the letter's main strokes are, straight across. */
function thickness(clean: Contours): number {
  const polys = clean.map((c) => c.flatMap((s) => [1, 2, 3, 4].map((k) => pointAt(s, s.cx === null ? 1 : k / 4)))), found: { t: number; long: number }[] = [];
  for (const s of clean.flat()) for (const at of [0.25, 0.75]) {
    const p = pointAt(s, at), w = wayAt(s, at), len = Math.hypot(w.x, w.y);
    const t = len ? ray(polys, p, { x: -w.y / len, y: w.x / len }) : Infinity;
    if (t < Infinity) found.push({ t, long: Math.hypot(s.x1 - s.x0, s.y1 - s.y0) });
  }
  found.sort((a, b) => a.t - b.t);
  const at = (share: number, of: typeof found) => {
    let left = share * of.reduce((n, f) => n + f.long, 0);
    return of.find((f) => (left -= f.long) <= 0)?.t ?? 0;
  };
  // The stems first, as most of the edge is on them; of what is near as thick, the thinner third, so the line runs through that too.
  const stem = at(0.6, found);
  return at(0.3, found.filter((f) => f.t > 0.7 * stem && f.t < 1.4 * stem));
}

/** A letter's clean edge, and how thick its strokes are. */
type Strokes = { readonly clean: Contours | null; readonly thick: number };
/** Letters whose strokes stand for the font's. */
const STROKES = "aenohdubpHEOTR";
/** The least ink beside the line, in thousandths of an em; a letter too thin for it keeps no line. */
const BESIDE_LINE = 12;
/** Where a stroke leaves less than this share of the line's width, a hair of white, it stays solid. */
const HAIR = 0.4;
/** A line along the strokes has an edge at least this share of the letter's own. */
const REACHED = 0.4;

/** A line along the strokes left white, `width` wide in a stroke of `stroke`; the ink beside it is as thick in every letter, so a text reads as one tone. */
function inlined(letter: Contours, { clean, thick }: Strokes, [width]: readonly number[], em: number, stroke: number): Drawn {
  const unit = em / 1000;
  if (!clean) return plain(letter);
  const long = (contours: Contours) => contours.flat().reduce((n, s) => n + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0);
  const hair = (HAIR / 2) * width! * unit, first = Math.min(stroke, thick), edge = long(clean);
  // Uneven strokes, or many corners, can hide the line; along thinner ones it runs through more of the letter. Tried
  // with the thinnest line there is, not the one asked for, so a wider line never leaves more ink.
  const thinnest = EFFECTS.inline[0].min * unit * (1 - HAIR);
  let along = first, some = 0;
  for (; along > 2 * BESIDE_LINE * unit + thinnest; along *= 0.88) {
    const share = long(inset(clean, (along - thinnest) / 2) ?? []) / edge;
    if (share >= REACHED) break;
    if (!some && share >= REACHED / 2) some = along;
  }
  if (along <= 2 * BESIDE_LINE * unit + thinnest) along = some || first;
  const by = (along - width! * unit) / 2;
  if (by < BESIDE_LINE * unit) return plain(letter);
  const core = inset(clean, by + hair);
  // In a dot, and where strokes meet, the line would be a speck.
  const inside = ((core && grown(core, hair)) ?? []).filter((c) => across(c) > 2.5 * width! * unit);
  return inside.length ? { whole: [...reversed(clean), ...inside], parts: [{ ink: letter, letter: true }, { ink: reversed(inside), letter: false }] } : plain(letter);
}

/** The thinnest the side gets, in thousandths of an em: along a straight edge that nearly runs its way it would taper to a hair. */
const THIN_SIDE = 6;
/** How near the way such an edge runs, as the sine of the angle between them. */
const NEARLY = 0.35;

/** The letter's side, drawn down to the right, `depth` long and a `gap` of white clear of it; without a gap it runs on under the letter. */
function sideOf(clean: Contours, [depth, gap]: readonly number[], em: number): Contours | null {
  const unit = em / 1000, side = gap ? cast(clean, depth! * unit, -depth! * unit, gap * unit) : swept(clean, depth! * unit, -depth! * unit);
  if (!side?.length || !gap) return side && reversed(side);
  const tapers = clean.some((c) => c.some((s) => {
    const x = s.x1 - s.x0, y = s.y1 - s.y0, long = Math.hypot(x, y);
    return s.cx === null && long > gap * unit && Math.abs(x + y) < NEARLY * Math.SQRT2 * long;
  }));
  const core = tapers ? inset(side, (THIN_SIDE / 2) * unit) : null, even = core && grown(core, (THIN_SIDE / 2) * unit);
  return reversed((even ?? side).filter((c) => across(c) > 3 * THIN_SIDE * unit));
}

/** The letter on its side; in one colour the two are never without a gap, or they would run into one shape. */
function shadowed(letter: Contours, [depth, gap]: readonly number[], em: number): Drawn {
  const clean = united(letter), cast = clean && sideOf(clean, [depth!, gap || EFFECTS.shadow[1].default], em), under = clean && (gap ? cast : sideOf(clean, [depth!, 0], em));
  return { whole: cast?.length ? [...reversed(clean!), ...cast] : letter, parts: [...(under?.length ? [{ ink: under, letter: false }] : []), { ink: letter, letter: true }] };
}

/** `font`, of fixed values, with the effect drawn into every letter. */
export function drawEffect(font: Uint8Array, effect: Effect): Uint8Array {
  const tables = readTables(font);
  const need = (tag: string) => tables.get(tag) ?? (() => { throw new Error(`drawEffect: no ${tag} table`); })();
  if (tables.has("fvar")) throw new Error("drawEffect: the font still has sliders");
  need("glyf");
  const hhea = need("hhea"), hmtx = need("hmtx"), em = view(need("head")).getUint16(18), count = view(need("maxp")).getUint16(4);
  const map = glyphMap(need("cmap"));
  const heights = new Map<number, readonly [number, number]>();
  if (effect.id === "stencil") for (const [code, g] of map) {
    // An accented letter's cut stops at the letter, so its accent stays whole.
    const base = String.fromCodePoint(code).normalize("NFD")[0]!;
    if (!ROUND.has(base)) continue;
    const own = outline(tables, map.get(base.codePointAt(0)!) ?? g)?.points.map((p) => p.y);
    if (own?.length) heights.set(g, [own.reduce((a, b) => Math.min(a, b)) - 1, own.reduce((a, b) => Math.max(a, b)) + 1]);
  }
  // Half of the letters are thinner than this and half thicker; a font of other letters goes by each one's own strokes.
  const known = new Map<number, Strokes>();
  const strokesOf = (g: number): Strokes => {
    const glyph = known.has(g) ? null : outline(tables, g), clean = glyph?.points.length ? united(segments(glyph)) : null;
    const found = known.get(g) ?? { clean, thick: clean ? thickness(clean) : 0 };
    known.set(g, found);
    return found;
  };
  const strokes = effect.id !== "inline" ? [] : [...STROKES].flatMap((c) => { const g = map.get(c.codePointAt(0)!); return (g && strokesOf(g).thick) || []; }).sort((a, b) => a - b);
  const stroke = strokes[strokes.length >> 1] ?? Infinity;
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>();
  // The glyphs of a letter in two colours come after the font's own, and are as wide as it.
  const layers: { readonly of: number; readonly data: Uint8Array; readonly lsb: number }[] = [], stacks = new Map<number, Layer[]>();
  for (let g = 0; g < count; g++) {
    const glyph = outline(tables, g);
    if (!glyph?.points.length) continue;
    const letter = segments(glyph);
    const { whole, parts } = {
      outline: () => outlined(letter, effect.values, em),
      inline: () => inlined(letter, strokesOf(g), effect.values, em, stroke),
      stencil: () => stencil(letter, polygons(glyph), effect.values, em, heights.get(g) ?? null),
      shadow: () => shadowed(letter, effect.values, em),
      glitch: () => glitch(letter, effect.values, em),
    }[effect.id](), drawn = toGlyph(whole);
    if (!drawn.points.length) continue;
    const data = encodeSimple(drawn, true);
    // Renderers place a letter by its left edge and its side bearing, so the two keep their distance.
    const origin = view(glyphData(tables, g)!).getInt16(2) - view(hmtx).getInt16(lsbOffset(hhea, g));
    replaced.set(g, { data, lsb: view(data).getInt16(2) - origin });
    if (!effect.colours) continue;
    const stack: Layer[] = [];
    for (const part of parts) {
      const ink = toGlyph(part.ink);
      if (!ink.points.length) continue;
      const own = encodeSimple(ink, true);
      stack.push({ gid: count + layers.length, colour: effect.colours[part.letter ? 0 : 1] });
      layers.push({ of: g, data: own, lsb: view(own).getInt16(2) - origin });
    }
    stacks.set(g, stack);
  }
  const { grown: from, out } = layers.length ? moreGlyphs(tables, layers.map((_, i) => `colour.${i}`)) : { grown: tables, out: new Map(tables) };
  if (layers.length) {
    const metrics = view(from.get("hmtx")!), { colr, cpal } = colourTables(stacks);
    layers.forEach((l, i) => { replaced.set(count + i, l); metrics.setUint16((count + i) * 4, metrics.getUint16(l.of * 4)); });
    out.set("COLR", colr); out.set("CPAL", cpal);
  }
  writeGlyphs(from, out, replaced);
  const sticksOut = { glitch: 0.25, shadow: 0.95 }[effect.id as string];
  if (sticksOut) {
    // Room for the slices or the side that stick out; an accent of no width keeps none.
    const room = Math.round((effect.values[0]! * em * sticksOut) / 1000), metrics = view(out.get("hmtx")!), wide = from.get("hhea")!.slice();
    for (let g = 0; g < view(wide).getUint16(34); g++) {
      const at = advanceOffset(wide, g), was = metrics.getUint16(at);
      if (was) metrics.setUint16(at, was + room);
    }
    view(wide).setUint16(10, view(hhea).getUint16(10) + room);
    out.set("hhea", wide);
  }
  // The box round all letters, and how far down Windows shows them, take in what the effect drew outside them.
  const head = out.get("head")!.slice(), box = view(head), least = (at: number, v: number) => box.setInt16(at, Math.min(box.getInt16(at), v)), most = (at: number, v: number) => box.setInt16(at, Math.max(box.getInt16(at), v));
  for (const { data } of replaced.values()) { const g = view(data); least(36, g.getInt16(2)); least(38, g.getInt16(4)); most(40, g.getInt16(6)); most(42, g.getInt16(8)); }
  out.set("head", head);
  if (effect.id === "shadow" && tables.has("OS/2")) {
    const os2 = need("OS/2").slice();
    view(os2).setUint16(76, view(os2).getUint16(76) + Math.round((effect.values[0]! * em) / 1000));
    out.set("OS/2", os2);
  }
  // Written for the old outlines.
  for (const tag of ["hdmx", "LTSH", "VDMX"]) out.delete(tag);
  return writeFont(font, out);
}
