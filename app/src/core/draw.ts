/**
 * The user's own drawings as letters (core/svg): each replaces the glyph of its character, or is added
 * as a new glyph when the font has none, a Private Use Area symbol for one. A drawing has no variations here,
 * so it stays as drawn at every axis value, Weight aside (core/drawnWeight); single-letter changes (core/tweak) apply to it like any letter.
 *
 * Adding glyphs (core/moreGlyphs) also grows gvar and the cmap (written anew, its variation sequences kept).
 * HVAR goes, as the drawings change its advances.
 */
import { glyphMap } from "./cmap";
import { glyphData } from "./glyf";
import { rewriteLayout } from "./layout";
import { forDrawings } from "./gsub";
import type { Written } from "./gvar";
import { widenGvar } from "./gvar";
import { moreGlyphs } from "./moreGlyphs";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { formOf, withForms } from "./forms";
import { joins, keyText, readKey, withJoins } from "./ligatures";
import { shapesText, type Shape } from "./shapes";
import { smooth } from "./quads";
import { readOutline, type Outline } from "./svg";
import { encodeSimple } from "./transform";
import { variantOf, withVariants } from "./variants";

/** A letter's outline, and the shapes it was made from when it was drawn here (core/shapes); a share link carries only the outline. */
export type Drawing = Outline & { readonly shapes?: readonly Shape[] };

/** Character, or the characters that join into one, such as fi, or a letter's other shape (core/variants) → what is drawn for it. */
export type Drawings = Readonly<Record<string, Drawing>>;

/** The first Private Use Area code point, where new symbols go. */
export const PRIVATE_USE = 0xe000;
export const PRIVATE_USE_END = 0xf8ff;

/** A character a drawing may stand for: one code point, not a space or a control character. */
const DRAWABLE = /^[^\p{Z}\p{C}]$|^[\u{E000}-\u{F8FF}]$/u;

/** What a drawing may stand for: a character, a few that join (core/ligatures), or a letter's other shape (core/variants). */
export const drawable = (key: string): boolean => DRAWABLE.test(key) || joins(key) || variantOf(key) !== null;

/** How a drawn character is named: itself, "a (1)" for its first other shape, or its code point for a Private Use Area symbol, which only the font draws. */
export const charName = (c: string): string => {
  const code = c.codePointAt(0)!, other = variantOf(c);
  if (other) return `${charName(other.char)} (${other.set})`;
  return code >= PRIVATE_USE && code <= PRIVATE_USE_END ? `U+${code.toString(16).toUpperCase()}` : c;
};

/** Text with each letter and the marks behind it as one character, where there is one: a Mac can write ş as s and a cedilla. Signs without marks stay as they are. */
export const composed = (text: string): string => text.replace(/\P{M}\p{M}+/gu, (letter) => letter.normalize("NFC"));

/** The character an SVG file is named after: "A.svg", "U+0061.svg" or "uni0061.svg", or the letters that join in it: "f_i.svg"; "" for any other name. */
export function charOfFile(name: string): string {
  const stem = composed(name.replace(/\.svg$/i, ""));
  const code = /^(?:U\+|uni)([0-9A-F]{4,6})$/i.exec(stem);
  const c = code ? (parseInt(code[1]!, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(code[1]!, 16)) : "") : stem;
  const parts = c.split("_"), together = parts.join("");
  return DRAWABLE.test(c) ? c : parts.every((p) => DRAWABLE.test(p)) && joins(together) ? together : "";
}

/** The drawings in code order, whatever order they were made in: glyphs are added, and pairs put in groups, in the order they come. */
export const inOrder = (drawings: Drawings): Drawings =>
  Object.fromEntries(Object.entries(drawings).sort(([a], [b]) => a.codePointAt(0)! - b.codePointAt(0)! || (a < b ? -1 : 1)));

/** "e000.600.M50 0L…Z|61.540.M…": each drawing's code point (hex), advance and outline, in code order; "" for none. */
export const drawingsText = (drawings: Drawings): string =>
  Object.entries(inOrder(drawings)).map(([c, { advance, d }]) => `${keyText(c)}.${advance}.${d}`).join("|");

/** The drawings in `text`, or null when any part is not a drawable character with a whole advance and an outline fitOutline writes. */
export function readDrawings(text: string): Drawings | null {
  if (text === "") return {};
  const out: Record<string, Outline> = {};
  for (const part of text.split("|")) {
    const m = /^([0-9a-f-]+)\.(\d{1,5})\.(.+)$/.exec(part), c = m ? readKey(m[1]!) : "";
    if (!m || !drawable(c) || c in out || !readOutline(m[3]!, 1000)) return null;
    out[c] = { advance: Number(m[2]), d: m[3]! };
  }
  return out;
}

/**
 * A short fingerprint of the drawings, for names: the same letters give the same one. Their shapes count too, as an
 * alphabet's accented letters are put together from those.
 */
export function drawingsKey(drawings: Drawings): string {
  let h = 0x811c9dc5;
  for (const ch of drawingsText(drawings) + shapesText(drawings)) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

const MOST_SEGMENTS = Math.floor((0xffff - 16) / 8) - 1;
/** cmap with Unicode subtables for `map` (format 4, and 12 past the BMP); `old`'s variation sequence subtable is kept. */
export function writeCmap(old: Uint8Array | null, map: ReadonlyMap<number, number>): Uint8Array {
  const codes = [...map.keys()].sort((a, b) => a - b);
  // Runs of consecutive code points on consecutive glyphs.
  const runs: { start: number; end: number; glyph: number }[] = [];
  for (const c of codes) {
    const g = map.get(c)!, last = runs[runs.length - 1];
    if (last && c === last.end + 1 && g === last.glyph + (c - last.start)) last.end = c;
    else runs.push({ start: c, end: c, glyph: g });
  }
  const bmp = runs.filter((r) => r.start <= 0xffff).map((r) => ({ ...r, end: Math.min(r.end, 0xffff) }));
  if (bmp[bmp.length - 1]?.end === 0xffff) throw new Error("drawLetters: U+FFFF is mapped");
  // The closing segment maps U+FFFF to glyph 0. Format 4 says its length in 16 bits: a map in more pieces is whole in format 12 only.
  const segs = [...bmp.slice(0, MOST_SEGMENTS), { start: 0xffff, end: 0xffff, glyph: 0 }];
  const n = segs.length, f4 = new Uint8Array(16 + n * 8), w4 = view(f4);
  w4.setUint16(0, 4); w4.setUint16(2, f4.length);
  const pow = 2 ** Math.floor(Math.log2(n));
  w4.setUint16(6, n * 2); w4.setUint16(8, pow * 2); w4.setUint16(10, Math.log2(pow)); w4.setUint16(12, (n - pow) * 2);
  segs.forEach((s, i) => {
    w4.setUint16(14 + i * 2, s.end);
    w4.setUint16(16 + n * 2 + i * 2, s.start);
    w4.setUint16(16 + n * 4 + i * 2, (s.glyph - s.start) & 0xffff);
  });
  const wide = bmp.length > MOST_SEGMENTS || runs.some((r) => r.end > 0xffff);
  let f12: Uint8Array | null = null;
  if (wide) {
    f12 = new Uint8Array(16 + runs.length * 12);
    const w = view(f12);
    w.setUint16(0, 12); w.setUint32(4, f12.length); w.setUint32(12, runs.length);
    runs.forEach((r, i) => { w.setUint32(16 + i * 12, r.start); w.setUint32(20 + i * 12, r.end); w.setUint32(24 + i * 12, r.glyph); });
  }
  // A format 14 subtable (variation sequences) is copied as it is.
  let f14: Uint8Array | null = null;
  for (let i = 0, v = old && view(old); old && v && i < v.getUint16(2); i++) {
    const at = v.getUint32(8 + i * 8);
    if (v.getUint16(4 + i * 8) === 0 && v.getUint16(6 + i * 8) === 5 && v.getUint16(at) === 14) f14 = old.slice(at, at + v.getUint32(at + 2));
  }
  const subs: [number, number, Uint8Array][] = [[0, 3, f4], ...(f12 ? [[0, 4, f12] as [number, number, Uint8Array]] : []), ...(f14 ? [[0, 5, f14] as [number, number, Uint8Array]] : []),
    [3, 1, f4], ...(f12 ? [[3, 10, f12] as [number, number, Uint8Array]] : [])];
  const bodies = [...new Set(subs.map((s) => s[2]))];
  const head = 4 + subs.length * 8;
  const out = new Uint8Array(head + bodies.reduce((a, b) => a + b.length, 0)), w = view(out);
  w.setUint16(2, subs.length);
  const at = new Map<Uint8Array, number>();
  let pos = head;
  for (const b of bodies) { at.set(b, pos); out.set(b, pos); pos += b.length; }
  subs.forEach(([p, e, b], i) => { w.setUint16(4 + i * 8, p); w.setUint16(6 + i * 8, e); w.setUint32(8 + i * 8, at.get(b)!); });
  return out;
}

/** A glyph's name for a character, for a few that join, or for a letter's other shape: "uni20AC", "f_i", "a.ss01". */
const glyphName = (key: string): string => formOf(key) ? `${glyphName([...key][0]!)}.${formOf(key)!.suffix}` : variantOf(key) ? `${glyphName([...key][0]!)}.ss${String(variantOf(key)!.set).padStart(2, "0")}` : [...key].map((c, _, all) => {
  const hex = c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
  return all.length > 1 && /[A-Za-z]/.test(c) ? c : hex.length > 4 ? `u${hex}` : `uni${hex}`;
}).join("_");

/** `font` with each drawing as its character's glyph; the same bytes when there are none. */
export const drawLetters = (font: Uint8Array, drawings: Drawings): Uint8Array => drawnFont(font, drawings).font;

/** GPOS with the places where accents hold on to the `taken` letters moved as far as the ink did. */
function anchored(tables: Map<string, Uint8Array>, taken: ReadonlySet<number>, drawn: ReadonlyMap<number, { readonly data: Uint8Array }>): Uint8Array {
  let moved = false;
  const layout = rewriteLayout(tables, () => ({
    point: (x, _, xr) => ({ x, xr }), move: (x, _, xr) => ({ x, xr }), format: (f) => f, caret: null,
    replacement(gid, x, y) {
      const old = taken.has(gid) ? glyphData(tables, gid) : null;
      if (!old || old.length < 10) return;
      const was = view(old), now = view(drawn.get(gid)!.data), by = (i: number) => now.getInt16(i) - was.getInt16(i);
      moved = true;
      return { x: x + Math.round((by(2) + by(6)) / 2), y: y + by(y > (was.getInt16(4) + was.getInt16(8)) / 2 ? 8 : 4) };
    },
  }));
  return (moved ? layout : tables).get("GPOS")!;
}

/** The same, with the glyph each drawing became. */
export function drawnFont(font: Uint8Array, drawings: Drawings): { readonly font: Uint8Array; readonly gids: ReadonlyMap<string, number> } {
  if (!Object.keys(drawings).length) return { font, gids: new Map() };
  const tables = readTables(font);
  const need = (tag: string) => tables.get(tag) ?? (() => { throw new Error(`drawLetters: no ${tag} table`); })();
  const em = view(need("head")).getUint16(18), map = glyphMap(need("cmap")), count = view(need("maxp")).getUint16(4);
  const drawn = Object.keys(drawings);
  const single = drawn.filter((c) => !joins(c) && !variantOf(c) && !formOf(c)), taken = new Set<number>();
  // Of two drawn characters that share one glyph, as Latin A and Cyrillic А may, the second gets a glyph of its own.
  const fresh = single.filter((c) => { const g = map.get(c.codePointAt(0)!), own = g !== undefined && !taken.has(g); if (own) taken.add(g); return !own; });
  const glyphOf = (c: string) => (fresh.includes(c) ? count + fresh.indexOf(c) : map.get(c.codePointAt(0)!));
  // Letters that join need each of their letters in the font.
  const joining = new Map(drawn.filter(joins).flatMap((c) => {
    const parts = [...c].map(glyphOf);
    return parts.every((p) => p !== undefined) ? [[c, parts] as const] : [];
  }));
  const others = drawn.filter((c) => variantOf(c) && glyphOf(variantOf(c)!.char) !== undefined), forms = drawn.filter((c) => formOf(c) && glyphOf(formOf(c)!.char) !== undefined);
  const chars = [...single, ...joining.keys(), ...others, ...forms], added = [...fresh, ...joining.keys(), ...others, ...forms];
  const total = count + added.length;
  const place = new Map(added.map((c, i) => [c, count + i])), gids = new Map(chars.map((c) => [c, place.get(c) ?? glyphOf(c)!]));

  // A letter drawn anew is not swapped for one the font had joined or slanted before.
  const sub = tables.get("GSUB");
  const latin = new Set(single.filter((c) => /\p{Script=Latin}/u.test(c)).map((c) => gids.get(c)!));
  if (sub && taken.size) tables.set("GSUB", forDrawings(sub, taken, latin));
  // The tables that count glyphs, grown first, so the glyphs below are written into them.
  let grown = new Map(tables), out = new Map(tables);
  if (added.length) {
    ({ grown, out } = moreGlyphs(tables, added.map(glyphName)));
    const cmap = new Map(map);
    for (const c of fresh) cmap.set(c.codePointAt(0)!, gids.get(c)!);
    if (forms.length) out.set("GSUB", withForms(tables.get("GSUB"), cmap, new Map(forms.map((c) => [c, gids.get(c)!]))));
    if (joining.size) out.set("GSUB", withJoins(out.get("GSUB"), [...joining].map(([c, parts]) => [parts, gids.get(c)!] as const)));
    if (others.length) out.set("GSUB", withVariants(out.get("GSUB"), others.map((c) => [variantOf(c)!.set, glyphOf(variantOf(c)!.char)!, gids.get(c)!] as const)));
    out.set("cmap", writeCmap(need("cmap"), cmap));
    // OS/2 names the lowest and highest character the font maps.
    const os2 = tables.get("OS/2");
    if (os2 && os2.length >= 68) {
      const o = os2.slice(), codes = [...cmap.keys()].filter((c) => c <= 0xffff);
      view(o).setUint16(64, Math.min(...codes)); view(o).setUint16(66, Math.max(...codes));
      out.set("OS/2", o);
    }
  }
  // Glyphs at the end of a font may share one width: a letter drawn to another one takes it for itself alone.
  const hhea = need("hhea"), widths = view(hhea).getUint16(34);
  if (!added.length && widths < count && chars.some((c) => gids.get(c)! >= widths - 1 && Math.round((drawings[c]!.advance * em) / 1000) !== view(need("hmtx")).getUint16(advanceOffset(hhea, gids.get(c)!)))) {
    const { grown: full } = moreGlyphs(tables, []);
    for (const tag of ["hhea", "hmtx"]) grown.set(tag, full.get(tag)!);
  }
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), advances = new Map<number, number>();
  let top = 0, foot = 0;
  for (const c of chars) {
    const outline = readOutline(drawings[c]!.d, em)!;
    const data = encodeSimple(smooth(outline.points, outline.ends, em / 1000), true);
    const g = gids.get(c)!;
    for (const { y } of outline.points) { top = Math.max(top, y); foot = Math.min(foot, y); }
    replaced.set(g, { data, lsb: view(data).getInt16(2) });
    advances.set(g, Math.round((drawings[c]!.advance * em) / 1000));
  }
  writeGlyphs(grown, out, replaced);
  if (taken.size && tables.has("GPOS")) {
    // Accents of a font whose table cannot be read stay where they were.
    try { out.set("GPOS", anchored(tables, taken, replaced)); } catch { /* the letter is still drawn */ }
  }
  const hmtxOut = out.get("hmtx")!, hheaOut = grown.get("hhea")!.slice();
  let widest = view(hheaOut).getUint16(10);
  for (const [g, adv] of advances) { view(hmtxOut).setUint16(advanceOffset(hheaOut, g), adv); widest = Math.max(widest, adv); }
  view(hheaOut).setUint16(10, widest);
  out.set("hhea", hheaOut);
  const gvar = tables.get("gvar");
  if (gvar) out.set("gvar", widenGvar(gvar, 0, new Map(), new Map([...replaced.keys()].map((g) => [g, [] as Written[]])), total));
  out.delete("HVAR");
  if (!out.has("OS/2") && tables.has("OS/2")) out.set("OS/2", tables.get("OS/2")!);
  roomInLine(out, top, foot);
  return { font: writeFont(font, out), gids };
}

/** Gives the line of a font's `tables` room for ink that reaches from `foot` up to `top`, in the font's own units. */
export function roomInLine(tables: Map<string, Uint8Array>, top: number, foot: number): void {
  const hhea = tables.get("hhea")!.slice();
  // Apps on a Mac cut off ink past the line itself. A font with a gap between its lines gives all of it to letters that
  // pass them, a quarter of it below unless they need it otherwise, so the lines stay as far apart. Accents come first.
  const h = view(hhea), over = Math.max(0, Math.ceil(top) - h.getInt16(4)), under = Math.max(0, Math.ceil(-foot) + h.getInt16(6)), gap = over || under ? Math.max(0, h.getInt16(8)) : 0;
  const down = Math.min(gap - Math.min(gap, over), Math.max(Math.round(gap / 4), under)), up = gap - down;
  const roomier = (w: DataView, at: number) => { w.setInt16(at, w.getInt16(at) + up); w.setInt16(at + 2, w.getInt16(at + 2) - down); w.setInt16(at + 4, w.getInt16(at + 4) - up - down); };
  const same = (w: DataView) => [0, 2, 4].every((i) => w.getInt16(68 + i) === h.getInt16(4 + i));
  // Windows cuts off ink past these two.
  const os2 = tables.get("OS/2");
  if (os2 && os2.length >= 78) {
    const o = os2.slice(), w = view(o);
    if (same(w)) roomier(w, 68);
    w.setUint16(74, Math.max(w.getUint16(74), Math.ceil(top)));
    w.setUint16(76, Math.max(w.getUint16(76), Math.ceil(-foot)));
    tables.set("OS/2", o);
  }
  roomier(h, 4);
  tables.set("hhea", hhea);
}

/** `font` saying its small letters are `xHeight` tall (thousandths of an em), as slant, serifs and accents read it. */
export function withXHeight(font: Uint8Array, xHeight: number): Uint8Array {
  const tables = readTables(font), os2 = tables.get("OS/2"), head = tables.get("head");
  if (!os2 || !head || os2.length < 90) return font;
  const o = os2.slice();
  view(o).setInt16(86, Math.round((xHeight * view(head).getUint16(18)) / 1000));
  return writeFont(font, new Map(tables).set("OS/2", o));
}

/** `font` with a glyph for the space that keeps two words together and for the hyphen that shows only at a line's end: the usual ones'. */
export function withSpaces(font: Uint8Array): Uint8Array {
  const tables = readTables(font), cmap = tables.get("cmap");
  if (!cmap) return font;
  const map = new Map(glyphMap(cmap));
  for (const [code, like] of [[0xa0, 0x20], [0xad, 0x2d]] as const) { const g = map.get(like); if (g !== undefined && !map.has(code)) map.set(code, g); }
  return writeFont(font, new Map(tables).set("cmap", writeCmap(cmap, map)));
}
