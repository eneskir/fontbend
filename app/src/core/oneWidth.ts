/**
 * Any font with every letter as wide as the next, as in a font for code: each is drawn into one cell at every place its
 * sliders reach. A wide letter is squeezed and its uprights brought back to their thickness; a narrow one is widened a
 * little; i, l, I, j and 1 get feet where the font gives them none, so they fill the cell and are told apart.
 */
import { donorLetters, glyphOf, measure, type Letter, type Measure } from "./addScript";
import { glyphMap } from "./cmap";
import { codingOffers } from "./coding";
import { masters, type Dot, type Drawn, type Own, type V } from "./everywhere";
import { outline } from "./glyf";
import { glyphNames } from "./glyphNames";
import { readGsub, writeGsub, writeSingles } from "./gsub";
import { widenGvar, type Written } from "./gvar";
import { advanceOffset, fvarTags, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { area, polygons } from "./polygons";
import { inkAt, stemAt } from "./stem";
import { rewidened } from "./thicken";
import { encodeSimple } from "./transform";
import { axisRanges } from "./variation";

/** The cell, of the mean width of these letters: a little wider, as a cell must hold an m. */
const CELL = 1.05, MEASURED = "nouda0";
/** Shares of the cell: the most ink of a letter about as wide as it, and of one far wider. */
const INK = 0.84, INK_WIDE = 0.95;
/** The most a narrow letter is widened. */
const WIDEN = 1.3;
/** How much of the thickness an upright loses, squeezed, it gets back; the rest keeps white between the many of an m. */
const RESTORED = 0.8;
/** The most a widened letter's strokes may grow. */
const THICKER = 1.03;
/** Glyphs that join letters would no longer stand one to a cell. */
const LIGATURES = new Set(["liga", "clig", "dlig", "hlig"]), MULTIPLE = 2;
/** Where the stem stands in the cell, and where its foot and head start and end; a head with no end stops at the stem. */
type Feet = { readonly stem: number; readonly foot: readonly [number, number] | null; readonly head: readonly [number, number | null] | null };
const FEET: Readonly<Record<string, Feet>> = {
  i: { stem: 0.53, foot: [0.14, 0.89], head: [0.18, null] },
  l: { stem: 0.53, foot: [0.14, 0.89], head: [0.18, null] },
  I: { stem: 0.5, foot: [0.16, 0.84], head: [0.16, 0.84] },
  j: { stem: 0.62, foot: null, head: [0.22, null] },
  "1": { stem: 0.53, foot: [0.14, 0.89], head: null },
};
/** Letters drawn like those, that Unicode does not take apart: ı ȷ ł, and і ј І ӏ Ӏ of Cyrillic. */
const ALIKE: Readonly<Record<string, string>> = { "\u{131}": "i", "\u{237}": "j", "\u{142}": "l", "\u{456}": "i", "\u{458}": "j", "\u{406}": "I", "\u{4CF}": "l", "\u{4C0}": "I" };
/** The letter under a dot. */
const BARE: Readonly<Record<string, string>> = { i: "\u{131}", j: "\u{237}" };
/** A stem's end at least this many times as wide as the stem has a foot already. */
const HAS_FEET = 1.35;

/** What the font's letters measure at one place on its sliders, and the cell there. */
type Place = { readonly small: Measure; readonly big: Measure; readonly cell: number };

/** The end of an axis, as the font counts places on it. */
const ONE = 0x4000;

const codeOf = (c: string) => c.codePointAt(0)!;
const boxOf = (xs: readonly number[]) => ({ l: Math.min(...xs), r: Math.max(...xs) });

/** Whether the font has stems to measure, by its letters as they stand; one put together from dots or squares has none. */
function measurable(tables: Map<string, Uint8Array>, map: ReadonlyMap<number, number>): boolean {
  const look = (c: string): Letter | null => {
    const g = map.get(codeOf(c)), o = g === undefined ? null : outline(tables, g);
    return o?.points.length ? { xs: o.points.map((p) => p.x), ys: o.points.map((p) => p.y), on: o.points.map((p) => p.on), ends: o.ends, advance: 0 } : null;
  };
  const l = look("l"), tall = (ys: readonly number[]) => Math.max(...ys) - Math.min(...ys);
  return !!l && byContour(l.ends, l.ys).some((part) => tall(part) > tall(l.ys) / 2) && measure(look, true) !== null;
}

/** Whether `oneWidth` has something to do for the font: its letters differ in width, and can be measured. */
export function oneWidthOffer(font: Uint8Array): boolean {
  const tables = readTables(font), cmap = tables.get("cmap");
  return !!cmap && tables.has("glyf") && !codingOffers(font) && measurable(tables, glyphMap(cmap));
}

/** `font` with every glyph that takes room as wide as the next; the font itself where its letters can't be measured. */
export function oneWidth(font: Uint8Array): Uint8Array {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!);
  if (!measurable(tables, map)) return font;
  const hhea = tables.get("hhea")!, old = view(tables.get("hmtx")!), count = view(tables.get("maxp")!).getUint16(4);
  const taking = Array.from({ length: count }, (_, g) => g).filter((g) => old.getUint16(advanceOffset(hhea, g)) > 0);
  // What letters look like and how wide the cell is, at each place a glyph has a drawing for.
  const { at: letters } = donorLetters(font), places = new Map<string, Place | null>(), tags = tables.has("fvar") ? fvarTags(tables.get("fvar")!) : [], axes = tags.length, wdth = tags.indexOf("wdth"), wght = tags.indexOf("wght"), range = axisRanges(tables)[wght], ends = range ? [range.min < range.def ? -ONE : 0, range.max > range.def ? ONE : 0] : [0];
  const placeAt = (coords: readonly number[]): Place | null => {
    const key = coords.join();
    if (!places.has(key)) {
      // A Bold's cell is a Regular's, so both stand in the same columns; only the font's own Width changes it.
      // It lies midway between what the lightest and the heaviest would take.
      const look = letters(coords), wides = ends.flatMap((w) => { const plain = letters(coords.map((v, k) => (k === wdth ? v : k === wght ? w : 0))); return [...MEASURED].flatMap((c) => plain(c)?.advance ?? []); }), small = measure(look, true);
      places.set(key, small && wides.length ? { small, big: measure(look, false) ?? small, cell: Math.round((wides.reduce((n, w) => n + w, 0) / wides.length) * CELL) } : null);
    }
    return places.get(key)!;
  };
  const own = placeAt(Array.from({ length: axes }, () => 0));
  if (!own) return font;
  const { cell } = own;
  // The n goes with each glyph where the cell varies, so all vary alike.
  const n = map.get(codeOf("n"))!, beside = wdth >= 0 ? [n] : [];

  const chars = charsOf(map, glyphNames(tables)), replaced = new Map<number, { data: Uint8Array; lsb: number }>(), varied = new Map<number, readonly Written[]>(), wide = new Map<number, number>();
  const post = tables.get("post")?.slice(), inCell = drawer(letters(Array.from({ length: axes }, () => 0)), Math.abs(own.small.lean) > 0.06 && !(post && view(post).getInt32(4)));
  for (const g of taking) {
    const { places: at, read, written } = masters(tables, [g, ...beside]), glyph = read(g), here = at.map(placeAt);
    if (!glyph || here.some((p) => !p)) continue;
    const all = here as Place[], w = written(glyph.drawn.length ? inCell(glyph, chars.get(g) ?? "", all) : [], all.map((p) => p.cell));
    if (w.glyph.points.length) replaced.set(g, { data: encodeSimple(w.glyph, true), lsb: Math.min(...w.glyph.points.map((p) => p.x)) });
    varied.set(g, w.tuples);
    wide.set(g, w.advance);
  }

  const out = new Map(tables), head = hhea.slice();
  writeGlyphs(tables, out, replaced);
  const hmtx = view(out.get("hmtx")!);
  for (const [g, w] of wide) hmtx.setUint16(advanceOffset(hhea, g), w);
  view(head).setUint16(10, cell);
  out.set("hhea", head);
  if (tables.has("gvar")) out.set("gvar", widenGvar(tables.get("gvar")!, 0, new Map(), varied));
  // The old widths' variations, and the room and places between letters that were made for them.
  for (const tag of ["HVAR", "GPOS", "kern", "hdmx"]) out.delete(tag);
  if (tables.has("GSUB")) {
    const gsub = readGsub(tables.get("GSUB")!);
    // Nor is a letter split in two: its accent would need the places taken out above, and a stroke that joins handwriting the old widths.
    const whole = gsub.lookups.map((l) => (l.type === MULTIPLE ? { type: 1, flag: 0, markSet: null, data: [writeSingles([[0, 0]])] } : l));
    out.set("GSUB", writeGsub({ ...gsub, lookups: whole, features: gsub.features.map((f) => (LIGATURES.has(f.tag) ? { ...f, lookups: [] } : f)) }));
  }
  const os2 = tables.get("OS/2")?.slice();
  if (post) { view(post).setUint32(12, 1); out.set("post", post); }
  // PANOSE of a text font: every letter as wide (9).
  if (os2) { view(os2).setInt16(2, cell); if (os2[32]! <= 2) { os2[32] = 2; os2[35] = 9; } out.set("OS/2", os2); }
  return writeFont(font, out);
}

/** The character each glyph draws: its own, or that of the glyph it is a variant of by name ("i.loclTRK"). */
function charsOf(map: ReadonlyMap<number, number>, names: readonly string[]): Map<number, string> {
  const out = new Map<number, string>(), named = new Map<string, string>([["idotaccent", "i"]]);
  for (const [c, g] of map) if (!out.has(g)) { out.set(g, String.fromCodePoint(c)); named.set(names[g]!, String.fromCodePoint(c)); }
  names.forEach((n, g) => { const c = out.has(g) ? undefined : named.get(n.split(".")[0]!); if (c) out.set(g, c); });
  return out;
}

function letterAt({ drawn, advance }: Own, i: number): Letter {
  const dots = drawn.flat();
  let last = -1;
  return { xs: dots.map((p) => p.x[i]!), ys: dots.map((p) => p.y[i]!), on: dots.map((p) => p.on), ends: drawn.map((o) => (last += o.length)), advance: advance[i]! };
}

/** The heights of the contour that stands lowest: a stem, where a dot stands over it. */
const lowest = (l: Letter) => byContour(l.ends, l.ys).reduce((p, q) => (Math.min(...q) < Math.min(...p) ? q : p));
/** Each contour's share of a list with one number for each point. */
const byContour = (ends: readonly number[], of: readonly number[]) => ends.map((e, k) => of.slice(k ? ends[k - 1]! + 1 : 0, e + 1));

type Bar = { readonly l: number; readonly r: number; readonly b: number; readonly t: number };
/** A letter without its marks in the cell: its places along x, its feet, and where a mark over a place goes. */
type Set = { readonly xs: readonly number[]; readonly bars: readonly Bar[]; readonly over: (x: number) => number };

/** Draws glyphs into the cell. `plain` gives a letter as the font draws it at its default; a letter met again under an accent is worked out once. `hand`: it leans though the font calls itself upright, as handwriting does, and gets no feet. */
function drawer(plain: (c: string) => Letter | null, hand: boolean) {
  const known = new Map<string, Set>();

  /** Which contours of a glyph are marks: those its letter without them does not have, such as the dot of an i. */
  const marksOf = (letter: Letter, char: string): readonly boolean[] => {
    const parts = char.normalize("NFD"), bare = BARE[parts[0]!] ?? (parts.length > 1 ? parts[0]! : ""), alone = bare && bare !== char ? plain(bare) : null;
    const shape = (l: Letter) => byContour(l.ends, l.ys).map((ys) => ys.map(Math.round).join()), own = shape(letter);
    if (!alone) return own.map(() => false);
    const left = shape(alone), marks = own.map((c) => { const k = left.indexOf(c); if (k < 0) return true; left.splice(k, 1); return false; });
    return left.length ? own.map(() => false) : marks;
  };

  const settle = (letter: Letter, w: number, m: Measure, word: boolean, adds: Feet | null): Set => {
    const key = `${w} ${m.stem} ${adds?.stem} ${letter.advance} ${letter.xs.map((v) => v.toFixed(1)).join()} ${letter.ys.map((v) => v.toFixed(1)).join()}`, met = known.get(key);
    if (met) return met;
    const xs = fitted(letter, w, m, word), was = boxOf(letter.xs), now = boxOf(xs);
    let set: Set = { xs, bars: [], over: (x) => now.l + ((x - was.l) / (was.r - was.l || 1)) * (now.r - now.l) };
    if (adds) {
      const middle = (of: readonly number[]) => inkAt(glyphOf({ ...letter, xs: [...of] }), m.tall * 0.5).at(-1), old = middle(letter.xs), [a, b] = middle(xs) ?? [w / 2, w / 2], by = adds.stem * w - (a + b) / 2;
      // On a letter that leans, a foot and a head stand where the stem is at their height.
      const thick = (b - a) * Math.min(0.92, Math.max(0.35, m.level)), top = Math.max(...lowest(letter)), { foot: f, head: h } = adds, from = old ? (old[0] + old[1]) / 2 : 0;
      const low = -m.lean * m.tall * 0.5, high = m.lean * (top - thick / 2 - m.tall * 0.5);
      const bars = [...(f ? [{ l: f[0] * w + low, r: f[1] * w + low, b: 0, t: thick }] : []), ...(h ? [{ l: h[0] * w + high, r: (h[1] === null ? b + by : h[1] * w) + high, b: top - thick, t: top }] : [])];
      set = { xs: xs.map((x) => x + by), bars, over: (x) => adds.stem * w + x - from };
    }
    known.set(key, set);
    return set;
  };

  return (own: Own, char: string, places: readonly Place[]): Drawn => {
    const base = ALIKE[char] ?? char.normalize("NFD")[0] ?? "", capital = base === "1" || (char !== "" && char.toLowerCase() !== char), dotted = char === "\u{2025}" || char === "\u{2026}", word = /[\p{L}\p{N}]/u.test(char);
    const about = (i: number) => (capital ? places[i]!.big : places[i]!.small), tall = about(0).tall, first = letterAt(own, 0), feet = FEET[base], marks = marksOf(first, char);
    /** The letter without its marks. */
    const body = (letter: Letter): Letter => {
      const keep = <T>(of: readonly T[]): T[] => letter.ends.flatMap((e, k) => (marks[k] ? [] : of.slice(k ? letter.ends[k - 1]! + 1 : 0, e + 1)));
      let last = -1;
      return { xs: keep(letter.xs), ys: keep(letter.ys), on: keep(letter.on), ends: letter.ends.flatMap((e, k) => (marks[k] ? [] : [(last += e - (k ? letter.ends[k - 1]! : -1))])), advance: letter.advance };
    };
    const plainLetter = body(first), shape = glyphOf(plainLetter), stem = feet && inkAt(shape, tall * 0.5).at(-1), stands = lowest(plainLetter);
    const narrow = (y: number) => { const ink = inkAt(shape, y); return !!stem && ink.length === 1 && ink[0]![1] - ink[0]![0] < HAS_FEET * (stem[1] - stem[0]); };
    const lacks = feet && !hand && { ...feet, foot: feet.foot && narrow(tall * 0.02) ? feet.foot : null, head: feet.head && narrow(Math.max(...stands) - tall * 0.03) ? feet.head : null };
    // A foot the font draws already comes with its own head, such as the flag of a serif l.
    const adds = lacks && (lacks.foot || (!feet.foot && lacks.head)) ? lacks : null;
    const bars: (readonly Bar[])[] = [];
    const xs = places.map(({ cell: w }, i) => {
      const letter = letterAt(own, i);
      if (dotted) return spread(letter, w);
      const { xs, bars: b, over } = settle(body(letter), w, about(i), word, adds), parts = byContour(letter.ends, letter.xs);
      bars.push(b);
      let n = 0;
      return parts.flatMap((of, k) => {
        if (!marks[k]) return of.map(() => xs[n++]!);
        const { l, r } = boxOf(of), mid = (l + r) / 2, to = over(mid);
        return of.map((x) => to + x - mid);
      });
    });
    // Drawn round the way the letter is, so where they overlap both are ink.
    const clockwise = polygons(shape).reduce((n, p) => n + area(p), 0) < 0;
    const more = (bars[0] ?? []).map((_, k): Dot[] => {
      const v = (of: keyof Bar): V => bars.map((all) => all[k]![of]), l = v("l"), r = v("r"), b = v("b"), t = v("t");
      const ring = [{ on: true, x: l, y: b }, { on: true, x: l, y: t }, { on: true, x: r, y: t }, { on: true, x: r, y: b }];
      return clockwise ? ring : ring.reverse();
    });
    let n = 0;
    return [...own.drawn.map((c) => c.map((p) => { const i = n++; return { ...p, x: xs.map((of) => of[i]!) }; })), ...more];
  };
}

/** A letter's places along x in a cell `w` wide. */
function fitted(letter: Letter, w: number, m: Measure, word: boolean): number[] {
  const { l, r } = boxOf(letter.xs), ink = r - l, ratio = letter.advance / w;
  if (!(ink > 0)) return letter.xs.map(() => w / 2);
  const most = w * (INK + (INK_WIDE - INK) * Math.min(1, Math.max(0, (ratio - 1.1) / 0.4)));
  const goal = Math.min(most, ratio < 1 && word ? ink * Math.min(WIDEN, ratio ** -0.5) : ink), stem = Math.min(m.stem, ink * 0.45, strokeOf(letter) ?? Infinity);
  let xs: readonly number[] = letter.xs;
  if (Math.abs(goal / ink - 1) > 0.02) {
    // Scaled so that, its uprights back at their thickness, it is as wide as wanted.
    const back = stem * (goal < ink ? RESTORED : 1), s = Math.max(0.3, (goal - back) / (ink - back)), by = (back * (1 - s)) / 2;
    xs = xs.map((x) => (x - l) * s);
    const moves = rewidened(glyphOf({ ...letter, xs: [...xs] }), { xHeight: m.tall, capital: m.tall * 1.4, stem: m.stem, level: m.level, lean: m.lean }, by, { left: -w, right: w * 2 });
    if (moves) xs = xs.map((x, i) => x + moves[i]!);
    // Widened, a stem alone or one between serifs has little white to grow into: no wider than leaves its thickness.
    const was = goal > ink ? strokeOf(letter) : null, now = was && strokeOf({ ...letter, xs });
    if (was && now && now > was * THICKER) { const part = (was * (THICKER - 1)) / (now - was); xs = xs.map((x, i) => (letter.xs[i]! - l) * (1 - part) + x * part); }
  }
  const now = boxOf(xs), last = Math.min(1, most / (now.r - now.l)), mid = (now.l + now.r) / 2;
  // A letter that leaned to one side of its room still does, by as much of what is left.
  const room = letter.advance - ink, side = room > 0 && word ? Math.min(0.62, Math.max(0.38, l / room)) : 0.5, off = (side - 0.5) * (w - (now.r - now.l) * last);
  return xs.map((x) => (x - mid) * last + w / 2 + off);
}

/** How thick a glyph's own uprights are: the middle of the narrowest at a few heights; null where it has none. */
function strokeOf(letter: Pick<Letter, "on" | "ends" | "ys"> & { readonly xs: readonly number[] }): number | null {
  const glyph = glyphOf({ ...letter, xs: [...letter.xs], advance: 0 }), b = Math.min(...letter.ys), t = Math.max(...letter.ys);
  const all = [0.2, 0.35, 0.5, 0.65, 0.8].flatMap((s) => stemAt(glyph, b + (t - b) * s) ?? []).sort((p, q) => p - q);
  return all[all.length >> 1] ?? null;
}

/** Dots in a row, each kept round and as large as its share of the cell lets it be. */
function spread(letter: Letter, w: number): number[] {
  const dots = byContour(letter.ends, letter.xs), n = dots.length;
  return dots.flatMap((xs, k) => {
    const { l, r } = boxOf(xs), s = Math.min(1, ((w / n) * 0.65) / (r - l));
    return xs.map((x) => (x - (l + r) / 2) * s + ((k + 0.5) * w) / n);
  });
}
