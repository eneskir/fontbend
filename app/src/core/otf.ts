/**
 * A made TTF as an OTF: the same font with its outlines in a CFF table, as cubic curves. Every
 * table but the outlines' own goes over unchanged, so names, spacing and features stay. A cubic
 * draws a TrueType curve exactly; its points are rounded to whole units, as font editors keep them.
 */
import { outline, segments, type Glyph } from "./glyf";
import { CFF_STRINGS, glyphNames } from "./glyphNames";
import { readNames } from "./names";
import { readTables, view, writeFont } from "./sfnt";

/** TrueType's outlines, instructions and what goes with them; a signature no longer fits the file. */
const TRUETYPE_ONLY = ["glyf", "loca", "cvt ", "cvar", "fpgm", "prep", "gasp", "hdmx", "VDMX", "LTSH", "DSIG"];
const OTTO = Uint8Array.of(0x4f, 0x54, 0x54, 0x4f);

const joined = (parts: readonly (Uint8Array | readonly number[])[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

/** A CFF INDEX: how many, where each one ends, then their bytes. */
function index(items: readonly Uint8Array[]): Uint8Array {
  if (!items.length) return Uint8Array.of(0, 0);
  const total = items.reduce((n, i) => n + i.length, 1);
  const wide = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4;
  const head = new Uint8Array(3 + (items.length + 1) * wide);
  head[0] = items.length >> 8; head[1] = items.length & 0xff; head[2] = wide;
  let end = 1;
  for (let i = 0; i <= items.length; i++) {
    for (let b = 0; b < wide; b++) head[3 + i * wide + b] = Math.floor(end / 256 ** (wide - 1 - b)) & 0xff;
    end += items[i]?.length ?? 0;
  }
  return joined([head, ...items]);
}

/** A whole number as both charstrings and dictionaries write it, up to 16 bits. */
function small(n: number): number[] {
  if (n >= -107 && n <= 107) return [n + 139];
  if (n >= 108 && n <= 1131) return [((n - 108) >> 8) + 247, (n - 108) & 0xff];
  if (n >= -1131 && n <= -108) return [((-n - 108) >> 8) + 251, (-n - 108) & 0xff];
  if (n < -32768 || n > 32767) throw new RangeError(`toOtf: ${n} does not fit a CFF number`);
  return [28, (n >> 8) & 0xff, n & 0xff];
}

/** A dictionary's whole number at a fixed 5 bytes, for places not known until all is laid out. */
const long = (n: number) => [29, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

/** A dictionary's decimal number, digit by digit. */
function real(n: number): number[] {
  if (Number.isInteger(n) && Math.abs(n) <= 32767) return small(n);
  const text = n.toString().toUpperCase().replace("E+", "E");
  const nibbles: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "E" && text[i + 1] === "-") { nibbles.push(0xc); i++; }
    else nibbles.push(c === "." ? 0xa : c === "E" ? 0xb : c === "-" ? 0xe : Number(c));
  }
  nibbles.push(0xf);
  if (nibbles.length % 2) nibbles.push(0xf);
  return [30, ...Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[i * 2]! << 4) | nibbles[i * 2 + 1]!)];
}

const LINE = 5, HLINE = 6, VLINE = 7, CURVE = 8, END = 14, MOVE = 21, HMOVE = 22, VMOVE = 4;
/** The most numbers a Type 2 charstring may hold before the command that uses them. */
const STACK = 48;

type Box = { x0: number; y0: number; x1: number; y1: number };

/** One glyph's drawing commands. PostScript outlines run the other way round, so each contour is reversed. */
function charstring(glyph: Glyph, width: number | null, box: Box): Uint8Array {
  const out: number[] = [];
  let lead = width === null ? [] : small(width);
  let x = 0, y = 0, waiting: number[] = [], op = 0;
  const flush = () => { if (waiting.length) { for (const n of waiting) out.push(...small(n)); out.push(op); waiting = []; } };
  const add = (next: number, args: number[]) => {
    if (next !== op || next === HLINE || next === VLINE || waiting.length + args.length > STACK) flush();
    op = next;
    waiting.push(...args);
  };
  const reach = (px: number, py: number) => { box.x0 = Math.min(box.x0, px); box.y0 = Math.min(box.y0, py); box.x1 = Math.max(box.x1, px); box.y1 = Math.max(box.y1, py); };
  for (const contour of segments(glyph)) {
    const r = Math.round, back = contour.map((s) => ({
      to: [r(s.x0), r(s.y0)] as const,
      c: s.cx === null || s.cy === null ? null : [r((s.x1 + 2 * s.cx) / 3), r((s.y1 + 2 * s.cy) / 3), r((s.x0 + 2 * s.cx) / 3), r((s.y0 + 2 * s.cy) / 3)] as const,
    })).reverse();
    const [sx, sy] = back.at(-1)!.to;
    flush();
    const dx = sx - x, dy = sy - y;
    out.push(...lead, ...(dy === 0 ? [...small(dx), HMOVE] : dx === 0 ? [...small(dy), VMOVE] : [...small(dx), ...small(dy), MOVE]));
    lead = [];
    [x, y] = [sx, sy];
    reach(x, y);
    back.forEach(({ to: [tx, ty], c }, i) => {
      if (c) {
        if (c[0] === x && c[1] === y && c[2] === tx && c[3] === ty && tx === x && ty === y) return;
        add(CURVE, [c[0] - x, c[1] - y, c[2] - c[0], c[3] - c[1], tx - c[2], ty - c[3]]);
        reach(c[0], c[1]); reach(c[2], c[3]);
      } else {
        // A contour closes itself, so its last line is left to that.
        if ((tx === x && ty === y) || i === back.length - 1) return;
        if (ty === y) add(HLINE, [tx - x]); else if (tx === x) add(VLINE, [ty - y]); else add(LINE, [tx - x, ty - y]);
      }
      [x, y] = [tx, ty];
      reach(x, y);
    });
    // The next contour's start is measured from the last point drawn.
  }
  flush();
  out.push(...lead, END);
  return Uint8Array.from(out);
}

/** The advance width of every glyph. */
export function advances(tables: ReadonlyMap<string, Uint8Array>): number[] {
  const count = view(tables.get("maxp")!).getUint16(4), long = view(tables.get("hhea")!).getUint16(34), hmtx = view(tables.get("hmtx")!);
  return Array.from({ length: count }, (_, g) => hmtx.getUint16(Math.min(g, long - 1) * 4));
}

/** The font's own text for a name number, in English; empty when it has none. */
export function nameText(tables: ReadonlyMap<string, Uint8Array>, id: number): string {
  const all = readNames(tables.get("name")!).filter((n) => n.id === id);
  return (all.find((n) => n.platform === 3 && n.language === 0x409) ?? all[0])?.text ?? "";
}

export function toOtf(ttf: Uint8Array): Uint8Array {
  const tables = readTables(ttf);
  if (tables.has("fvar")) throw new Error("toOtf: a font that still has sliders");
  const names = glyphNames(tables), widths = advances(tables);
  const em = view(tables.get("head")!).getUint16(18), post = view(tables.get("post")!);

  // The width most glyphs share is said once.
  const uses = new Map<number, number>();
  for (const w of widths) uses.set(w, (uses.get(w) ?? 0) + 1);
  const common = [...uses].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const drawings = names.map((name, g) => {
    const glyph = outline(tables, g);
    if (!glyph) throw new Error(`toOtf: the outline of ${name} can't be read`);
    return charstring(glyph, widths[g] === common ? null : widths[g]!, box);
  });
  const bbox = box.x0 > box.x1 ? [0, 0, 0, 0] : [box.x0, box.y0, box.x1, box.y1];

  const strings: string[] = [], numbers = new Map(CFF_STRINGS.map((s, i) => [s, i]));
  const sid = (s: string) => {
    let n = numbers.get(s);
    if (n === undefined) { n = CFF_STRINGS.length + strings.length; strings.push(s); numbers.set(s, n); }
    return n;
  };
  const ascii = (s: string) => new TextEncoder().encode(s.replace(/©/g, "(c)").normalize("NFKD").replace(/[^\x20-\x7e]/g, ""));
  const text = (s: string) => sid(new TextDecoder().decode(ascii(s)));
  const charset = Uint8Array.from([0, ...names.slice(1).flatMap((n) => { const s = sid(n); return [s >> 8, s & 0xff]; })]);
  const fixed = [
    ...(nameText(tables, 0) ? [...small(text(nameText(tables, 0))), 1] : []),
    ...small(text(nameText(tables, 4))), 2,
    ...small(text(nameText(tables, 16) || nameText(tables, 1))), 3,
    ...(post.getUint32(12) ? [...small(1), 12, 1] : []),
    ...real(post.getInt32(4) / 65536), 12, 2,
    ...small(post.getInt16(8)), 12, 3,
    ...small(post.getInt16(10)), 12, 4,
    ...(em === 1000 ? [] : [...real(1 / em), ...small(0), ...small(0), ...real(1 / em), ...small(0), ...small(0), 12, 7]),
    ...bbox.flatMap(small), 5,
  ];
  const priv = Uint8Array.from([...small(common), 20]);
  const top = (charsetAt: number, drawingsAt: number, privateAt: number) =>
    index([Uint8Array.from([...fixed, ...long(charsetAt), 15, ...long(drawingsAt), 17, ...long(priv.length), ...long(privateAt), 18])]);
  const before = [Uint8Array.of(1, 0, 4, 4), index([ascii(nameText(tables, 6))])];
  const after = [index(strings.map(ascii)), index([])];
  const charstrings = index(drawings);
  const start = [...before, top(0, 0, 0), ...after].reduce((n, p) => n + p.length, 0);
  const cff = joined([...before, top(start, start + charset.length, start + charset.length + charstrings.length), ...after, charset, charstrings, priv]);

  const out = new Map(tables);
  for (const tag of TRUETYPE_ONLY) out.delete(tag);
  out.set("CFF ", cff);
  out.set("maxp", Uint8Array.of(0, 0, 0x50, 0, names.length >> 8, names.length & 0xff));
  const head = tables.get("head")!.slice();
  bbox.forEach((n, i) => view(head).setInt16(36 + i * 2, n));
  view(head).setInt16(50, 0);
  out.set("head", head);
  // The glyphs' names are in the CFF table now.
  const lean = tables.get("post")!.slice(0, 32);
  view(lean).setUint32(0, 0x00030000);
  out.set("post", lean);
  return writeFont(OTTO, out);
}
