/// <reference types="vite/client" />
/** Shared by the tests: Fraunces, Inter and Recursive from the catalog, every catalog font file, HarfBuzz shaping, the whole-file checksum check, and places and characters to compare fonts at. */
import { glyphMap } from "./cmap";
import { glyphData, outline, type Glyph } from "./glyf";
import { readTables, tagAt, view } from "./sfnt";
import { readSource, type Source } from "./transform";

const files = import.meta.glob<string>(["../../public/catalog/fraunces/fraunces.*.ttf", "../../public/catalog/inter/inter.*.ttf", "../../public/catalog/recursive/recursive.*.ttf"], { query: "?inline", import: "default", eager: true });
const bytes = (id: string) => {
  const file = Object.entries(files).find(([path]) => path.includes(`/${id}.`))![1];
  return Uint8Array.from(atob(file.slice(file.indexOf(",") + 1)), (c) => c.charCodeAt(0));
};
/** Fraunces's character map is format 4 only; Inter's also has format 12. */
export const fraunces = bytes("fraunces");
export const inter = bytes("inter");
/** Recursive's .notdef has curves. */
export const recursive = bytes("recursive");

/** OpenType's rule: the 32-bit sum of a whole font file, padded to 4 bytes, is 0xB1B0AFBA. */
export function checksumOk(font: Uint8Array): boolean {
  const v = view(font);
  let sum = 0;
  for (let i = 0; i + 3 < font.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  return font.length % 4 === 0 && sum === 0xb1b0afba;
}

const all = import.meta.glob<string>("../../public/catalog/*/*.ttf", { query: "?inline", import: "default", eager: true });
/** Every font file of the catalog, by file name. */
export const catalogFiles: readonly [string, Uint8Array][] = Object.entries(all).map(([path, file]) =>
  [path.slice(path.lastIndexOf("/") + 1), Uint8Array.from(atob(file.slice(file.indexOf(",") + 1)), (c) => c.charCodeAt(0))]);

type Hb = typeof import("harfbuzzjs");
let hb: Hb | null = null;
/** HarfBuzz's shaper (the full build, tests only): glyphs and positions of a text in a language, with features such as "-liga". */
export async function shaper(font: Uint8Array): Promise<(text: string, lang: string, features?: string[]) => string> {
  hb ??= await import("harfbuzzjs");
  const h = hb, f = new h.Font(new h.Face(new h.Blob(font)));
  const buf = new h.Buffer();
  return (text, lang, features = []) => {
    buf.reset();
    buf.addText(text); buf.setLanguage(lang); buf.guessSegmentProperties();
    h.shape(f, buf, features.map((x) => h.Feature.fromString(x)!));
    const out = buf.getGlyphInfos().map((g, i) => { const p = buf.getGlyphPositions()[i]!; return `${g.codepoint}@${p.xAdvance},${p.xOffset},${p.yOffset}`; }).join(" ");
    return out;
  };
}

/** Latin-1 letters and digits and Turkish's own, as the phase 7a measurement checked. */
export const CHARS = [...new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 224 }, (_, i) => i + 32)), ..."ĞğİıŞş"].filter((c) => /[\p{L}\p{N}]/u.test(c));

/** The default, every axis at its minimum, every axis at its maximum, and `between` places in between. */
export function places(font: Uint8Array, between: number): Record<string, number>[] {
  const fvar = readTables(font).get("fvar")!, v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  const list = Array.from({ length: v.getUint16(8) }, (_, k) => ({ tag: tagAt(fvar, at + k * size), min: v.getInt32(at + k * size + 4) / 65536, def: v.getInt32(at + k * size + 8) / 65536, max: v.getInt32(at + k * size + 12) / 65536 }));
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (f: (a: (typeof list)[number]) => number) => Object.fromEntries(list.map((a) => [a.tag, f(a)]));
  return [pick((a) => a.def), pick((a) => a.min), pick((a) => a.max), ...Array.from({ length: between }, () => pick((a) => a.min + random() * (a.max - a.min)))];
}

/** Outlines of the characters, composites resolved, from a static font, with how each glyph is stored. */
export function drawn(font: Uint8Array): { c: string; g: Glyph; source: Source }[] {
  const t = readTables(font), map = glyphMap(t.get("cmap")!);
  return CHARS.flatMap((c) => {
    const gid = map.get(c.codePointAt(0)!), g = gid === undefined ? null : outline(t, gid);
    return g ? [{ c, g, source: readSource(glyphData(t, gid!)) }] : [];
  });
}
