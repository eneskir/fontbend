/**
 * A font source, as font editors keep one (core/ufoRead, core/glyphsRead), made into the TrueType file the rest of
 * Fontbend works on: its drawings, characters, spacing, pair kerning, names and heights. Its feature code and
 * anchors are not read, and of several masters one is.
 */
import { nameTable, sfnt, table } from "./blank";
import { trueTypePoints, type Drawn } from "./curves";
import { writeCmap } from "./draw";
import type { Point } from "./glyf";
import { writePost } from "./glyphNames";
import { writeGsub } from "./gsub";
import { EMPTY, pairSubtable } from "./kern";
import type { Pt } from "./svg";
import { encodeComposite, encodeSimple } from "./transform";

/** Another glyph drawn in this one: x' = a·x + c·y + dx, y' = b·x + d·y + dy. */
export type SourcePart = { readonly base: string; readonly m: readonly [a: number, b: number, c: number, d: number, dx: number, dy: number] };
export type SourceGlyph = { readonly name: string; readonly chars: readonly number[]; readonly width: number; readonly contours: readonly Drawn[]; readonly parts: readonly SourcePart[] };
/** The room between two glyphs or groups of glyphs; `first` and `second` list the groups by name. */
export type SourceKerning = {
  readonly first: ReadonlyMap<string, readonly string[]>;
  readonly second: ReadonlyMap<string, readonly string[]>;
  readonly pairs: readonly (readonly [first: string, second: string, room: number])[];
};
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
  readonly version: string;
  /** More names by name number: 0 copyright, 7 trademark, 8 to 12 makers and addresses, 13 and 14 license. */
  readonly names: ReadonlyMap<number, string>;
  readonly glyphs: readonly SourceGlyph[];
  readonly kerning: SourceKerning;
};

const XY_VALUES = 2, ROUND_XY = 4;
const PAIR = 2, X_ADVANCE = 4, GPOS_EXTENSION = 9;
/** Glyphs may be made of glyphs made of others this deep. */
const DEEPEST = 8;
/** The most bytes a pair table may hold and still reach its own parts. */
const SUBTABLE_MAX = 60000;

type Made = { points: Point[]; ends: number[]; parts: { gid: number; dx: number; dy: number }[] | null };

const mapped = (d: Drawn, [a, b, c, e, x, y]: SourcePart["m"]): Drawn => {
  const at = (p: Pt) => ({ x: a * p.x + c * p.y + x, y: b * p.x + e * p.y + y });
  return { start: at(d.start), segs: d.segs.map((s) => ("a" in s ? { a: at(s.a), b: at(s.b), to: at(s.to) } : "c" in s ? { c: at(s.c), to: at(s.to) } : { to: at(s.to) })) };
};
/** The same contour the other way round, starting where it did. */
const turned = (d: Drawn): Drawn => {
  const from = [d.start, ...d.segs.map((s) => s.to)], last = from.at(-1)!;
  const segs = d.segs.map((s, i): Drawn["segs"][number] => ("a" in s ? { a: s.b, b: s.a, to: from[i]! } : "c" in s ? { c: s.c, to: from[i]! } : { to: from[i]! })).reverse();
  return { start: last, segs };
};
/** Twice the area inside, by the points alone: above zero for a contour that runs counter-clockwise. */
const turn = (d: Drawn): number => {
  const all = [d.start, ...d.segs.flatMap((s) => ("a" in s ? [s.a, s.b, s.to] : "c" in s ? [s.c, s.to] : [s.to]))];
  return all.reduce((sum, p, i) => { const q = all[(i + 1) % all.length]!; return sum + p.x * q.y - q.x * p.y; }, 0);
};

/** GPOS with the source's kerning, or null where it has none. */
function pairTable(k: SourceKerning, gids: ReadonlyMap<string, number>): Uint8Array | null {
  const has = (names: readonly string[] | undefined) => (names ?? []).flatMap((n) => gids.get(n) ?? []);
  const members = (side: ReadonlyMap<string, readonly string[]>) => new Map([...side].map(([name, glyphs]) => [name, has(glyphs)] as const));
  const first = members(k.first), second = members(k.second);
  // Pairs that name a glyph win over pairs of two groups; among them the first glyph counts for more, as UFO orders them.
  const single = new Map<number, Map<number, number>>(), grouped: [string, string, number][] = [];
  const exact = k.pairs.map(([a, b, room]) => ({ a, b, room: Math.round(room), rank: (first.has(a) ? 0 : 2) + (second.has(b) ? 0 : 1) })).sort((p, q) => p.rank - q.rank);
  for (const { a, b, room, rank } of exact) {
    if (Math.abs(room) > 32767) continue;
    if (rank === 0) { grouped.push([a, b, room]); continue; }
    for (const g of first.get(a) ?? has([a])) for (const r of second.get(b) ?? has([b])) single.set(g, (single.get(g) ?? new Map<number, number>()).set(r, room));
  }
  const data: Uint8Array[] = [];
  let batch = new Map<number, Map<number, number>>(), size = 0;
  const flush = () => { if (batch.size) data.push(pairSubtable(batch)); batch = new Map(); size = 0; };
  for (const [g, row] of [...single].sort((p, q) => p[0] - q[0])) {
    const own = 6 + row.size * 4;
    if (size + own > SUBTABLE_MAX) flush();
    if (own <= SUBTABLE_MAX) { batch.set(g, row); size += own; }
  }
  flush();

  // A glyph in two groups of one side stays in the first.
  const firsts = [...new Set(grouped.map(([a]) => a))], seconds = [...new Set(grouped.map(([, b]) => b))].filter((b) => second.get(b)!.length);
  const seen = new Set<number>(), owned = new Map(firsts.map((a) => [a, first.get(a)!.filter((g) => !seen.has(g) && !!seen.add(g))] as const));
  const room = new Map(grouped.map(([a, b, n]) => [`${a}\n${b}`, n])), perTable = Math.max(1, Math.floor(SUBTABLE_MAX / 2 / ((seconds.length + 1) * 2)));
  const live = firsts.filter((a) => owned.get(a)!.length);
  const classDef = (groups: readonly (readonly number[])[]): number[] => {
    const at = new Map<number, number>();
    groups.forEach((g, i) => { for (const gid of g) if (!at.has(gid)) at.set(gid, i + 1); });
    const rows = [...at].sort((p, q) => p[0] - q[0]);
    return [2, rows.length, ...rows.flatMap(([gid, c]) => [gid, gid, c])];
  };
  for (let i = 0; i < live.length && seconds.length; i += perTable) {
    const some = live.slice(i, i + perTable), covered = some.flatMap((a) => owned.get(a)!).sort((a, b) => a - b);
    const one = classDef(some.map((a) => owned.get(a)!)), two = classDef(seconds.map((b) => second.get(b)!)), matrix = (some.length + 1) * (seconds.length + 1);
    const coverageAt = 16 + matrix * 2, oneAt = coverageAt + 4 + covered.length * 2, twoAt = oneAt + one.length * 2;
    if (twoAt + two.length * 2 > 0xffff) throw new RangeError("the kerning has more groups than a font can hold");
    const words = [2, coverageAt, X_ADVANCE, 0, oneAt, twoAt, some.length + 1, seconds.length + 1,
      ...["", ...some].flatMap((a) => ["", ...seconds].map((b) => (a && b ? room.get(`${a}\n${b}`) ?? 0 : 0))), 1, covered.length, ...covered, ...one, ...two];
    data.push(table(words.length * 2, (w) => words.forEach((n, k2) => w.setUint16(k2 * 2, n & 0xffff))));
  }
  if (!data.length) return null;
  return writeGsub({ ...EMPTY, scripts: ["DFLT", "latn"].map((tag) => ({ tag, base: { required: 0xffff, features: [0] }, langs: [] })),
    features: [{ tag: "kern", lookups: [0], params: null }], lookups: [{ type: PAIR, flag: 0, markSet: null, data }] }, GPOS_EXTENSION);
}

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
  const cut = known.get(".notdef"), rest = [...known.values()].filter((g) => g.name !== ".notdef");
  if (!rest.length) throw new Error("a source without glyphs");
  if (rest.length >= 0xffff) throw new Error("more glyphs than a font can hold");

  /** A glyph's own contours and those of its parts, in one. */
  const flat = (g: SourceGlyph, depth = 0): Drawn[] => {
    if (depth > DEEPEST) throw new Error(`${g.name} is made of itself`);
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
  all.forEach((g, i) => { for (const c of g.chars) if (c > 0 && c <= 0x10ffff && !cmap.has(c)) cmap.set(c, i); });
  if (!cmap.size) throw new Error("a source whose glyphs have no characters");
  const codes = [...cmap.keys()], bold = source.weight >= 700, italic = source.italicAngle !== 0;
  const ascent = Math.round(source.ascender), descent = Math.round(source.descender), gap = Math.round(source.lineGap);
  const simple = made.filter((m) => !m.parts), most = (of: readonly number[]) => of.reduce((a, b) => Math.max(a, b), 0);
  const tables = new Map<string, Uint8Array>([
    ["head", table(54, (w) => {
      w.setUint32(0, 0x00010000); w.setUint32(4, 0x00010000); w.setUint32(12, 0x5f0f3cf5); w.setUint16(16, 0b1011); w.setUint16(18, em);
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
    ["OS/2", table(96, (w) => {
      const wide = widths.filter((x) => x > 0), k = em / 1000, r = Math.round;
      w.setUint16(0, 4); w.setInt16(2, r(wide.reduce((s, x) => s + x, 0) / Math.max(1, wide.length))); w.setUint16(4, Math.max(1, Math.min(1000, r(source.weight)))); w.setUint16(6, 5);
      [650, 600, 0, 75, 650, 600, 0, 350, 50, 250].forEach((v, i) => w.setInt16(10 + i * 2, r(v * k)));
      w.setUint32(42, 1);
      for (let i = 0; i < 4; i++) w.setUint8(58 + i, "NONE".charCodeAt(i));
      w.setUint16(62, 0x80 | (bold || italic ? 0 : 0x40) | (bold ? 0x20 : 0) | (italic ? 1 : 0)); w.setUint16(64, Math.min(0xffff, codes.reduce((a, b) => Math.min(a, b)))); w.setUint16(66, Math.min(0xffff, most(codes)));
      w.setInt16(68, ascent); w.setInt16(70, descent); w.setInt16(72, gap); w.setUint16(74, Math.max(0, ascent, box[3])); w.setUint16(76, Math.max(0, -descent, -box[1]));
      w.setUint32(78, 1); w.setInt16(86, r(source.xHeight ?? boxes[cmap.get(0x78) ?? 0]?.[3] ?? 0)); w.setInt16(88, r(source.capHeight ?? boxes[cmap.get(0x48) ?? 0]?.[3] ?? 0));
      w.setUint16(92, 0x20); w.setUint16(94, 1);
    })],
    ["hmtx", table(n * 4, (w) => widths.forEach((x, i) => { w.setUint16(i * 4, x); w.setInt16(i * 4 + 2, boxes[i]?.[0] ?? 0); }))],
    ["loca", table((n + 1) * 4, (w) => starts.forEach((s, i) => w.setUint32(i * 4, s)))],
    ["glyf", glyf],
    ["cmap", writeCmap(null, cmap)],
  ]);
  const post = table(32, (w) => { w.setInt32(4, Math.round(source.italicAngle * 65536)); w.setInt16(8, Math.round(-em / 10)); w.setInt16(10, Math.round(em / 20)); });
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
