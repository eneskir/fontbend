/**
 * A font cut into the parts a web page loads one by one: a browser reads each part's `unicode-range` and fetches only
 * the ones whose characters are on the page.
 */
import { colourTables, layersOf, type Layer } from "./colour";
import type { Instancer } from "./harfbuzz";
import { advances } from "./otf";
import { readTables, tagAt, view, writeFont } from "./sfnt";

export type WebPart = { readonly id: string; readonly codes: readonly number[]; readonly range: string };

type Span = readonly [number, number];
/** Accents that stand on letters of several scripts; a letter and its accent must come from one file. */
const ACCENTS: readonly Span[] = [[0x300, 0x304], [0x306, 0x308], [0x30a, 0x30c], [0x323, 0x323], [0x327, 0x328]];
/**
 * The parts, the first that holds a character takes it. Turkish letters go with Western ones, so a page in either
 * loads one file and pairs such as Tş keep their spacing.
 */
const PARTS: readonly (readonly [id: string, spans: readonly Span[]])[] = [
  ["latin", [[0, 0xff], [0x11e, 0x11f], [0x130, 0x131], [0x152, 0x153], [0x15e, 0x15f], [0x2bb, 0x2bc], [0x2c6, 0x2c6], [0x2da, 0x2da], [0x2dc, 0x2dc], [0x2000, 0x206f], [0x20ac, 0x20ac], [0x20ba, 0x20ba], [0x2122, 0x2122], [0x2212, 0x2212], [0x2215, 0x2215], [0xfb00, 0xfb06], [0xfeff, 0xfeff], [0xfffd, 0xfffd]]],
  ["latin-ext", [[0x100, 0x2ff], ...ACCENTS, [0x1d00, 0x1dbf], [0x1e00, 0x1eff], [0x20a0, 0x20cf], [0x2c60, 0x2c7f], [0xa720, 0xa7ff], [0xab30, 0xab6f]]],
  ["greek", [[0x370, 0x3ff], [0x1f00, 0x1fff]]],
  ["cyrillic", [[0x400, 0x52f], [0x1c80, 0x1c8f], [0x2de0, 0x2dff], [0xa640, 0xa69f]]],
];
/** Parts whose letters wear the shared accents. */
const ACCENTED = ["greek", "cyrillic"];
/** A script with fewer characters than this is not worth a file of its own. */
const FEW = 24;

const inside = (spans: readonly Span[], c: number) => spans.some(([a, b]) => c >= a && c <= b);
const hex = (c: number) => c.toString(16).toUpperCase();
/** CSS's unicode-range for `codes`, in order: single code points and runs of them. */
export function unicodeRange(codes: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const c of codes) { const last = runs.at(-1); if (last && c === last[1] + 1) last[1] = c; else runs.push([c, c]); }
  return runs.map(([a, b]) => (a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`)).join(", ");
}

/** The parts of a font with the characters `chars`; what no part takes goes to "symbols". */
export function webParts(chars: Iterable<number>): WebPart[] {
  const all = [...new Set(chars)].sort((a, b) => a - b), taken = new Map<string, number[]>([...PARTS.map(([id]) => [id, []] as [string, number[]]), ["symbols", []]]);
  for (const c of all) taken.get(PARTS.find(([, spans]) => inside(spans, c))?.[0] ?? "symbols")!.push(c);
  const rest = taken.get("symbols")!;
  for (const [id, codes] of taken) if (id !== "latin" && id !== "symbols" && codes.length < FEW) rest.push(...codes.splice(0));
  if (rest.length < FEW && taken.get("latin")!.length) taken.get("latin")!.push(...rest.splice(0));
  const accents = all.filter((c) => inside(ACCENTS, c));
  for (const id of ACCENTED) if (taken.get(id)!.length) taken.get(id)!.push(...accents);
  return [...taken].filter(([, codes]) => codes.length).map(([id, codes]) => { const sorted = [...codes].sort((a, b) => a - b); return { id, codes: sorted, range: unicodeRange(sorted) }; });
}

/** `font` with only the characters `codes`, every slider it has kept. */
export function cutTo(hb: Instancer, font: Uint8Array, codes: readonly number[]): Uint8Array {
  const fvar = readTables(font).get("fvar"), ranges: Record<string, [number, number]> = {};
  if (fvar) {
    const v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
    for (let k = 0; k < v.getUint16(8); k++) ranges[tagAt(fvar, at + k * size)] = [v.getInt32(at + k * size + 4) / 65536, v.getInt32(at + k * size + 12) / 65536];
  }
  const letters = layersOf(readTables(font));
  return letters.size ? cutColours(hb, font, letters, codes) : hb.instance(font, {}, ranges, codes);
}

/**
 * The same for a font with letters in two colours: HarfBuzz's build carries the colour tables over as they are, with
 * the old glyph numbers. Which glyphs it keeps shows in a copy whose widths are the glyphs' numbers; it keeps their order.
 */
function cutColours(hb: Instancer, font: Uint8Array, letters: ReadonlyMap<number, readonly Layer[]>, codes: readonly number[]): Uint8Array {
  const tables = readTables(font), count = view(tables.get("maxp")!).getUint16(4), hhea = tables.get("hhea")!.slice(), numbers = new Uint8Array(count * 4);
  view(hhea).setUint16(34, count);
  for (let g = 0; g < count; g++) view(numbers).setUint16(g * 4, g);
  const kept = [...advances(readTables(hb.instance(writeFont(font, new Map(tables).set("hhea", hhea).set("hmtx", numbers)), {}, {}, codes)))];
  const layers = kept.flatMap((g) => letters.get(g)?.map((l) => l.gid) ?? []), cut = readTables(hb.instance(font, {}, {}, codes, layers));
  const now = new Map([...new Set([...kept, ...layers])].sort((a, b) => a - b).map((g, i) => [g, i]));
  if (view(cut.get("maxp")!).getUint16(4) !== now.size) throw new Error("cutColours: other glyphs kept than expected");
  const { colr, cpal } = colourTables(new Map(kept.flatMap((g) => { const l = letters.get(g); return l ? [[now.get(g)!, l.map((x) => ({ ...x, gid: now.get(x.gid)! }))] as const] : []; })));
  return writeFont(font, new Map(cut).set("COLR", colr).set("CPAL", cpal));
}
