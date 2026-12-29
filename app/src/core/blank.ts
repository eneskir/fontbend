/**
 * The blank alphabet: a font of empty slots to fill with one's own drawings (core/draw). Each character
 * below has a glyph of its own, a thin box at its height, so the sample shows which are still to draw and
 * drawing one replaces only its box. Its bytes never change: an entry in My fonts finds it again by the
 * SHA-256 of these bytes, so a change here makes earlier blank alphabets ask for their file.
 */
import { writeCmap } from "./draw";
import { encodeSimple } from "./transform";
import { glyphMap } from "./cmap";
import { outline, type Glyph } from "./glyf";
import { readTables } from "./sfnt";
import type { Heights } from "./metrics";

/** The slots: capitals and small letters with Turkish's own, figures, then the punctuation a first line needs. */
export const BLANK_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZÇĞİÖŞÜabcdefghijklmnopqrstuvwxyzçğıöşü0123456789.,:;!?'\"-()&";
export const BLANK_FAMILY = "Blank";
/** The SHA-256 of blankFont()'s bytes (core/blank.test checks it). */
export const BLANK_SHA256 = "f4bccec7dfb25854d3757c8f8d83c0285cec3eed59c81385820c5307c563c392";

const EM = 1000, CAP = 700, X_HEIGHT = 500, ASCENT = 800, DESCENT = 200, LINE_GAP = 200;
/** Where its letters are to reach, for the lines of the Draw view; its boxes say less. */
export const BLANK_HEIGHTS: Heights = { em: EM, xHeight: X_HEIGHT, capHeight: CAP, ascender: 750, descender: -DESCENT };
const SPACE = 250, SLOT = 600, SIDE = 50, LINE = 16;

/** A box from the baseline to `top`, `width` wide, drawn as a thin frame: outer clockwise, inner counter-clockwise. */
function box(width: number, top: number): Glyph {
  const l = SIDE, r = width - SIDE, i = LINE;
  const pts = [[l, 0], [l, top], [r, top], [r, 0], [l + i, i], [r - i, i], [r - i, top - i], [l + i, top - i]];
  return { points: pts.map(([x, y]) => ({ x: x!, y: y!, on: true })), ends: [3, 7] };
}

const heightOf = (c: string) => ((c === c.toLowerCase() && c !== c.toUpperCase()) || ".,:;-".includes(c) ? X_HEIGHT : CAP);

/** Big-endian writer of fixed fields. */
export function table(size: number, fill: (w: DataView) => void): Uint8Array {
  const out = new Uint8Array(size);
  fill(new DataView(out.buffer));
  return out;
}

export function nameTable(records: readonly [number, string][]): Uint8Array {
  const strings = records.map(([, s]) => Uint8Array.from([...s].flatMap((c) => { const n = c.charCodeAt(0); return [n >> 8, n & 0xff]; })));
  const head = 6 + records.length * 12, total = strings.reduce((n, s) => n + s.length, 0);
  const out = new Uint8Array(head + total), w = new DataView(out.buffer);
  w.setUint16(2, records.length); w.setUint16(4, head);
  let at = 0;
  records.forEach(([id], k) => {
    const r = 6 + k * 12;
    w.setUint16(r, 3); w.setUint16(r + 2, 1); w.setUint16(r + 4, 0x409); w.setUint16(r + 6, id);
    w.setUint16(r + 8, strings[k]!.length); w.setUint16(r + 10, at);
    out.set(strings[k]!, head + at);
    at += strings[k]!.length;
  });
  return out;
}

/** The tables laid out with checksums, as writeFont does for an existing font. */
export function sfnt(tables: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort(), n = tags.length;
  let size = 12 + n * 16;
  const placed = tags.map((tag) => { const at = size; size += (tables.get(tag)!.length + 3) & ~3; return at; });
  const out = new Uint8Array(size), w = new DataView(out.buffer);
  const sum = (b: Uint8Array) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>> 0; return s; };
  const pow = 2 ** Math.floor(Math.log2(n));
  w.setUint32(0, 0x00010000); w.setUint16(4, n); w.setUint16(6, pow * 16); w.setUint16(8, Math.log2(pow)); w.setUint16(10, n * 16 - pow * 16);
  tags.forEach((tag, i) => {
    const data = tables.get(tag)!;
    out.set(data, placed[i]);
    const r = 12 + i * 16;
    for (let c = 0; c < 4; c++) out[r + c] = tag.charCodeAt(c);
    w.setUint32(r + 4, sum(data)); w.setUint32(r + 8, placed[i]!); w.setUint32(r + 12, data.length);
  });
  w.setUint32(placed[tags.indexOf("head")]! + 8, (0xb1b0afba - sum(out)) >>> 0);
  return out;
}

/** The characters of a font that are still the blank alphabet's empty boxes; none in any other font. */
export function openSlots(font: Uint8Array): ReadonlySet<number> {
  const tables = readTables(font), cmap = tables.get("cmap"), same = (gid: number, b: Glyph) => {
    const g = outline(tables, gid);
    return g?.points.length === b.points.length && g.points.every((p, i) => p.on && p.x === b.points[i]!.x && p.y === b.points[i]!.y);
  };
  if (!cmap || !tables.has("glyf") || !same(0, box(SLOT, CAP))) return new Set();
  const map = glyphMap(cmap);
  return new Set([...BLANK_CHARS].filter((c) => { const gid = map.get(c.charCodeAt(0)); return gid !== undefined && same(gid, box(SLOT, heightOf(c))); }).map((c) => c.charCodeAt(0)));
}

/** The blank alphabet's TrueType bytes: .notdef, the space, then a slot for each of BLANK_CHARS. */
export function blankFont(): Uint8Array {
  const glyphs: { glyph: Glyph | null; advance: number }[] = [
    { glyph: box(SLOT, CAP), advance: SLOT },
    { glyph: null, advance: SPACE },
    ...[...BLANK_CHARS].map((c) => ({ glyph: box(SLOT, heightOf(c)), advance: SLOT })),
  ];
  const n = glyphs.length;
  const bodies = glyphs.map((g) => (g.glyph ? encodeSimple(g.glyph, false) : new Uint8Array(0)));
  const padded = bodies.map((b) => { const p = new Uint8Array((b.length + 3) & ~3); p.set(b); return p; });
  const glyf = new Uint8Array(padded.reduce((s, b) => s + b.length, 0));
  const loca = new Uint8Array((n + 1) * 4), lw = new DataView(loca.buffer);
  let at = 0;
  padded.forEach((b, i) => { glyf.set(b, at); lw.setUint32(i * 4, at); at += b.length; });
  lw.setUint32(n * 4, at);

  const cmapMap = new Map<number, number>([[0x20, 1], ...[...BLANK_CHARS].map((c, i): [number, number] => [c.charCodeAt(0), i + 2])]);
  const codes = [...cmapMap.keys()];
  const hmtx = table(n * 4, (w) => glyphs.forEach((g, i) => { w.setUint16(i * 4, g.advance); w.setInt16(i * 4 + 2, g.glyph ? SIDE : 0); }));
  const head = table(54, (w) => {
    w.setUint32(0, 0x00010000); w.setUint32(4, 0x00010000); w.setUint32(12, 0x5f0f3cf5);
    w.setUint16(16, 0b1011); w.setUint16(18, EM);
    w.setInt16(36, SIDE); w.setInt16(38, 0); w.setInt16(40, SLOT - SIDE); w.setInt16(42, CAP);
    w.setUint16(46, 8); w.setInt16(48, 2); w.setInt16(50, 1);
  });
  const hhea = table(36, (w) => {
    w.setUint32(0, 0x00010000); w.setInt16(4, ASCENT); w.setInt16(6, -DESCENT); w.setInt16(8, LINE_GAP);
    w.setUint16(10, SLOT); w.setInt16(12, SIDE); w.setInt16(14, SIDE); w.setInt16(16, SLOT - SIDE);
    w.setInt16(18, 1); w.setUint16(34, n);
  });
  const maxp = table(32, (w) => {
    w.setUint32(0, 0x00010000); w.setUint16(4, n); w.setUint16(6, 8); w.setUint16(8, 2); w.setUint16(14, 2);
  });
  const os2 = table(96, (w) => {
    w.setUint16(0, 4); w.setInt16(2, Math.round(glyphs.reduce((s, g) => s + g.advance, 0) / n)); w.setUint16(4, 400); w.setUint16(6, 5);
    w.setInt16(10, 650); w.setInt16(12, 600); w.setInt16(16, 75); w.setInt16(18, 650); w.setInt16(20, 600); w.setInt16(24, 350);
    w.setInt16(26, 50); w.setInt16(28, 250);
    w.setUint32(42, 1);
    for (let k = 0; k < 4; k++) w.setUint8(58 + k, "NONE".charCodeAt(k));
    w.setUint16(62, 0x40 | 0x80); w.setUint16(64, Math.min(...codes)); w.setUint16(66, Math.max(...codes));
    w.setInt16(68, ASCENT); w.setInt16(70, -DESCENT); w.setInt16(72, LINE_GAP);
    w.setUint16(74, ASCENT + 100); w.setUint16(76, DESCENT + 100);
    w.setUint32(78, 1);
    w.setInt16(86, X_HEIGHT); w.setInt16(88, CAP); w.setUint16(92, 0x20); w.setUint16(94, 1);
  });
  const post = table(32, (w) => { w.setUint32(0, 0x00030000); w.setInt16(8, -100); w.setInt16(10, 50); });
  const name = nameTable([[1, BLANK_FAMILY], [2, "Regular"], [3, `${BLANK_FAMILY}-Regular`], [4, BLANK_FAMILY], [5, "Version 1.000"], [6, `${BLANK_FAMILY}-Regular`]]);
  return sfnt(new Map([["head", head], ["hhea", hhea], ["maxp", maxp], ["OS/2", os2], ["hmtx", hmtx], ["cmap", writeCmap(null, cmapMap)], ["loca", loca], ["glyf", glyf], ["post", post], ["name", name]]));
}
