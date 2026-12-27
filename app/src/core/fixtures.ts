/// <reference types="vite/client" />
/** Shared by the tests: Fraunces, Inter and Recursive from the catalog, every catalog font file, HarfBuzz shaping, the whole-file checksum check, places and characters to compare fonts at, and where a line crosses an outline. */
import subsetFile from "harfbuzzjs/dist/harfbuzz-subset.wasm?url&inline";
import own from "../own.json";
import { glyphMap } from "./cmap";
import { writeCmap } from "./draw";
import { glyphData, outline, segments, type Glyph } from "./glyf";
import { readTables, tagAt, view, writeFont } from "./sfnt";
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

/** The font with no more than the characters `keep` allows: a plain keyboard's, unless told otherwise. */
export const only = (font: Uint8Array, keep = (code: number) => code < 0x7f): Uint8Array => {
  const tables = new Map(readTables(font)), cmap = tables.get("cmap")!;
  return writeFont(font, tables.set("cmap", writeCmap(cmap, new Map([...glyphMap(cmap)].filter(([c]) => keep(c))))));
};

/** OpenType's rule: the 32-bit sum of a whole font file, padded to 4 bytes, is 0xB1B0AFBA. */
export function checksumOk(font: Uint8Array): boolean {
  const v = view(font);
  let sum = 0;
  for (let i = 0; i + 3 < font.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  return font.length % 4 === 0 && sum === 0xb1b0afba;
}

const all = import.meta.glob<string>("../../public/catalog/*/*.ttf", { query: "?inline", import: "default" });
const load = async (path: string): Promise<Uint8Array> => {
  const file = await all[path]!();
  return Uint8Array.from(atob(file.slice(file.indexOf(",") + 1)), (c) => c.charCodeAt(0));
};
/** A font file of the catalog, by its path on the site. */
export const catalogFile = (path: string): Promise<Uint8Array> => load(`../../public/${path}`);
/** Fontbend's own fonts that stand for the rest of them, as one writer makes them all; VITE_EVERY_FONT=1 tests every one. */
const STAND = new Set(["moonrind-sans", "billsticker", "ledgerline", "softloaf", "ironquill", "dockside-stencil", "chiselwood", "crate-slab", "evenly-mono", "flatbed-wide", "hitchpost", "low-battery", "kerfblock", "slatgate", "loopwire", "beadwick", "floorplan-walls", "glitchhook"]);
const others = new Set(own.fonts.map((f) => f.id).filter((id) => !import.meta.env.VITE_EVERY_FONT && !STAND.has(id)));
/** The font files of the catalog, by file name. */
export const catalogFiles: readonly [string, Uint8Array][] = await Promise.all(Object.keys(all).filter((path) => !others.has(path.split("/").at(-2)!)).map(async (path): Promise<[string, Uint8Array]> => [path.slice(path.lastIndexOf("/") + 1), await load(path)]));

/** HarfBuzz's subset build as the page loads it: from bytes, its memory can grow. */
export const subsetWasm = Uint8Array.from(atob(subsetFile.slice(subsetFile.indexOf(",") + 1)), (c) => c.charCodeAt(0));

type Hb = typeof import("harfbuzzjs");
let hb: Hb | null = null;
/** HarfBuzz's shaper (the full build, tests only): glyphs and positions of a text in a language, with features such as "-liga". `at`: where on its axes a variable font is. */
export async function shaper(font: Uint8Array, at: Readonly<Record<string, number>> = {}): Promise<(text: string, lang: string, features?: string[]) => string> {
  hb ??= await import("harfbuzzjs");
  const h = hb, f = new h.Font(new h.Face(new h.Blob(font)));
  f.setVariations(Object.entries(at).map(([tag, value]) => new h.Variation(tag, value)));
  const buf = new h.Buffer();
  return (text, lang, features = []) => {
    buf.reset();
    buf.addText(text); buf.setLanguage(lang); buf.guessSegmentProperties();
    h.shape(f, buf, features.map((x) => h.Feature.fromString(x)!));
    const out = buf.getGlyphInfos().map((g, i) => { const p = buf.getGlyphPositions()[i]!; return `${g.codepoint}@${p.xAdvance},${p.xOffset},${p.yOffset}`; }).join(" ");
    return out;
  };
}

/** Latin-1 letters and digits and Turkish's own. */
export const CHARS = [...new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 224 }, (_, i) => i + 32)), ..."ĞğİıŞş"].filter((c) => /[\p{L}\p{N}]/u.test(c));

/** The default, every axis at its minimum, every axis at its maximum, and `between` places in between. */
export function places(font: Uint8Array, between: number): Record<string, number>[] {
  const fvar = readTables(font).get("fvar");
  // A font with one weight is at one place only.
  if (!fvar) return [{}];
  const v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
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

/**
 * How far apart two drawings of one glyph lie, however their points are laid out: the farthest any
 * place on either outline lies from the other outline, curves followed in 16 steps.
 */
export function outlineGap(a: Glyph, b: Glyph): number {
  const lines = (g: Glyph) => segments(g).map((contour) => contour.flatMap((s) => s.cx === null || s.cy === null
    ? [[s.x0, s.y0] as const]
    : Array.from({ length: 16 }, (_, i) => { const t = i / 16; return [(1 - t) ** 2 * s.x0 + 2 * (1 - t) * t * s.cx! + t * t * s.x1, (1 - t) ** 2 * s.y0 + 2 * (1 - t) * t * s.cy! + t * t * s.y1] as const; })));
  const ra = lines(a), rb = lines(b);
  if (ra.length === 0 || rb.length === 0) return ra.length === rb.length ? 0 : Infinity;
  const far = (from: typeof ra, to: typeof rb) => {
    const edges = to.flatMap((ring) => ring.map(([x0, y0], i) => {
      const [x1, y1] = ring[(i + 1) % ring.length]!, dx = x1 - x0, dy = y1 - y0;
      return [x0, y0, dx, dy, dx * dx + dy * dy] as const;
    }));
    let worst = 0, last = 0; // worst is squared
    for (const [x, y] of from.flat()) {
      let best = Infinity;
      // Starting at the edge nearest the previous place, as the two outlines run side by side.
      const start = last;
      for (let k = 0; k < edges.length; k++) {
        const i = (start + k) % edges.length, [x0, y0, dx, dy, len] = edges[i]!;
        const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len));
        const ex = x - x0 - t * dx, ey = y - y0 - t * dy, d = ex * ex + ey * ey;
        if (d < best) { best = d; last = i; }
        // A place nearer than the farthest found so far can't change the answer.
        if (best <= worst) break;
      }
      if (best > worst) worst = best;
    }
    return Math.sqrt(worst);
  };
  return Math.max(far(ra, rb), far(rb, ra));
}

/** The lightest, middle and heaviest weight the font was drawn with. */
export function weights(font: Uint8Array): number[] {
  const fvar = readTables(font).get("fvar")!, v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  const k = Array.from({ length: v.getUint16(8) }, (_, i) => i).find((i) => tagAt(fvar, at + i * size) === "wght")!;
  const min = v.getInt32(at + k * size + 4) / 65536, max = v.getInt32(at + k * size + 12) / 65536;
  return [min, Math.round((min + max) / 2), max];
}

/** Where a horizontal line at `y` crosses the glyph's outline, left to right, with the way each crossing winds. */
export function crossings(glyph: Glyph, y: number): [number, number][] {
  const hits: [number, number][] = [];
  for (const contour of segments(glyph)) {
    for (const s of contour) {
      const cy = s.cy ?? (s.y0 + s.y1) / 2, cx = s.cx ?? (s.x0 + s.x1) / 2;
      const a = s.y0 - 2 * cy + s.y1, b = 2 * (cy - s.y0), c = s.y0 - y;
      const roots = Math.abs(a) < 1e-9 ? [-c / b] : [-1, 1].map((sign) => (-b + sign * Math.sqrt(b * b - 4 * a * c)) / (2 * a));
      for (const t of roots) {
        if (!(t >= 0 && t < 1)) continue;
        const dy = 2 * (1 - t) * (cy - s.y0) + 2 * t * (s.y1 - cy);
        if (dy !== 0) hits.push([(1 - t) ** 2 * s.x0 + 2 * (1 - t) * t * cx + t * t * s.x1, Math.sign(dy)]);
      }
    }
  }
  return hits.sort((p, q) => p[0] - q[0]);
}
