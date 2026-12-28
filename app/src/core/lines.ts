/**
 * A font of single lines, for machines that follow a line with a pen, a laser or a blade: every letter is the middle of
 * its strokes (core/centre). A TrueType contour must close, so in the TTF each line runs to its end and back on itself;
 * the SVG font holds open lines, drawn once.
 */
import { centreLines, type Stroke } from "./centre";
import { glyphMap } from "./cmap";
import type { ZipEntry } from "./zip";
import { glyphData, outline, segments, type Point } from "./glyf";
import { lsbOffset, writeGlyphs } from "./newaxes";
import { advances, nameText } from "./otf";
import { kernRows } from "./ufo";
import { readTables, view, writeFont } from "./sfnt";
import { cubicToQuads, type Contour } from "./svg";
import { encodeSimple } from "./transform";

/** Written for the old outlines. */
const STALE = ["hdmx", "LTSH", "VDMX", "DSIG"];

/** The stroke's points out and, but for its two ends, back again. */
function thereAndBack(stroke: Stroke, em: number): Point[] {
  const segs: Contour["segs"] = [], first = stroke.curves[0]!.from;
  for (const c of stroke.curves) {
    if (c.out) cubicToQuads(c.from, c.out, c.in!, c.to, em / 2000, segs);
    else segs.push({ kind: "L", to: c.to });
  }
  const out = [{ ...first, on: true }, ...segs.flatMap((s) => [...(s.kind === "Q" ? [{ ...s.c, on: false }] : []), { ...s.to, on: true }])]
    .map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), on: p.on }))
    .filter((p, i, all) => { const q = all[i - 1]; return !(q && p.on && q.on && p.x === q.x && p.y === q.y); });
  return [...out, ...out.slice(1, -1).reverse()];
}

/** `ttf`, a made font with no sliders, with a single line in place of every stroke. */
export function lineFont(ttf: Uint8Array): Uint8Array {
  const tables = readTables(ttf);
  if (tables.has("fvar")) throw new Error("lineFont: a font that still has sliders");
  const count = view(tables.get("maxp")!).getUint16(4), em = view(tables.get("head")!).getUint16(18), hhea = tables.get("hhea")!, hmtx = view(tables.get("hmtx")!);
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>();
  for (let g = 0; g < count; g++) {
    const old = glyphData(tables, g);
    // A letter made of others' parts is made of their lines.
    if (!old || old.length < 10 || view(old).getInt16(0) <= 0) continue;
    const points: Point[] = [], ends: number[] = [];
    for (const stroke of centreLines(outline(tables, g)!, em)) {
      const line = thereAndBack(stroke, em);
      if (line.length < 2) continue;
      points.push(...line);
      ends.push(points.length - 1);
    }
    if (!ends.length) continue;
    const data = encodeSimple({ points, ends }, false), origin = view(old).getInt16(2) - hmtx.getInt16(lsbOffset(hhea, g));
    replaced.set(g, { data, lsb: view(data).getInt16(2) - origin });
  }
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  for (const tag of STALE) out.delete(tag);
  return writeFont(ttf, out);
}

/** The open lines of a glyph of a font `lineFont` made, as SVG path data with y down when `flip`. */
function openLines(tables: Map<string, Uint8Array>, gid: number, dx = 0, flip = false): string {
  const n = (v: number) => String(Math.round(v * 10) / 10), at = (x: number, y: number) => `${n(x + dx)} ${n(flip ? -y : y)}`, glyph = outline(tables, gid);
  return (glyph?.points.length ? segments(glyph) : []).map((c) => c.slice(0, c.length >> 1).map((s, i) => `${i ? "" : `M${at(s.x0, s.y0)}`}${s.cx === null ? "L" : `Q${at(s.cx, s.cy!)} `}${at(s.x1, s.y1)}`).join("")).join("");
}

const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The same font as an SVG font. */
export function lineSvg(ttf: Uint8Array): string {
  const tables = readTables(ttf), widths = advances(tables), em = view(tables.get("head")!).getUint16(18), hhea = view(tables.get("hhea")!), os2 = tables.get("OS/2");
  const heights = os2 && view(os2).getUint16(0) >= 2 ? ` cap-height="${view(os2).getInt16(88)}" x-height="${view(os2).getInt16(86)}"` : "";
  const glyphs = [...glyphMap(tables.get("cmap")!)].filter(([code]) => code >= 0x20 && !(code >= 0x7f && code < 0xa0)).sort((a, b) => a[0] - b[0])
    .map(([code, g]) => `<glyph unicode="&#x${code.toString(16)};" horiz-adv-x="${widths[g]}" d="${openLines(tables, g)}"/>`);
  const pairs = kernRows(tables.get("GPOS"), widths.length), codes = [...glyphMap(tables.get("cmap")!)].filter(([code]) => code > 0x20 && !(code >= 0x7f && code < 0xa0)).sort((a, b) => a[0] - b[0]);
  const kerns = codes.flatMap(([code, g]) => {
    const row = pairs.get(g), by = new Map<number, string[]>();
    if (row) for (const [next, r] of codes) if (row[r]) by.set(row[r], [...(by.get(row[r]) ?? []), `U+${next.toString(16)}`]);
    // SVG takes the room away where OpenType adds it.
    return [...by].map(([add, list]) => `<hkern u1="U+${code.toString(16)}" u2="${list.join(",")}" k="${-add}"/>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg">
<metadata>${escaped(nameText(tables, 0))}</metadata>
<defs>
<font id="${escaped(nameText(tables, 6))}" horiz-adv-x="${widths[0]}">
<font-face font-family="${escaped(nameText(tables, 16) || nameText(tables, 1))}" units-per-em="${em}" ascent="${hhea.getInt16(4)}" descent="${hhea.getInt16(6)}"${heights}/>
<missing-glyph horiz-adv-x="${widths[0]}" d="${openLines(tables, 0)}"/>
${[...glyphs, ...kerns].join("\n")}
</font>
</defs>
</svg>
`;
}

/** A word in the font's lines, for the page to draw: path data and its box, y down. */
export type LineSample = { readonly d: string; readonly box: readonly [number, number, number, number]; readonly em: number };
/** The font of lines in both formats, and `word` drawn with it. */
export type LineFiles = { readonly files: readonly ZipEntry[]; readonly sample: LineSample };

export function toLines(ttf: Uint8Array, stem: string, word: string): LineFiles {
  const font = lineFont(ttf), tables = readTables(font), map = glyphMap(tables.get("cmap")!), widths = advances(tables), hhea = view(tables.get("hhea")!), up = hhea.getInt16(4), down = hhea.getInt16(6);
  const pairs = kernRows(tables.get("GPOS"), widths.length);
  let x = 0, d = "", before = -1;
  for (const c of word) {
    const g = map.get(c.codePointAt(0)!);
    if (g === undefined) continue;
    x += pairs.get(before)?.[g] ?? 0;
    before = g;
    d += openLines(tables, g, x, true);
    x += widths[g]!;
  }
  return { files: [{ name: `${stem}.ttf`, bytes: font }, { name: `${stem}.svg`, bytes: new TextEncoder().encode(lineSvg(font)) }], sample: { d, box: [0, -up, x, up - down], em: view(tables.get("head")!).getUint16(18) } };
}
