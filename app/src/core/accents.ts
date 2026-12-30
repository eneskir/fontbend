/**
 * Accented letters that follow their letter. A font builds most accented letters from their letter and
 * an accent (composites), and those follow a changed letter by themselves; a font that draws one whole
 * (often ç and ş, in some fonts every one) would keep the old letter under the accent. Each of those is
 * built again from the changed letter and the font's own combining accent: centred over the letter's top,
 * or under its foot (an ogonek at its right). The accent rides on the letter across the axes: in each of
 * the letter's variations it moves with the letter's centre, and an accent above with its top.
 */
import { TICKED } from "./kern";
import { glyphMap } from "./cmap";
import { toGlyph } from "./cut";
import { roomInLine } from "./draw";
import { flatten } from "./flatten";
import { glyphData, segments, type Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { SIGN, WITH_COMMA } from "./ownAccents";
import { united } from "./planar";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple } from "./transform";

const BELOW = new Set([0x323, 0x324, 0x325, 0x326, 0x327, 0x328, 0x32d, 0x32e, 0x330, 0x331]);
const OGONEK = 0x328;
const COMBINING = /^[\u0300-\u036f]$/;
// Accents joined to the letter, the horn of ư and the strokes through ø or đ, have no place a rule can find.
const JOINED = new Set([0x31b, 0x334, 0x335, 0x336, 0x337, 0x338]);

/** A letter and its one accent, as Unicode decomposes the character; null for any other character. */
export function accentOf(c: string): { base: string; mark: number } | null {
  const parts = [...c.normalize("NFD")];
  if (parts.length !== 2 || !COMBINING.test(parts[1]!) || JOINED.has(parts[1]!.codePointAt(0)!)) return null;
  // An accent above i or j sits on the dotless letter.
  const mark = parts[1]!.codePointAt(0)!;
  const base = !BELOW.has(mark) && (parts[0] === "i" || parts[0] === "j") ? (parts[0] === "i" ? "ı" : "ȷ") : parts[0]!;
  return { base, mark };
}

/** Two marks above a letter, the first already on its base. */
function stackedAccent(c: string): ReturnType<typeof accentOf> {
  const parts = [...c.normalize("NFD")];
  if (parts.length !== 3 || parts.slice(1).some((p) => !COMBINING.test(p) || BELOW.has(p.codePointAt(0)!) || JOINED.has(p.codePointAt(0)!))) return null;
  const base = parts.slice(0, 2).join("").normalize("NFC");
  return [...base].length === 1 ? { base, mark: parts[2]!.codePointAt(0)! } : null;
}

/** The glyphs a composite glyph uses, at any depth. */
function uses(tables: Map<string, Uint8Array>, gid: number, depth = 0, out = new Set<number>()): Set<number> {
  const data = glyphData(tables, gid);
  if (!data || data.length < 10 || depth > 8) return out;
  const v = view(data);
  if (v.getInt16(0) >= 0) return out;
  for (let at = 10; ; ) {
    const flags = v.getUint16(at), g = v.getUint16(at + 2);
    if (!out.has(g)) uses(tables, g, depth + 1, out.add(g));
    at += 4 + (flags & 1 ? 4 : 2) + (flags & 0x80 ? 8 : flags & 0x40 ? 4 : flags & 0x8 ? 2 : 0);
    if (!(flags & 0x20)) break;
  }
  return out;
}

/**
 * Where the characters of a mixed `font` come from: each letter in `mix` and every character drawn with one
 * (á on a), as code point to donor. A character in `own` is the user's drawing, not the donor's.
 */
export function takenChars(font: Uint8Array, mix: Readonly<Record<string, string>>, own: ReadonlySet<string> = new Set()): Map<number, string> {
  const out = new Map<number, string>(), tables = readTables(font), cmap = tables.get("cmap");
  if (!cmap) return out;
  const map = glyphMap(cmap), byGlyph = new Map<number, string>();
  for (const [c, from] of Object.entries(mix)) {
    const g = map.get(c.codePointAt(0)!);
    if (g !== undefined && !own.has(c)) byGlyph.set(g, from);
  }
  if (!byGlyph.size) return out;
  for (const [code, g] of map) {
    const c = String.fromCodePoint(code);
    if (own.has(c)) continue;
    const part = byGlyph.has(g) ? g : [...uses(tables, g)].find((u) => byGlyph.has(u));
    if (part !== undefined) { out.set(code, byGlyph.get(part)!); continue; }
    // One the font drew whole, built again by followAccents.
    const a = accentOf(c), base = a && map.get(a.base.codePointAt(0)!);
    if (a && base !== undefined && base !== null && byGlyph.has(base) && map.has(signOf(c, a.mark))) out.set(code, byGlyph.get(base)!);
  }
  return out;
}

/** Letters whose caron is a tick beside them. */
const TICK = 0x2019;
/** Letters whose caron or cedilla is another sign than the one over other letters. */
const OTHER_SIGN = `${TICKED}${WITH_COMMA}`;
/** The sign that a letter wears: a comma where Unicode says cedilla, turned over ģ. */
const signOf = (c: string, mark: number): number => (TICKED.includes(c) ? TICK : c === "ģ" ? 0x312 : WITH_COMMA.includes(c) ? 0x326 : mark);

/**
 * `font` with the accented letters of the `changed` letters that don't follow them built again; `kept` are left as they are.
 * `before`: the font as it was, for the letters that do follow but were made for the old one's width and height. An
 * accent the user drew alone (´) stands on every letter that wears it.
 */
export function followAccents(font: Uint8Array, changed: ReadonlySet<string>, kept: ReadonlySet<string> = changed, before: Uint8Array | null = null): Uint8Array {
  return rebuild(font, changed, kept, before, false);
}

function rebuild(font: Uint8Array, changed: ReadonlySet<string>, kept: ReadonlySet<string>, before: Uint8Array | null, stacked: boolean): Uint8Array {
  if (!changed.size) return font;
  const tables = readTables(font);
  const gvar = tables.get("gvar"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx"), cmap = tables.get("cmap"), os2 = tables.get("OS/2");
  if (!gvar || !hhea || !hmtx || !cmap) return font;
  const map = glyphMap(cmap);
  const xHeight = os2 && view(os2).getUint16(0) >= 2 ? view(os2).getInt16(86) : 0;
  const gid = (c: string) => map.get(c.codePointAt(0)!);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples = new Map<number, Written[]>(), advances = new Map<number, number>();

  const old = before && { tables: readTables(before) }, was = old && { ...old, map: glyphMap(old.tables.get("cmap")!), hhea: old.tables.get("hhea")!, hmtx: old.tables.get("hmtx")!, gvar: old.tables.get("gvar") };
  /** Whether a letter is as wide and as high as it was and its middle where it was, so what the font set over it still fits. */
  const inPlace = (c: string, b: number): boolean => {
    const o = was?.map.get(c.codePointAt(0)!), now = flatten(tables, gvar, b)?.glyph.points, then = was?.gvar && o !== undefined ? flatten(was.tables, was.gvar, o)?.glyph.points : null;
    if (!was || o === undefined || !now?.length || !then?.length) return true;
    const measure = (p: typeof now) => { const x = p.map((q) => q.x); return [(Math.min(...x) + Math.max(...x)) / 2, Math.max(...p.map((q) => q.y))] as const; }, [x0, y0] = measure(then), [x1, y1] = measure(now), slack = view(tables.get("head")!).getUint16(18) / 200;
    return Math.abs(x0 - x1) <= slack && Math.abs(y0 - y1) <= slack && Math.abs(view(was.hmtx).getUint16(advanceOffset(was.hhea, o)) - view(hmtx).getUint16(advanceOffset(hhea, b))) <= slack;
  };
  const still = new Map<string, boolean>();
  let highest = 0, lowest = 0;

  for (const code of map.keys()) {
    const c = String.fromCodePoint(code), a = stacked ? stackedAccent(c) : accentOf(c), sign = a && !OTHER_SIGN.includes(c) ? SIGN[a.mark] : undefined, own = !stacked && sign !== undefined && changed.has(sign);
    if (!a || kept.has(c) || !(changed.has(a.base) || own)) continue;
    const g = gid(c), b = gid(a.base), m = own ? gid(sign) : map.get(signOf(c, a.mark)), ticked = TICKED.includes(c);
    if (g === undefined || b === undefined || m === undefined || replaced.has(g)) continue;
    if (!still.has(a.base)) still.set(a.base, inPlace(a.base, b));
    if (!own && uses(tables, g).has(b) && still.get(a.base)) continue;
    const base = flatten(tables, gvar, b), mark = flatten(tables, gvar, m);
    if (!base || !mark || !base.glyph.points.length || !mark.glyph.points.length) continue;
    const nb = base.glyph.points.length, nm = mark.glyph.points.length;
    const xs = (p: Glyph) => p.points.map((q) => q.x), ys = (p: Glyph) => p.points.map((q) => q.y);
    const left = base.glyph.points.reduce((k, p, i, all) => (p.x < all[k]!.x ? i : k), 0);
    const top = base.glyph.points.reduce((k, p, i, all) => (p.y > all[k]!.y ? i : k), 0);
    // A tick stands beside the stem of d, l and L, and clear of the bar of t.
    const beside = c === "ť" ? -Infinity : base.glyph.points[top]!.y - (Math.max(...ys(mark.glyph)) - Math.min(...ys(mark.glyph)));
    const right = base.glyph.points.reduce((k, p, i, all) => (p.x > all[k]!.x && (!ticked || p.y >= beside) ? i : k), ticked ? top : 0);
    const below = BELOW.has(a.mark) && c !== "ģ";
    const markMid = (Math.min(...xs(mark.glyph)) + Math.max(...xs(mark.glyph))) / 2;
    const em = view(tables.get("head")!).getUint16(18), tall = c === "ť" ? flatten(tables, gvar, gid("l") ?? b)?.glyph.points ?? [] : [];
    const dx = Math.round(ticked ? base.glyph.points[right]!.x + em * (c === "Ľ" ? 0.09 : 0.042) - Math.min(...xs(mark.glyph)) : a.mark === OGONEK ? Math.max(...xs(base.glyph)) - Math.max(...xs(mark.glyph))
      : (base.glyph.points[left]!.x + base.glyph.points[right]!.x) / 2 - markMid);
    // An accent of the user's own stands over a small letter where they drew it.
    const dy = ticked ? Math.round(Math.max(...ys(base.glyph), ...tall.map((p) => p.y)) - Math.max(...ys(mark.glyph))) : below || (own && Math.max(...ys(base.glyph)) < xHeight * 1.15) ? 0 : Math.round(Math.max(...ys(base.glyph)) - (xHeight || Math.max(...ys(base.glyph))));
    const glyph: Glyph = {
      points: [...base.glyph.points, ...mark.glyph.points.map((p) => ({ x: p.x + dx, y: p.y + dy, on: p.on }))],
      ends: [...base.glyph.ends, ...mark.glyph.ends.map((e) => e + nb)],
    };
    const zeros = (n: number) => Array<number>(n).fill(0);
    tuples.set(g, [
      // The letter's variations, the accent carried along with the letter's centre (an ogonek with its right) and top.
      ...base.tuples.map((t) => {
        const ax = Math.round(ticked || a.mark === OGONEK ? t.dx[right]! : (t.dx[left]! + t.dx[right]!) / 2), ay = below ? 0 : t.dy[top]!;
        return { peak: t.peak, start: t.start, end: t.end, points: null, dx: [...t.dx.slice(0, nb), ...Array<number>(nm).fill(ax), ...t.dx.slice(nb)], dy: [...t.dy.slice(0, nb), ...Array<number>(nm).fill(ay), ...t.dy.slice(nb)] };
      }),
      // The accent's own, with the letter's metrics left alone.
      ...mark.tuples.map((t) => ({ peak: t.peak, start: t.start, end: t.end, points: null, dx: [...zeros(nb), ...t.dx.slice(0, nm), ...zeros(4)], dy: [...zeros(nb), ...t.dy.slice(0, nm), ...zeros(4)] })),
    ]);
    for (const y of ys(glyph)) { highest = Math.max(highest, y); lowest = Math.min(lowest, y); }
    // An accent that grows out of its letter becomes one shape with it, where neither changes along an axis.
    const one = below && !base.tuples.length && !mark.tuples.length ? united(segments(glyph)) : null, joined = one && one.length < glyph.ends.length;
    if (joined) tuples.set(g, []);
    const data = encodeSimple(joined ? toGlyph(one) : glyph, true);
    replaced.set(g, { data, lsb: view(data).getInt16(2) });
    const advance = view(hmtx).getUint16(advanceOffset(hhea, b));
    advances.set(g, ticked ? Math.max(advance, Math.round(Math.max(...xs(mark.glyph)) + dx + em * 0.02)) : advance);
  }
  if (!replaced.size) return font;
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  const metrics = out.get("hmtx")!;
  for (const [g, adv] of advances) view(metrics).setUint16(advanceOffset(hhea, g), adv);
  out.set("gvar", widenGvar(gvar, 0, new Map(), tuples));
  for (const tag of ["HVAR", "VVAR"]) out.delete(tag);
  roomInLine(out, highest, lowest);
  const result = writeFont(font, out);
  if (stacked) return result;
  const rebuilt = new Set([...map].flatMap(([code, id]) => replaced.has(id) ? [String.fromCodePoint(code)] : []));
  return rebuild(result, rebuilt, new Set([...kept, ...changed]), font, true);
}
