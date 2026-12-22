/**
 * An OTF with PostScript outlines (a CFF table) as a TrueType font, which every other part of Fontbend changes:
 * each glyph's charstring is run, its cubic curves become quadratic ones close to them, and the tables that hold
 * or count outlines are written anew. Names, spacing and features go over unchanged.
 */
import type { Point } from "./glyf";
import { CFF_STRINGS } from "./glyphNames";
import { readTables, view, writeFont } from "./sfnt";
import { cubicToQuads, type Contour, type Pt } from "./svg";
import { encodeSimple } from "./transform";

/** Tables that describe PostScript outlines, or a file that is no longer the same. */
const DROPPED = ["CFF ", "VORG", "DSIG", "hdmx", "VDMX", "LTSH"];
const TRUETYPE = Uint8Array.of(0, 1, 0, 0);
/** Subroutines may call others this deep, by the format's own limit. */
const DEEPEST = 10;

type Index = { readonly items: readonly Uint8Array[]; readonly end: number };

/** A CFF INDEX at `at`: its items, and where it ends. */
function readIndex(cff: Uint8Array, at: number): Index {
  const v = view(cff), count = v.getUint16(at);
  if (!count) return { items: [], end: at + 2 };
  const wide = v.getUint8(at + 2), start = at + 3 + (count + 1) * wide - 1;
  if (wide < 1 || wide > 4) throw new Error("CFF: an index with a bad offset size");
  const offset = (i: number) => { let n = 0; for (let b = 0; b < wide; b++) n = n * 256 + v.getUint8(at + 3 + i * wide + b); return start + n; };
  const items = Array.from({ length: count }, (_, i) => {
    const from = offset(i), to = offset(i + 1);
    if (from > to || to > cff.length) throw new Error("CFF: an index runs past the end");
    return cff.subarray(from, to);
  });
  return { items, end: offset(count) };
}

/** A dictionary's numbers by operator; two-byte operators are 1200 and up. */
function readDict(d: Uint8Array): Map<number, number[]> {
  const out = new Map<number, number[]>(), v = view(d);
  let held: number[] = [];
  for (let i = 0; i < d.length;) {
    const b = d[i++]!;
    if (b <= 21) { out.set(b === 12 ? 1200 + d[i++]! : b, held); held = []; }
    else if (b === 28) { held.push(v.getInt16(i)); i += 2; }
    else if (b === 29) { held.push(v.getInt32(i)); i += 4; }
    else if (b === 30) {
      let text = "";
      for (let done = false; !done && i < d.length;) {
        const pair = d[i++]!;
        for (const n of [pair >> 4, pair & 15]) {
          if (n === 15) { done = true; break; }
          text += n < 10 ? String(n) : n === 10 ? "." : n === 11 ? "E" : n === 12 ? "E-" : n === 14 ? "-" : "";
        }
      }
      held.push(Number(text));
    } else if (b >= 32 && b <= 246) held.push(b - 139);
    else if (b >= 247 && b <= 250) held.push((b - 247) * 256 + d[i++]! + 108);
    else if (b >= 251 && b <= 254) held.push(-(b - 251) * 256 - d[i++]! - 108);
  }
  return out;
}

type Cubic = { start: Pt; segs: ({ to: Pt } | { a: Pt; b: Pt; to: Pt })[] };
type Subrs = readonly Uint8Array[];

/** A subroutine's number is written this much smaller than it is. */
const bias = (subrs: Subrs) => (subrs.length < 1240 ? 107 : subrs.length < 33900 ? 1131 : 32768);

/** Runs a Type 2 charstring. `accent` gives the glyph of a code in Adobe's standard encoding, for old letters put together from two. */
function run(code: Uint8Array, global: Subrs, local: Subrs, accent: (code: number) => Uint8Array | null): Cubic[] {
  const contours: Cubic[] = [], stack: number[] = [];
  let x = 0, y = 0, hints = 0, open: Cubic | null = null, done = false, widthRead = false;
  const move = (dx: number, dy: number) => { x += dx; y += dy; open = { start: { x, y }, segs: [] }; contours.push(open); };
  const pen = (): Cubic => open ?? (() => { throw new Error("CFF: a line before a start"); })();
  const line = (dx: number, dy: number) => { x += dx; y += dy; pen().segs.push({ to: { x, y } }); };
  const curve = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const a = { x: x + ax, y: y + ay }, b = { x: a.x + bx, y: a.y + by };
    x = b.x + cx; y = b.y + cy;
    pen().segs.push({ a, b, to: { x, y } });
  };
  // A width may stand before the first command's own numbers; `takes` is how many those are.
  const args = (takes: number | "even"): number[] => {
    const all = stack.splice(0);
    const spare = !widthRead && (takes === "even" ? all.length % 2 === 1 : all.length > takes);
    widthRead = true;
    return spare ? all.slice(1) : all;
  };
  /** Curves that leave level and arrive upright, or the other way round, in turn. */
  const turning = (a: number[], level: boolean) => {
    for (let i = 0; i + 4 <= a.length; i += 4, level = !level) {
      const last = a.length - i === 5 ? a[i + 4]! : 0;
      if (level) curve(a[i]!, 0, a[i + 1]!, a[i + 2]!, last, a[i + 3]!);
      else curve(0, a[i]!, a[i + 1]!, a[i + 2]!, a[i + 3]!, last);
    }
  };
  const exec = (c: Uint8Array, depth: number): void => {
    if (depth > DEEPEST) throw new Error("CFF: subroutines call each other without end");
    const v = view(c);
    for (let i = 0; i < c.length && !done;) {
      const b = c[i++]!;
      if (b >= 32 || b === 28) {
        if (b === 28) { stack.push(v.getInt16(i)); i += 2; }
        else if (b <= 246) stack.push(b - 139);
        else if (b <= 250) stack.push((b - 247) * 256 + c[i++]! + 108);
        else if (b <= 254) stack.push(-(b - 251) * 256 - c[i++]! - 108);
        else { stack.push(v.getInt32(i) / 65536); i += 4; }
        continue;
      }
      switch (b) {
        case 1: case 3: case 18: case 23: hints += args("even").length >> 1; break;
        case 19: case 20: hints += args("even").length >> 1; i += (hints + 7) >> 3; break;
        case 21: { const a = args(2); move(a[0]!, a[1]!); break; }
        case 22: move(args(1)[0]!, 0); break;
        case 4: move(0, args(1)[0]!); break;
        case 5: { const a = stack.splice(0); for (let k = 0; k + 2 <= a.length; k += 2) line(a[k]!, a[k + 1]!); break; }
        case 6: case 7: stack.splice(0).forEach((n, k) => ((b === 6) === (k % 2 === 0) ? line(n, 0) : line(0, n))); break;
        case 8: case 24: {
          const a = stack.splice(0);
          let k = 0;
          for (; k + 6 <= a.length; k += 6) curve(a[k]!, a[k + 1]!, a[k + 2]!, a[k + 3]!, a[k + 4]!, a[k + 5]!);
          if (b === 24) line(a[k]!, a[k + 1]!);
          break;
        }
        case 25: {
          const a = stack.splice(0), k = a.length - 6;
          for (let j = 0; j + 2 <= k; j += 2) line(a[j]!, a[j + 1]!);
          curve(a[k]!, a[k + 1]!, a[k + 2]!, a[k + 3]!, a[k + 4]!, a[k + 5]!);
          break;
        }
        case 26: case 27: {
          const a = stack.splice(0);
          let aside = a.length % 4 ? a.shift()! : 0;
          for (let k = 0; k + 4 <= a.length; k += 4, aside = 0) {
            if (b === 26) curve(aside, a[k]!, a[k + 1]!, a[k + 2]!, 0, a[k + 3]!);
            else curve(a[k]!, aside, a[k + 1]!, a[k + 2]!, a[k + 3]!, 0);
          }
          break;
        }
        case 30: turning(stack.splice(0), false); break;
        case 31: turning(stack.splice(0), true); break;
        case 10: case 29: {
          const from = b === 10 ? local : global, sub = from[stack.pop()! + bias(from)];
          if (!sub) throw new Error("CFF: a subroutine is missing");
          exec(sub, depth + 1);
          break;
        }
        case 11: return;
        case 14: {
          const a = args(stack.length >= 4 ? 4 : 0);
          if (a.length >= 4) {
            const [dx, dy, base, mark] = a.slice(-4) as [number, number, number, number], b0 = accent(base), m0 = accent(mark);
            if (!b0 || !m0) throw new Error("CFF: a letter made from parts the font lacks");
            const at = (p: Pt) => ({ x: p.x + dx, y: p.y + dy });
            contours.push(...run(b0, global, local, () => null), ...run(m0, global, local, () => null).map((k): Cubic => ({
              start: at(k.start), segs: k.segs.map((s) => ("a" in s ? { a: at(s.a), b: at(s.b), to: at(s.to) } : { to: at(s.to) })),
            })));
          }
          done = true;
          return;
        }
        case 12: {
          const op = c[i++]!;
          if (op >= 34 && op <= 37) {
            const a = stack.splice(0) as [number, number, number, number, number, number, number, number, number, number, number];
            if (op === 34) { curve(a[0], 0, a[1], a[2], a[3], 0); curve(a[4], 0, a[5], -a[2], a[6], 0); }
            else if (op === 35) { curve(a[0], a[1], a[2], a[3], a[4], a[5]); curve(a[6], a[7], a[8], a[9], a[10], (a as readonly number[])[11]!); }
            else if (op === 36) { curve(a[0], a[1], a[2], a[3], a[4], 0); curve(a[5], 0, a[6], a[7], a[8], -(a[1] + a[3] + a[7])); }
            else {
              const dx = a[0] + a[2] + a[4] + a[6] + a[8], dy = a[1] + a[3] + a[5] + a[7] + a[9], level = Math.abs(dx) > Math.abs(dy);
              curve(a[0], a[1], a[2], a[3], a[4], a[5]);
              curve(a[6], a[7], a[8], a[9], level ? a[10] : -dx, level ? -dy : a[10]);
            }
            break;
          }
          const two = (f: (p: number, q: number) => number) => { const q = stack.pop()!, p = stack.pop()!; stack.push(f(p, q)); };
          if (op === 9) stack.push(Math.abs(stack.pop()!));
          else if (op === 10) two((p, q) => p + q);
          else if (op === 11) two((p, q) => p - q);
          else if (op === 12) two((p, q) => p / q);
          else if (op === 14) stack.push(-stack.pop()!);
          else if (op === 18) stack.pop();
          else if (op === 24) two((p, q) => p * q);
          else if (op === 27) stack.push(stack.at(-1)!);
          else if (op === 28) { const q = stack.pop()!, p = stack.pop()!; stack.push(q, p); }
          else throw new Error(`CFF: command 12 ${op}`);
          break;
        }
        default: throw new Error(`CFF: command ${b}`);
      }
    }
  };
  exec(code, 0);
  if (contours.some((c) => [c.start, ...c.segs.map((s) => s.to)].some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))) throw new Error("CFF: a point without a place");
  return contours;
}

/** Cubic contours as TrueType points: quadratics within `tolerance`, turned to run clockwise as TrueType's do. */
function points(contours: readonly Cubic[], scale: number, tolerance: number): { points: Point[]; ends: number[] } {
  const out: Point[] = [], ends: number[] = [], k = (p: Pt) => ({ x: p.x * scale, y: p.y * scale });
  for (const c of contours) {
    const segs: Contour["segs"] = [];
    let from = k(c.start);
    for (const s of c.segs) {
      const to = k(s.to);
      if ("a" in s) cubicToQuads(from, k(s.a), k(s.b), to, tolerance, segs);
      else segs.push({ kind: "L", to });
      from = to;
    }
    const ring: Point[] = [{ ...k(c.start), on: true }];
    for (const s of segs) { if (s.kind === "Q") ring.push({ ...s.c, on: false }); ring.push({ ...s.to, on: true }); }
    const whole = ring.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), on: p.on })).filter((p, i, all) => { const q = all[i - 1]; return !(q && p.on && q.on && p.x === q.x && p.y === q.y); });
    const first = whole[0]!, last = whole.at(-1)!;
    if (whole.length > 1 && last.on && last.x === first.x && last.y === first.y) whole.pop();
    if (whole.length < 3) continue;
    out.push(whole[0]!, ...whole.slice(1).reverse());
    ends.push(out.length - 1);
  }
  return { points: out, ends };
}

/** Each glyph's name number (or CID), by the charset at `at`; 0 is the format's own list, in order. */
function readCharset(cff: Uint8Array, at: number, count: number): number[] {
  if (at < 3) return Array.from({ length: count }, (_, g) => g);
  const v = view(cff), format = v.getUint8(at), out = [0];
  let p = at + 1;
  while (out.length < count) {
    const first = v.getUint16(p);
    p += 2;
    if (format === 0) { out.push(first); continue; }
    const more = format === 1 ? v.getUint8(p) : v.getUint16(p);
    p += format === 1 ? 1 : 2;
    for (let i = 0; i <= more && out.length < count; i++) out.push(first + i);
  }
  return out;
}

/** Which of a CID font's parts each glyph is drawn with. */
function readSelect(cff: Uint8Array, at: number, count: number): number[] {
  const v = view(cff);
  if (v.getUint8(at) === 0) return Array.from({ length: count }, (_, g) => v.getUint8(at + 1 + g));
  const out: number[] = [], ranges = v.getUint16(at + 1);
  for (let r = 0; r < ranges; r++) {
    const from = v.getUint16(at + 3 + r * 3), to = v.getUint16(at + 6 + r * 3);
    for (let g = from; g < Math.min(to, count); g++) out[g] = v.getUint8(at + 5 + r * 3);
  }
  return out;
}

/** The name number of a code from 161 in Adobe's standard encoding; the codes from 32 to 126 are 1 to 95. */
const HIGH = new Map([
  ...[161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 177, 178, 179, 180, 182, 183, 184, 185, 186, 187, 188, 189, 191, 193, 194, 195, 196, 197, 198, 199, 200,
    202, 203, 205, 206, 207, 208, 225, 227, 232, 233, 234, 235, 241, 245, 248, 249, 250, 251].map((code, i) => [code, 96 + i] as const),
]);

/** post with every glyph's name in it, or without names where the font has none to give. */
function writePost(old: Uint8Array | undefined, names: readonly string[] | null): Uint8Array {
  const head = new Uint8Array(32);
  if (old) head.set(old.subarray(0, 32));
  if (!names || names.length + 258 > 0xffff || names.some((n) => !n || n.length > 63)) { view(head).setUint32(0, 0x00030000); return head; }
  view(head).setUint32(0, 0x00020000);
  const out = new Uint8Array(34 + names.length * 2 + names.reduce((n, s) => n + 1 + s.length, 0)), w = view(out);
  out.set(head);
  w.setUint16(32, names.length);
  let at = 34 + names.length * 2;
  names.forEach((name, g) => {
    w.setUint16(34 + g * 2, 258 + g);
    out[at++] = name.length;
    for (const c of name) out[at++] = c.charCodeAt(0) & 0xff;
  });
  return out;
}

/** The font with its CFF outlines as TrueType ones. Throws when the outlines can't be read. */
export function cffToTrueType(font: Uint8Array): Uint8Array {
  const tables = readTables(font), cff = tables.get("CFF "), head = tables.get("head"), maxp = tables.get("maxp"), hhea = tables.get("hhea"), hmtx = tables.get("hmtx");
  if (!cff || !head || !maxp || !hhea || !hmtx) throw new Error("CFF: a table is missing");
  const v = view(cff), em = view(head).getUint16(18), count = view(maxp).getUint16(4);
  const tops = readIndex(cff, readIndex(cff, v.getUint8(2)).end), strings = readIndex(cff, tops.end), global = readIndex(cff, strings.end).items;
  const top = readDict(tops.items[0]!), glyphs = readIndex(cff, top.get(17)?.[0] ?? 0).items;
  if (glyphs.length !== count) throw new Error("CFF: the font counts its glyphs two ways");

  /** The subroutines and scale of a dictionary that has a Private one. */
  const part = (d: Map<number, number[]>) => {
    const [size, at] = (d.get(18) ?? [0, 0]) as [number, number], subrs = size ? readDict(cff.subarray(at, at + size)).get(19)?.[0] : undefined;
    return { local: subrs ? readIndex(cff, at + subrs).items : [], scale: d.get(1207)?.[0] };
  };
  const cid = top.has(1230), whole = part(top);
  const parts = cid ? readIndex(cff, top.get(1236)![0]!).items.map((d) => part(readDict(d))) : [whole], select = cid ? readSelect(cff, top.get(1237)![0]!, count) : null;
  const charset = readCharset(cff, top.get(15)?.[0] ?? 0, count);
  const accent = (code: number) => {
    const sid = code >= 32 && code <= 126 ? code - 31 : HIGH.get(code);
    return (sid !== undefined && !cid ? glyphs[charset.indexOf(sid)] : undefined) ?? null;
  };

  const drawn = glyphs.map((code, g) => {
    const p = parts[select ? select[g] ?? 0 : 0];
    if (!p) throw new Error("CFF: a glyph drawn with a part the font lacks");
    // A font may say how its units meet the em; most leave it out, and then they are the em's own.
    const said = [whole.scale, cid ? p.scale : undefined].filter((s) => s !== undefined), k = said.length ? said.reduce((a, b) => a * b, em) : 1;
    const scale = k < 0.01 || Math.abs(k - 1) < 1e-3 ? 1 : k;
    const glyph = points(run(code, global, p.local, accent), scale, em / 2000);
    if (glyph.points.some((q) => Math.abs(q.x) > 32767 || Math.abs(q.y) > 32767)) throw new Error("CFF: a point too far out");
    return { glyph, data: glyph.points.length ? encodeSimple(glyph, false) : new Uint8Array(0) };
  });

  const out = new Map(tables);
  for (const tag of DROPPED) out.delete(tag);
  const size = drawn.reduce((n, d) => n + d.data.length, 0), glyf = new Uint8Array(size), loca = new Uint8Array((count + 1) * 4), sides = hmtx.slice(), long = view(hhea).getUint16(34);
  let at = 0;
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  drawn.forEach(({ data }, g) => {
    glyf.set(data, at);
    at += data.length;
    view(loca).setUint32((g + 1) * 4, at);
    if (!data.length) return;
    const b = [2, 4, 6, 8].map((o) => view(data).getInt16(o));
    box.forEach((n, i) => { box[i] = i < 2 ? Math.min(n, b[i]!) : Math.max(n, b[i]!); });
    const side = g < long ? g * 4 + 2 : long * 4 + (g - long) * 2;
    if (side + 2 <= sides.length) view(sides).setInt16(side, b[0]!);
  });
  const newHead = head.slice(), limits = new Uint8Array(32);
  view(newHead).setInt16(50, 1);
  if (box[0] !== Infinity) box.forEach((n, i) => view(newHead).setInt16(36 + i * 2, n));
  // One zone more than none, as fonts without instructions say.
  [[4, count], [6, Math.max(...drawn.map((d) => d.glyph.points.length))], [8, Math.max(...drawn.map((d) => d.glyph.ends.length))], [14, 2]].forEach(([o, n]) => view(limits).setUint16(o!, n!));
  view(limits).setUint32(0, 0x00010000);
  const text = new TextDecoder("latin1"), names = cid ? null : charset.map((sid) => CFF_STRINGS[sid] ?? text.decode(strings.items[sid - CFF_STRINGS.length] ?? new Uint8Array(0)));
  out.set("glyf", glyf).set("loca", loca).set("hmtx", sides).set("head", newHead).set("maxp", limits).set("post", writePost(tables.get("post"), names));
  return writeFont(TRUETYPE, out);
}
