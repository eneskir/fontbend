/**
 * Letters in two colours: each is a stack of plain glyphs, a colour each, written in the format browsers and Windows
 * read (COLR version 0 with CPAL) and, for a file an Adobe program opens, as drawings too (the SVG table). A program
 * that reads neither draws the letter's own glyph in one colour.
 */
import { outline, segments, type Segment } from "./glyf";
import { readTables, view, writeFont } from "./sfnt";

/** "text", the colour the text is set in, or six hex digits. */
export type Colour = string;
export const TEXT: Colour = "text";
export const isColour = (s: string): boolean => s === TEXT || /^[0-9a-f]{6}$/.test(s);
/** One of a letter's glyphs, the lowest first. */
export type Layer = { readonly gid: number; readonly colour: Colour };
/** The number that stands for the text's colour in place of one of the palette. */
const FOREGROUND = 0xffff;

/** The COLR and CPAL tables of `letters`, by glyph. */
export function colourTables(letters: ReadonlyMap<number, readonly Layer[]>): { colr: Uint8Array; cpal: Uint8Array } {
  const palette = [...new Set([...letters.values()].flatMap((l) => l.map((x) => x.colour)))].filter((c) => c !== TEXT), all = [...letters].sort((a, b) => a[0] - b[0]);
  const layers = all.reduce((n, [, l]) => n + l.length, 0), colr = new Uint8Array(14 + all.length * 6 + layers * 4), v = view(colr);
  v.setUint16(2, all.length); v.setUint32(4, 14); v.setUint32(8, 14 + all.length * 6); v.setUint16(12, layers);
  let first = 0;
  all.forEach(([gid, stack], i) => {
    const at = 14 + i * 6;
    v.setUint16(at, gid); v.setUint16(at + 2, first); v.setUint16(at + 4, stack.length);
    for (const { gid: g, colour } of stack) {
      const to = 14 + all.length * 6 + first++ * 4;
      v.setUint16(to, g); v.setUint16(to + 2, colour === TEXT ? FOREGROUND : palette.indexOf(colour));
    }
  });
  // A palette holds at least one colour, though every layer may be the text's.
  const colours = palette.length ? palette : ["000000"], cpal = new Uint8Array(14 + colours.length * 4), c = view(cpal);
  c.setUint16(2, colours.length); c.setUint16(4, 1); c.setUint16(6, colours.length); c.setUint32(8, 14);
  colours.forEach((hex, i) => cpal.set([4, 2, 0].map((k) => parseInt(hex.slice(k, k + 2), 16)).concat(255), 14 + i * 4));
  return { colr, cpal };
}

/** The coloured letters of a font `colourTables` wrote for, none for any other. */
export function layersOf(tables: ReadonlyMap<string, Uint8Array>): Map<number, Layer[]> {
  const colr = tables.get("COLR"), cpal = tables.get("CPAL"), out = new Map<number, Layer[]>();
  if (!colr || !cpal) return out;
  const v = view(colr), c = view(cpal), bases = v.getUint32(4), stack = v.getUint32(8), colours = c.getUint32(8);
  const hex = (i: number) => [2, 1, 0].map((k) => cpal[colours + i * 4 + k]!.toString(16).padStart(2, "0")).join("");
  for (let i = 0; i < v.getUint16(2); i++) {
    const at = bases + i * 6, first = v.getUint16(at + 2);
    out.set(v.getUint16(at), Array.from({ length: v.getUint16(at + 4) }, (_, k) => {
      const to = stack + (first + k) * 4, n = v.getUint16(to + 2);
      return { gid: v.getUint16(to), colour: n === FOREGROUND ? TEXT : hex(n) };
    }));
  }
  return out;
}

const pathOf = (contours: readonly (readonly Segment[])[]) => contours.map((c) => `M${c[0]!.x0} ${-c[0]!.y0}${c.map((s) => (s.cx === null ? `L${s.x1} ${-s.y1}` : `Q${s.cx} ${-s.cy!} ${s.x1} ${-s.y1}`)).join("")}Z`).join("");

/** `font` without the drawings it came with, which show its letters as they were before a change. */
export function withoutDrawings(font: Uint8Array): Uint8Array {
  const tables = readTables(font);
  return tables.has("SVG ") ? writeFont(font, new Map([...tables].filter(([tag]) => tag !== "SVG "))) : font;
}

/** `font` with its coloured letters as drawings too, for programs that read only those; a font of one colour as it is. */
export function withDrawings(font: Uint8Array): Uint8Array {
  const tables = readTables(font), letters = [...layersOf(tables)].sort((a, b) => a[0] - b[0]);
  if (!letters.length) return font;
  const text = new TextEncoder(), docs = letters.map(([gid, stack]) => text.encode(`<svg xmlns="http://www.w3.org/2000/svg"><g id="glyph${gid}">${stack.map((l) => `<path fill="${l.colour === TEXT ? "currentColor" : `#${l.colour}`}" d="${pathOf(segments(outline(tables, l.gid)!))}"/>`).join("")}</g></svg>`));
  const listed = 2 + letters.length * 12, out = new Uint8Array(10 + listed + docs.reduce((n, d) => n + d.length, 0)), v = view(out);
  v.setUint32(2, 10); v.setUint16(10, letters.length);
  let at = listed;
  letters.forEach(([gid], i) => {
    const to = 12 + i * 12, doc = docs[i]!;
    v.setUint16(to, gid); v.setUint16(to + 2, gid); v.setUint32(to + 4, at); v.setUint32(to + 8, doc.length);
    out.set(doc, 10 + at);
    at += doc.length;
  });
  return writeFont(font, new Map(tables).set("SVG ", out));
}
