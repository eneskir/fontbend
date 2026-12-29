/**
 * Which font a word in a picture comes nearest to, and where its sliders stand then. The picture's letters are laid over
 * each font's own at one size and on one line; the fonts whose ink covers theirs best are tried again with every slider.
 * No edge is taken from the picture: only the sliders of an open font move.
 */
import type { Axis } from "./axis";
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import { segments } from "./glyf";
import { advanceOffset } from "./newaxes";
import { seedVariable } from "./seed";
import { readTables, view, writeFont } from "./sfnt";
import { addAxes, type SyntheticAxis } from "./synth";
import { lettersOf } from "./letters";
import { thicken } from "./thicken";
import { deltasFor, normalizer, scalar } from "./variation";
import { boxAround, withMarks, type Ink, type Part } from "./trace";

type Box = Omit<Part, "area">;
/** One letter of the picture: its parts and the box around them, in pixels. */
export type Seen = { readonly which: readonly number[]; readonly box: Box };
/** A letter, or a few that touch, told by its characters, its ink on a small grid with `PAD` cells of paper around, and its box on the picture at the grid's scale. */
type Cell = { readonly char: string; readonly w: number; readonly h: number; readonly ink: Float32Array; readonly sum: number; readonly box: Box };
export type Candidate = { readonly id: string; readonly font: Uint8Array; readonly axes: readonly Axis[] };
/** `off`: the share of ink that lies elsewhere, 0 for the same letters to 1. */
export type Match = { readonly id: string; readonly values: Readonly<Record<string, number>>; readonly off: number };

/** The tallest letter's height on the grid, less where the picture is small, and the paper around each, where a candidate's ink may lie. */
const HIGH = 48, PAD = 14;
/** The letters compared, each character once: more add time and little else. */
const MOST = 10;
/** Where the first look puts each slider, as shares of its range; the rest wait at their default. */
const FIRST: Readonly<Record<string, readonly number[]>> = { wght: [0, 0.25, 0.5, 0.75, 1], wdth: [0, 0.25, 0.5, 0.75, 1], slnt: [0, 1], opsz: [0, 1], MONO: [0, 1], CASL: [0, 1] };
/** The fonts tried again with every slider. */
const AGAIN = 7;
/** The places on the sliders each of those starts from. */
const STARTS = 2;
/** What a slider's way across its range costs, so that one that tells nothing stays where the font has it. */
const PULL = 0.004;

/** The picture's letters in reading order. */
export function lettersIn(ink: Ink): Seen[] {
  const taken = new Set<number>(), all: Seen[] = [];
  for (const n of ink.parts.map((_, i) => i + 1).sort((a, b) => ink.parts[b - 1]!.area - ink.parts[a - 1]!.area)) {
    if (taken.has(n)) continue;
    const which = withMarks(ink, n).filter((k) => !taken.has(k));
    for (const k of which) taken.add(k);
    all.push({ which, box: boxAround(ink, which) });
  }
  // Letters that share some height are on one line.
  const lines: Seen[][] = [];
  for (const s of all.sort((a, b) => a.box.t - b.box.t)) {
    const line = lines.find((l) => { const t = Math.min(...l.map((q) => q.box.t)), b = Math.max(...l.map((q) => q.box.b)); return Math.min(b, s.box.b) - Math.max(t, s.box.t) > 0.3 * Math.min(b - t, s.box.b - s.box.t); });
    if (line) line.push(s); else lines.push([s]);
  }
  return lines.flatMap((l) => l.sort((a, b) => a.box.l - b.box.l));
}

/** The picture's shapes with the characters of each: letters that touch are one shape, and a letter whose hairlines are lost is more than one. `font` tells how wide each letter usually is. */
export function told(ink: Ink, seen: readonly Seen[], text: string, font: Uint8Array): { readonly seen: Seen; readonly chars: string }[] {
  const chars = [...text.normalize("NFC")].filter((c) => c.trim()), n = seen.length, m = chars.length;
  if (!n || !m) return [];
  if (n === m) return seen.map((s, i) => ({ seen: s, chars: chars[i]! }));
  const letters = lettersOf(font, false), wide = chars.map((c) => letters(c, {})?.advance || 500), sum = (of: readonly number[]) => of.reduce((a, b) => a + b, 0);
  const box = (i: number, to: number) => boxAround(ink, seen.slice(i, to).flatMap((s) => s.which));
  // Shapes that stand on one another's line make up its length; how much of it an average letter takes tells the size.
  let length = 0;
  for (let i = 0, from = 0; i < n; i++) if (i === n - 1 || seen[i + 1]!.box.l < seen[i]!.box.l) { const { l, r } = box(from, i + 1); length += r - l; from = i + 1; }
  const unit = length / sum(wide), cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity)), from = cost.map((row) => row.map(() => [0, 0] as readonly [number, number]));
  cost[0]![0] = 0;
  // The way to share them out, one letter to a few shapes or a few letters to one shape, that comes nearest to the letters' usual widths.
  const go = (i: number, j: number, i1: number, j1: number) => {
    const { l, r } = box(i, i1), c = cost[i]![j]! + Math.abs(Math.log((r - l) / (unit * sum(wide.slice(j, j1)))));
    if (c < cost[i1]![j1]!) { cost[i1]![j1] = c; from[i1]![j1] = [i, j]; }
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    if (cost[i]![j] === Infinity) continue;
    for (let k = 1; k <= 6 && i + k <= n; k++) go(i, j, i + k, j + 1);
    for (let k = 2; j + k <= m; k++) go(i, j, i + 1, j + k);
  }
  if (cost[n]![m] === Infinity) return [];
  const out: { seen: Seen; chars: string }[] = [];
  for (let i = n, j = m; i > 0;) { const [a, b] = from[i]![j]!; out.unshift({ seen: { which: seen.slice(a, i).flatMap((s) => s.which), box: box(a, i) }, chars: chars.slice(b, j).join("") }); i = a; j = b; }
  return out;
}

/** Each shape on its grid, and how wide a pixel of the picture is there. */
function cellsOf(ink: Ink, shapes: ReturnType<typeof told>): { readonly cells: readonly Cell[]; readonly grain: number } {
  const chars = shapes.map((s) => s.chars), seen = shapes.map((s) => s.seen), depths: number[] = [];
  // The darkest places tell how dark ink is; a thin stroke of a small picture never gets that dark.
  for (const s of seen) {
    const mine = new Set(s.which);
    for (let y = s.box.t; y < s.box.b; y++) for (let x = s.box.l; x < s.box.r; x++) { const at = y * ink.width + x; if (mine.has(ink.label[at]!)) depths.push(ink.dark[at]!); }
  }
  const full = depths.sort((a, b) => a - b)[Math.floor(depths.length * 0.95)] || 1;
  const pick = seen.map((s, i) => ({ s, char: chars[i]! })).filter(({ char }, i) => chars.indexOf(char) === i).slice(0, MOST);
  const q = Math.min(1.2, HIGH / Math.max(...pick.map(({ s }) => s.box.b - s.box.t)));
  const cells = pick.map(({ s, char }) => {
    const { box } = s, mine = new Set(s.which), w = Math.ceil((box.r - box.l) * q) + 2 * PAD, h = Math.ceil((box.b - box.t) * q) + 2 * PAD, cells = new Float32Array(w * h), step = 1 / q, fine = Math.max(1, Math.ceil(step * 1.5));
    const at = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= ink.width || y >= ink.height) return 0;
      const n = ink.label[y * ink.width + x]!;
      const v = n === 0 || mine.has(n) ? ink.dark[y * ink.width + x]! / full : 0;
      return v < 0.1 ? 0 : Math.min(1, v);
    };
    const smooth = (x: number, y: number) => {
      const x0 = Math.floor(x - 0.5), y0 = Math.floor(y - 0.5), fx = x - 0.5 - x0, fy = y - 0.5 - y0;
      return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    };
    let sum = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let v = 0;
      for (let b = 0; b < fine; b++) for (let a = 0; a < fine; a++) v += smooth(box.l + (i - PAD + (a + 0.5) / fine) * step, box.t + (j - PAD + (b + 0.5) / fine) * step);
      sum += cells[j * w + i] = v / fine ** 2;
    }
    return { char, w, h, ink: cells, sum, box: { l: box.l * q, t: box.t * q, r: box.r * q, b: box.b * q } };
  });
  return { cells, grain: q };
}

/** The edge of letters side by side as straight stretches, x and y by turns, and their box. */
type Edge = { readonly lines: readonly number[]; readonly l: number; readonly r: number; readonly b: number; readonly t: number };

/** The edges of a few letters of one font at slider values; null when it lacks one. What each slider does to each point is worked out once, as the letters are drawn hundreds of times. */
function drawer(font: Uint8Array): (chars: string, values: Readonly<Record<string, number>>) => Edge | null {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), gvar = tables.get("gvar")!, hmtx = view(tables.get("hmtx")!), coordsAt = normalizer(tables);
  const read = (c: string) => {
    const g = map.get(c.codePointAt(0)!), flat = g === undefined ? null : flatten(tables, gvar, g);
    if (g === undefined || !flat) return null;
    const { glyph } = flat, n = glyph.points.length;
    return { glyph, advance: hmtx.getUint16(advanceOffset(tables.get("hhea")!, g)), moves: flat.tuples.map((t) => ({ t, by: deltasFor(t, glyph), from: t.dx[n] ?? 0, to: t.dx[n + 1] ?? 0 })) };
  };
  const known = new Map<string, ReturnType<typeof read>>();
  return (chars, values) => {
    const lines: number[] = [], coords = coordsAt(values);
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity, pen = 0;
    const line = (x0: number, y0: number, x1: number, y1: number) => { lines.push(x0, y0, x1, y1); l = Math.min(l, x1); r = Math.max(r, x1); b = Math.min(b, y1); t = Math.max(t, y1); };
    for (const c of chars) {
      if (!known.has(c)) known.set(c, read(c));
      const letter = known.get(c);
      if (!letter) return null;
      const { points, ends } = letter.glyph, xs = points.map((p) => p.x), ys = points.map((p) => p.y);
      let from = 0, advance = letter.advance;
      for (const m of letter.moves) {
        const share = scalar(m.t, coords);
        if (!share) continue;
        const [dx, dy] = m.by;
        for (let i = 0; i < xs.length; i++) { xs[i]! += share * dx[i]!; ys[i]! += share * dy[i]!; }
        from += share * m.from; advance += share * (m.to - m.from);
      }
      for (const ring of segments({ ends, points: points.map((p, i) => ({ x: xs[i]! - from + pen, y: ys[i]!, on: p.on })) })) for (const s of ring) {
        if (s.cx === null || s.cy === null) { line(s.x0, s.y0, s.x1, s.y1); continue; }
        let x = s.x0, y = s.y0;
        for (let i = 1; i <= BENDS; i++) {
          const k = i / BENDS, u = 1 - k, X = u * u * s.x0 + 2 * u * k * s.cx + k * k * s.x1, Y = u * u * s.y0 + 2 * u * k * s.cy + k * k * s.y1;
          line(x, y, X, Y);
          x = X; y = Y;
        }
      }
      pen += advance;
    }
    return { lines, l, r, b, t };
  };
}

/** The straight stretches a bend is drawn with. */
const BENDS = 4;
/** Lines of the grid looked at in each row of cells. */
const FINE = 3;
/** Fills `out` with how much of each cell the edge's ink covers; overlapping parts are ink once. */
function fill(lines: readonly number[], out: Float32Array, w: number, h: number, k: number, dx: number, dy: number) {
  out.fill(0);
  const cross: number[][] = Array.from({ length: h * FINE }, () => []);
  for (let i = 0; i < lines.length; i += 4) {
    let x0 = lines[i]! * k + dx, y0 = (dy - lines[i + 1]! * k) * FINE - 0.5, x1 = lines[i + 2]! * k + dx, y1 = (dy - lines[i + 3]! * k) * FINE - 0.5, way = 1;
    if (y0 === y1) continue;
    if (y0 > y1) { [x0, y0, x1, y1] = [x1, y1, x0, y0]; way = -1; }
    const slope = (x1 - x0) / (y1 - y0);
    for (let y = Math.max(0, Math.ceil(y0)); y < y1 && y < cross.length; y++) cross[y]!.push(x0 + (y - y0) * slope, way);
  }
  cross.forEach((row, y) => {
    for (let i = 2; i < row.length; i += 2) for (let j = i; j && row[j - 2]! > row[j]!; j -= 2) { [row[j - 2], row[j]] = [row[j]!, row[j - 2]!]; [row[j - 1], row[j + 1]] = [row[j + 1]!, row[j - 1]!]; }
    const at = Math.floor(y / FINE) * w;
    let wind = 0;
    for (let i = 0; i + 2 < row.length; i += 2) {
      wind += row[i + 1]!;
      if (!wind) continue;
      const from = Math.max(0, row[i]!), to = Math.min(w, row[i + 2]!);
      for (let x = Math.floor(from); x < to; x++) out[at + x]! += (Math.min(to, x + 1) - Math.max(from, x)) / FINE;
    }
  });
}

/** Each cell shares its ink with those within `r` of it, first along the rows, then along the columns. */
function blur(ink: Float32Array, w: number, h: number, r: number) {
  const was = new Float32Array(Math.max(w, h));
  const run = (from: number, by: number, n: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) was[i] = ink[from + i * by]!;
    for (let i = -r; i < n; i++) {
      if (i + r < n) sum += was[i + r]!;
      if (i - r - 1 >= 0) sum -= was[i - r - 1]!;
      if (i >= 0) ink[from + i * by] = sum / (2 * r + 1);
    }
  };
  for (let y = 0; y < h; y++) run(y * w, 1, w);
  for (let x = 0; x < w; x++) run(x, w, h);
}

/** How far a font's letters are from the picture's at slider values, or null when it lacks one of them. */
function measure({ cells, grain }: ReturnType<typeof cellsOf>, font: Uint8Array): (values: Readonly<Record<string, number>>) => number | null {
  const letters = drawer(font), grids = cells.map((c) => new Float32Array(c.w * c.h)), soft = Math.round(0.6 * grain);
  return (values) => {
    const drawn = cells.map((c) => letters(c.char, values));
    if (drawn.some((d) => !d?.lines.length)) return null;
    // One size and one line for the whole word, from where its letters begin and end in height.
    let n = 0, my = 0, mY = 0, yy = 0, yY = 0;
    drawn.forEach((d, i) => { const { t, b } = cells[i]!.box; for (const [y, Y] of [[d!.t, t], [d!.b, b]] as const) { n++; my += y; mY += Y; yy += y * y; yY += y * Y; } });
    const k = -(yY - (my * mY) / n) / (yy - (my * my) / n), line = (mY + k * my) / n;
    if (!(k > 0)) return null;
    let off = 0, all = 0;
    cells.forEach((c, i) => {
      const d = drawn[i]!, out = grids[i]!;
      fill(d.lines, out, c.w, c.h, k, PAD + (c.box.r - c.box.l) / 2 - (k * (d.l + d.r)) / 2, PAD + line - c.box.t);
      if (soft) blur(out, c.w, c.h, soft);
      for (let at = 0; at < out.length; at++) { off += Math.abs(out[at]! - c.ink[at]!); all += out[at]!; }
      all += c.sum;
    });
    return off / all;
  };
}

/** The Weight that Fontbend draws for a font of one weight. */
const thickens = (a: Axis) => a.tag === "wght" && a.synthetic === "drawn";

/** A font with the Weight, Width and Slant Fontbend adds to it, for its letters' shapes alone: its spacing and its other forms are left out. */
export function shapesOnly(font: Uint8Array, axes: readonly Axis[]): Uint8Array {
  const tables = new Map([...readTables(font)].filter(([tag]) => !["GPOS", "GSUB", "GDEF", "HVAR", "MVAR", "STAT"].includes(tag)));
  const added = axes.filter((a): a is SyntheticAxis => a.synthetic === "map");
  const bare = writeFont(font, tables), moved = axes.some(thickens) ? thicken(seedVariable(bare)) : bare;
  return added.length ? addAxes(moved, added) : moved === bare ? font : moved;
}

/** The sliders the picture can say something about: a font's own, and Weight, Width and Slant where Fontbend adds them. */
const moving = (axes: readonly Axis[]) => axes.filter((a) => a.max > a.min && (a.synthetic === undefined || a.synthetic === "map" || thickens(a)));

/** The fonts from the nearest to the farthest; those that lack one of the letters are left out. `tell` hears how far the work is, 0 to 1. */
export function match(ink: Ink, shapes: ReturnType<typeof told>, fonts: readonly Candidate[], tell: (share: number) => void = () => {}): Match[] {
  type Spot = { readonly values: Record<string, number>; readonly off: number };
  const cells = cellsOf(ink, shapes), first: { of: Candidate; starts: Spot[] }[] = [];
  fonts.forEach((of, i) => {
    const at = measure(cells, of.font), axes = moving(of.axes);
    let spots: Record<string, number>[] = [{}];
    for (const a of axes) if (FIRST[a.tag]) spots = spots.flatMap((s) => FIRST[a.tag]!.map((share) => ({ ...s, [a.tag]: a.min + share * (a.max - a.min) })));
    const tried: Spot[] = [];
    for (const values of spots) { const off = at(values); if (off === null) break; tried.push({ values, off }); }
    if (tried.length) first.push({ of, starts: tried.sort((a, b) => a.off - b.off).slice(0, STARTS) });
    tell((0.5 * (i + 1)) / fonts.length);
  });
  first.sort((a, b) => a.starts[0]!.off - b.starts[0]!.off);
  return first.map((f, i) => {
    if (i >= AGAIN) return { id: f.of.id, ...f.starts[0]! };
    // Read again: what the first look read of every font would fill the memory over hundreds of them.
    const off = measure(cells, f.of.font), axes = moving(f.of.axes), known = new Map<string, number | null>();
    // The ways from several starts meet, so each place is measured once.
    const at = (v: Record<string, number>) => { const key = axes.map((a) => v[a.tag] ?? a.default).join(); if (!known.has(key)) known.set(key, off(v)); return known.get(key)!; };
    const far = (v: Record<string, number>) => axes.reduce((sum, a) => sum + Math.abs((v[a.tag] ?? a.default) - a.default) / (a.max - a.min), 0) * PULL;
    const ends = f.starts.map((start) => {
      let { values } = start, cost = start.off + far(values);
      for (const step of [0.2, 0.1, 0.05, 0.025, 0.0125]) for (let round = 0, moved = true; moved && round < 4; round++) {
        moved = false;
        for (const a of axes) for (const way of [1, -1]) for (;;) {
          const was = values[a.tag] ?? a.default, v = Math.min(a.max, Math.max(a.min, was + way * step * (a.max - a.min)));
          if (v === was) break;
          const next = { ...values, [a.tag]: v }, now = at(next)! + far(next);
          if (now >= cost - 1e-6) break;
          values = next; cost = now; moved = true;
        }
      }
      return { values, cost };
    }).sort((a, b) => a.cost - b.cost);
    tell(0.5 + (0.5 * (i + 1)) / Math.min(AGAIN, first.length));
    return { id: f.of.id, values: ends[0]!.values, off: ends[0]!.cost - far(ends[0]!.values) };
  }).sort((a, b) => a.off - b.off);
}

/** A word as the font draws it at slider values: its edge as an SVG path, y down from the line, and its width, in thousandths of an em. */
export function wordPath(font: Uint8Array, text: string, values: Readonly<Record<string, number>>): { readonly path: string; readonly width: number } {
  const edge = drawer(font)(text, values), k = 1000 / view(readTables(font).get("head")!).getUint16(18);
  if (!edge) return { path: "", width: 0 };
  let path = "", x = NaN, y = NaN;
  for (let i = 0; i < edge.lines.length; i += 4) {
    const [x0, y0, x1, y1] = edge.lines.slice(i, i + 4).map((v, j) => Math.round(v * (j % 2 ? -k : k))) as [number, number, number, number];
    path += `${x0 === x && y0 === y ? "" : `M${x0} ${y0}`}L${x1} ${y1}`;
    x = x1; y = y1;
  }
  return { path, width: Math.round(edge.r * k) };
}
