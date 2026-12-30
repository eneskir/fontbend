/**
 * Pages of set text as a PDF. The letters stay text, so they can be selected and searched and print sharp at any size,
 * and each font goes in with only the tables a page draws from.
 */
import { advances, nameText } from "./otf";
import { readTables, view, writeFont } from "./sfnt";
import type { Placed } from "./shaper";

/** A line set in one font, from where it starts on its baseline; places are in points from the page's top left. */
export type Run = { readonly font: number; readonly size: number; readonly x: number; readonly y: number; readonly grey?: number; readonly text: string; readonly glyphs: readonly Placed[] };
/** A filled bar: a rule between rows. */
export type Bar = { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly grey: number };
export type Page = { readonly runs: readonly Run[]; readonly bars: readonly Bar[] };
export type Paged = { readonly width: number; readonly height: number; readonly title: string; readonly lang: string; readonly fonts: readonly Uint8Array[]; readonly pages: readonly Page[] };

/** What a PDF reader draws a TrueType font from; the rest is for setting text, which is done here. */
const DRAWN_FROM = ["head", "hhea", "hmtx", "maxp", "loca", "glyf", "cvt ", "fpgm", "prep"];

const n = (v: number) => String(Math.round(v * 1000) / 1000 || 0);
const hex = (v: number) => v.toString(16).toUpperCase().padStart(4, "0");
const utf16 = (text: string) => Array.from({ length: text.length }, (_, i) => hex(text.charCodeAt(i))).join("");
const bytesOf = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
/** A PDF text string: UTF-16 with its mark, written as hex. */
const words = (text: string) => `<FEFF${utf16(text)}>`;

async function deflated(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}

/** Glyph → the text it stands for: the first glyph of a ligature or an accented letter carries all of it. */
function spoken(runs: readonly Run[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const { glyphs, text } of runs) for (const [i, g] of glyphs.entries()) {
    if (glyphs[i - 1]?.at === g.at || out.has(g.gid)) continue;
    const next = glyphs.find((o, k) => k > i && o.at > g.at);
    out.set(g.gid, text.slice(g.at, next?.at ?? text.length));
  }
  return out;
}

const CMAP_HEAD = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange";
/** The most pairs one block of a character map may hold. */
const CMAP_BLOCK = 100;
function characterMap(of: ReadonlyMap<number, string>): string {
  const rows = [...of].filter(([, text]) => text).map(([gid, text]) => `<${hex(gid)}> <${utf16(text)}>`), blocks: string[] = [];
  for (let i = 0; i < rows.length; i += CMAP_BLOCK) { const some = rows.slice(i, i + CMAP_BLOCK); blocks.push(`${some.length} beginbfchar\n${some.join("\n")}\nendbfchar`); }
  return [CMAP_HEAD, ...blocks, "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");
}

/** A page's drawing: its bars, then its text, each line placed glyph by glyph as HarfBuzz set it. */
function drawing({ runs, bars }: Page, height: number, widths: readonly (readonly number[])[], ems: readonly number[], says: readonly ReadonlyMap<number, string>[]): string {
  const out = bars.map((b) => `${n(b.grey)} g ${n(b.x)} ${n(height - b.y - b.height)} ${n(b.width)} ${n(b.height)} re f`);
  for (const { font, size, x, y, grey = 0, glyphs, text } of runs) {
    if (!glyphs.length) continue;
    // A line whose glyphs stand for other letters elsewhere says itself what is copied; any other is left to them, letter by letter.
    const letters = glyphs.map((g) => says[font]!.get(g.gid)), plain = letters.every(Boolean) && letters.join("") === text;
    if (!plain) out.push(`/Span << /ActualText ${words(text)} >> BDC`);
    const per = 1000 / ems[font]!, parts: string[] = [];
    let row = "", rise = 0, pen = glyphs[0]!.x * per;
    const close = () => { if (row) parts.push(`[${row}] TJ`); row = ""; };
    for (const g of glyphs) {
      if (g.y !== rise) { close(); rise = g.y; parts.push(`${n((g.y * size) / ems[font]!)} Ts`); }
      const off = pen - g.x * per;
      if (Math.abs(off) > 0.01) row += n(off);
      row += `<${hex(g.gid)}>`;
      pen = (g.x + widths[font]![g.gid]!) * per;
    }
    close();
    out.push(`${n(grey)} g BT /F${font} ${n(size)} Tf 1 0 0 1 ${n(x + (glyphs[0]!.x * size) / ems[font]!)} ${n(height - y)} Tm ${parts.join(" ")}${rise ? " 0 Ts" : ""} ET`);
    if (!plain) out.push("EMC");
  }
  return out.join("\n");
}

export async function pdfOf({ width, height, title, lang, fonts, pages }: Paged): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [], at: number[] = [];
  let length = 0;
  const put = (bytes: Uint8Array) => { chunks.push(bytes); length += bytes.length; };
  const object = (id: number, body: string, stream?: Uint8Array) => {
    at[id] = length;
    put(bytesOf(`${id} 0 obj\n${body}\n`));
    if (stream) { put(bytesOf("stream\n")); put(stream); put(bytesOf("\nendstream\n")); }
    put(bytesOf("endobj\n"));
  };
  const packed = async (id: number, text: Uint8Array, more = "") => { const z = await deflated(text); object(id, `<< /Length ${z.length} /Filter /FlateDecode${more} >>`, z); };
  // The mark after the first line tells programs that carry files that this one is not text.
  put(bytesOf("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n"));
  const FONT = 5, pageId = (i: number) => 4 + fonts.length * FONT + i * 2, fontId = (i: number) => 4 + i * FONT;
  object(1, `<< /Type /Catalog /Pages 2 0 R /Lang ${words(lang)} /ViewerPreferences << /DisplayDocTitle true >> >>`);
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`);
  object(3, `<< /Title ${words(title)} /Creator ${words("Fontbend")} /Producer ${words("Fontbend")} >>`);

  const widths: number[][] = [], ems: number[] = [], says: Map<number, string>[] = [];
  for (const [i, font] of fonts.entries()) {
    const tables = readTables(font), head = view(tables.get("head")!), hhea = view(tables.get("hhea")!), em = head.getUint16(18), wide = advances(tables), id = fontId(i);
    widths.push(wide); ems.push(em);
    const text = spoken(pages.flatMap((p) => p.runs.filter((r) => r.font === i))), used = [...new Set(pages.flatMap((p) => p.runs.filter((r) => r.font === i).flatMap((r) => r.glyphs.map((g) => g.gid))))].sort((a, b) => a - b);
    says.push(text);
    const per = 1000 / em, name = `${String.fromCharCode(...[0, 1, 2, 3, 4, 5].map((k) => 65 + ((i + k * 7) % 26)))}+${nameText(tables, 6).replace(/[^A-Za-z0-9-]/g, "") || `Font${i}`}`;
    const file = writeFont(font, new Map([...tables].filter(([tag]) => DRAWN_FROM.includes(tag))));
    object(id, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${id + 1} 0 R] /ToUnicode ${id + 4} 0 R >>`);
    object(id + 1, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /CIDToGIDMap /Identity /FontDescriptor ${id + 2} 0 R /DW 0 /W [${used.map((g) => `${g} [${n(wide[g]! * per)}]`).join(" ")}] >>`);
    object(id + 2, `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${[36, 38, 40, 42].map((k) => n(head.getInt16(k) * per)).join(" ")}] /ItalicAngle 0 /Ascent ${n(hhea.getInt16(4) * per)} /Descent ${n(hhea.getInt16(6) * per)} /CapHeight 700 /StemV 80 /FontFile2 ${id + 3} 0 R >>`);
    await packed(id + 3, file, ` /Length1 ${file.length}`);
    await packed(id + 4, bytesOf(characterMap(text)));
  }
  const resources = `<< /Font << ${fonts.map((_, i) => `/F${i} ${fontId(i)} 0 R`).join(" ")} >> >>`;
  for (const [i, page] of pages.entries()) {
    object(pageId(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(width)} ${n(height)}] /Resources ${resources} /Contents ${pageId(i) + 1} 0 R >>`);
    await packed(pageId(i) + 1, bytesOf(drawing(page, height, widths, ems, says)));
  }
  const from = length, count = at.length;
  put(bytesOf(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${from}\n%%EOF\n`));
  const out = new Uint8Array(length);
  let k = 0;
  for (const c of chunks) { out.set(c, k); k += c.length; }
  return out;
}
