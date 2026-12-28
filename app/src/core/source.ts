/**
 * A font source, as font editors keep one (core/ufoRead, core/glyphsRead), made into the TrueType file the rest of
 * Fontbend works on: its drawings, characters, spacing, pair kerning, names and heights. Its feature code and
 * anchors are not read, and of several masters one is.
 */
import { nameTable, sfnt, table } from "./blank";
import { mapped, trueTypePoints, type Drawn } from "./curves";
import { writeCmap } from "./draw";
import type { Point } from "./glyf";
import { plainOs2 } from "./os2";
import { writePost } from "./glyphNames";
import { pairTable, type PairGroups } from "./pairGroups";
import { encodeComposite, encodeSimple } from "./transform";

/** Another glyph drawn in this one: x' = a·x + c·y + dx, y' = b·x + d·y + dy. */
export type SourcePart = { readonly base: string; readonly m: readonly [a: number, b: number, c: number, d: number, dx: number, dy: number] };
export type SourceGlyph = { readonly name: string; readonly chars: readonly number[]; readonly width: number; readonly contours: readonly Drawn[]; readonly parts: readonly SourcePart[] };
export type SourceFont = {
  readonly family: string;
  readonly style: string;
  readonly em: number;
  readonly ascender: number;
  readonly descender: number;
  readonly lineGap: number;
  readonly xHeight: number | null;
  readonly capHeight: number | null;
  readonly weight: number;
  readonly italicAngle: number;
  /** Where a source says so itself; an angle alone tells it otherwise. */
  readonly italic?: boolean;
  /** 1 to 9, narrowest to widest; 5 is the usual. */
  readonly widthClass?: number;
  /** What the maker lets others do with the file, as OS/2's fsType has it. */
  readonly fsType?: number;
  readonly fixedPitch?: boolean;
  readonly underline?: { readonly at: number | null; readonly thick: number | null };
  readonly version: string;
  /** More names by name number: 0 copyright, 7 trademark, 8 to 12 makers and addresses, 13 and 14 license. */
  readonly names: ReadonlyMap<number, string>;
  readonly glyphs: readonly SourceGlyph[];
  readonly kerning: PairGroups;
};

const XY_VALUES = 2, ROUND_XY = 4;
/** Glyphs may be made of glyphs made of others this deep. */
const DEEPEST = 8;
/** The most parts and points drawn for all glyphs together; the largest fonts there are stay well under it. */
const MOST_STEPS = 10_000_000;

type Made = { points: Point[]; ends: number[]; parts: { gid: number; dx: number; dy: number }[] | null };

/** The same contour the other way round, starting where it did. */
const turned = (d: Drawn): Drawn => {
  const from = [d.start, ...d.segs.map((s) => s.to)], last = from.at(-1)!;
  const segs = d.segs.map((s, i): Drawn["segs"][number] => ("a" in s ? { a: s.b, b: s.a, to: from[i]! } : "c" in s ? { c: [...s.c].reverse(), to: from[i]! } : { to: from[i]! })).reverse();
  return { start: last, segs };
};
/** Twice the area inside, by the points alone: above zero for a contour that runs counter-clockwise. */
const turn = (d: Drawn): number => {
  const all = [d.start, ...d.segs.flatMap((s) => ("a" in s ? [s.a, s.b, s.to] : "c" in s ? [...s.c, s.to] : [s.to]))];
  return all.reduce((sum, p, i) => { const q = all[(i + 1) % all.length]!; return sum + p.x * q.y - q.x * p.y; }, 0);
};

/** The source as a TrueType font with one drawing of each glyph. Throws where it can't be made into one. */
export function sourceFont(source: SourceFont): Uint8Array {
  const { em } = source;
  if (!(Number.isInteger(em) && em >= 16 && em <= 16384)) throw new Error(`an em of ${em} units`);
  // A font's first glyph stands for the characters it lacks.
  const frame = (w: number, h: number): Drawn[] => [[0.08, 1], [0.12, -1]].map(([i, way]) => {
    const l = w * i!, r = w - l, b = way === 1 ? 0 : w * 0.04, t = h - b, ring = [{ x: l, y: b }, { x: r, y: b }, { x: r, y: t }, { x: l, y: t }];
    return { start: ring[0]!, segs: (way === 1 ? ring.slice(1) : ring.slice(1).reverse()).map((to) => ({ to })) };
  });
  const known = new Map<string, SourceGlyph>();
  for (const g of source.glyphs) if (!known.has(g.name)) known.set(g.name, g);
  /** Whether a glyph can be drawn whole: a letter whose accent the source lacks would pass for the plain letter. */
  const complete = (g: SourceGlyph, depth = 0): boolean => depth > DEEPEST || g.parts.every((p) => { const base = known.get(p.base); return base !== undefined && complete(base, depth + 1); });
  const cut = known.get(".notdef"), rest = [...known.values()].filter((g) => g.name !== ".notdef");
  if (!rest.length) throw new Error("a source without glyphs");
  if (rest.length >= 0xffff) throw new Error("more glyphs than a font can hold");

  /** A glyph's own contours and those of its parts, in one. */
  let steps = 0;
  const flat = (g: SourceGlyph, depth = 0): Drawn[] => {
    if (depth > DEEPEST) throw new Error(`${g.name} is made of itself`);
    // Parts made of parts multiply, so a small file could ask for more than a computer holds.
    if ((steps += g.contours.reduce((n, d) => n + d.segs.length, 1)) > MOST_STEPS) throw new Error("more parts within parts than can be drawn");
    return [...g.contours, ...g.parts.flatMap((p) => {
      const base = known.get(p.base);
      if (!base) return [];
      const mirrored = p.m[0] * p.m[3] - p.m[1] * p.m[2] < 0;
      return flat(base, depth + 1).map((d) => { const at = mapped(d, p.m); return mirrored ? turned(at) : at; });
    })];
  };
  const drawings = new Map(rest.map((g) => [g.name, flat(g)]));
  // Editors draw outer contours counter-clockwise for PostScript and clockwise for TrueType: the whole font tells which.
  const against = [...drawings.values()].reduce((sum, d) => sum + d.reduce((n, c) => n + turn(c), 0), 0) > 0;
  const notdef: SourceGlyph = cut ?? { name: ".notdef", chars: [], width: em / 2, contours: frame(em / 2, source.capHeight ?? em * 0.7).map((d) => (against ? d : turned(d))), parts: [] };
  const all = [notdef, ...rest], gids = new Map(all.map((g, i) => [g.name, i]));
  if (cut) drawings.set(".notdef", flat(cut)); else drawings.set(".notdef", [...notdef.contours]);

  // Accented letters keep their parts, so they follow their base; a part that is itself made of others, turned or sized is drawn in.
  const whole = (g: SourceGlyph): Made["parts"] => (g.parts.length && !g.contours.length && g.parts.every((p) => {
    const base = known.get(p.base);
    return base && base.contours.length && !base.parts.length && p.m[0] === 1 && p.m[1] === 0 && p.m[2] === 0 && p.m[3] === 1 && Math.abs(p.m[4]) < 32767 && Math.abs(p.m[5]) < 32767;
  }) ? g.parts.map((p) => ({ gid: gids.get(p.base)!, dx: Math.round(p.m[4]), dy: Math.round(p.m[5]) })) : null);
  const made = all.map((g): Made => ({ ...trueTypePoints(drawings.get(g.name)!, 1, em / 2000, against), parts: whole(g) }));
  if (made.some((m) => m.points.some((p) => Math.abs(p.x) > 32767 || Math.abs(p.y) > 32767))) throw new Error("a point too far out");

  const boxes = made.map(({ points: p }) => (p.length ? p.reduce((b, q) => [Math.min(b[0]!, q.x), Math.min(b[1]!, q.y), Math.max(b[2]!, q.x), Math.max(b[3]!, q.y)], [Infinity, Infinity, -Infinity, -Infinity]) : null));
  const bodies = made.map((m, i) => {
    if (!m.points.length) return new Uint8Array(0);
    if (!m.parts) return encodeSimple(m, m.ends.length > 1);
    const b = encodeComposite(m.parts.map((p) => ({ flags: XY_VALUES | ROUND_XY, gid: p.gid, dx: p.dx, dy: p.dy, m: [1, 0, 0, 1] })));
    boxes[i]!.forEach((n, k) => new DataView(b.buffer).setInt16(2 + k * 2, n));
    return b;
  });
  const n = all.length, starts = [0];
  for (const b of bodies) starts.push(starts.at(-1)! + ((b.length + 3) & ~3));
  const glyf = new Uint8Array(starts.at(-1)!);
  bodies.forEach((b, i) => glyf.set(b, starts[i]));
  const widths = all.map((g) => Math.max(0, Math.min(65535, Math.round(g.width)))), inked = boxes.flatMap((b, i) => (b ? [{ b, w: widths[i]! }] : []));
  const box = [0, 1, 2, 3].map((k) => (inked.length ? Math[k < 2 ? "min" : "max"](...inked.map((g) => g.b[k]!)) : 0)) as [number, number, number, number];

  const cmap = new Map<number, number>();
  all.forEach((g, i) => { if (complete(g)) for (const c of g.chars) if (c > 0 && c <= 0x10ffff && !cmap.has(c)) cmap.set(c, i); });
  if (!cmap.size) throw new Error("a source whose glyphs have no characters");
  const codes = [...cmap.keys()], bold = source.weight >= 700, italic = source.italic ?? source.italicAngle !== 0;
  const ascent = Math.round(source.ascender), descent = Math.round(source.descender), gap = Math.round(source.lineGap);
  const simple = made.filter((m) => !m.parts), most = (of: readonly number[]) => of.reduce((a, b) => Math.max(a, b), 0);
  const tables = new Map<string, Uint8Array>([
    ["head", table(54, (w) => {
      const version = Number(source.version);
      w.setUint32(0, 0x00010000); w.setUint32(4, version >= 0 && version < 32768 ? Math.round(version * 65536) : 0x00010000); w.setUint32(12, 0x5f0f3cf5); w.setUint16(16, 0b1011); w.setUint16(18, em);
      box.forEach((v, k) => w.setInt16(36 + k * 2, v));
      w.setUint16(44, (bold ? 1 : 0) | (italic ? 2 : 0)); w.setUint16(46, 8); w.setInt16(48, 2); w.setInt16(50, 1);
    })],
    ["hhea", table(36, (w) => {
      w.setUint32(0, 0x00010000); w.setInt16(4, ascent); w.setInt16(6, descent); w.setInt16(8, gap); w.setUint16(10, most(widths));
      w.setInt16(12, box[0]); w.setInt16(14, inked.reduce((m, g) => Math.min(m, g.w - g.b[2]!), 32767)); w.setInt16(16, box[2]); w.setInt16(18, 1); w.setUint16(34, n);
    })],
    ["maxp", table(32, (w) => {
      w.setUint32(0, 0x00010000); w.setUint16(4, n); w.setUint16(6, most(simple.map((m) => m.points.length))); w.setUint16(8, most(simple.map((m) => m.ends.length)));
      const composite = made.filter((m) => m.parts);
      w.setUint16(10, most(composite.map((m) => m.points.length))); w.setUint16(12, most(composite.map((m) => m.ends.length))); w.setUint16(14, 2);
      w.setUint16(28, most(composite.map((m) => m.parts!.length))); w.setUint16(30, composite.length ? 1 : 0);
    })],
    ["OS/2", plainOs2({
      em, widths, weight: source.weight, width: source.widthClass, fsType: source.fsType, bold, italic, ascent, descent, gap, box, codes,
      xHeight: source.xHeight ?? boxes[cmap.get(0x78) ?? -1]?.[3] ?? 0, capHeight: source.capHeight ?? boxes[cmap.get(0x48) ?? -1]?.[3] ?? 0,
    })],
    ["hmtx", table(n * 4, (w) => widths.forEach((x, i) => { w.setUint16(i * 4, x); w.setInt16(i * 4 + 2, boxes[i]?.[0] ?? 0); }))],
    ["loca", table((n + 1) * 4, (w) => starts.forEach((s, i) => w.setUint32(i * 4, s)))],
    ["glyf", glyf],
    ["cmap", writeCmap(null, cmap)],
  ]);
  const post = table(32, (w) => { w.setInt32(4, Math.round(source.italicAngle * 65536)); w.setInt16(8, Math.round(source.underline?.at ?? -em / 10)); w.setInt16(10, Math.round(source.underline?.thick ?? em / 20)); w.setUint32(12, source.fixedPitch ? 1 : 0); });
  tables.set("post", writePost(post, all.map((g) => (/^[\x21-\x7e]{1,63}$/.test(g.name) ? g.name : `glyph${gids.get(g.name)!}`))));

  const plain = /^(regular|bold|italic|bold italic)$/i.test(source.style), family = source.family || "Untitled", style = source.style || "Regular", full = plain && /^regular$/i.test(style) ? family : `${family} ${style}`;
  const script = `${family}-${style}`.replace(/[^A-Za-z0-9-]/g, "").slice(0, 63);
  const names: [number, string][] = [...source.names].filter(([id, s]) => s && ![1, 2, 3, 4, 5, 6, 16, 17].includes(id));
  names.push([1, plain ? family : full], [2, plain ? style : "Regular"], [3, `${source.version};${script}`], [4, full], [5, `Version ${source.version}`], [6, script]);
  if (!plain) names.push([16, family], [17, style]);
  tables.set("name", nameTable(names.sort((a, b) => a[0] - b[0])));
  const gpos = pairTable(source.kerning, gids);
  if (gpos) tables.set("GPOS", gpos);
  return sfnt(tables);
}
