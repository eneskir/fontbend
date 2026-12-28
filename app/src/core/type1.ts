/**
 * An old PostScript Type 1 font (.pfb or .pfa), which programs stopped opening, read into a font source (core/source).
 * Its spacing pairs sit in a file of their own beside it, an .afm or a .pfm.
 */
import type { Drawn } from "./curves";
import { charsOfName, STANDARD } from "./psNames";
import type { SourceFont, SourceGlyph, SourcePart } from "./source";
import type { Pt } from "./svg";

/** Each byte as the character of its number, so that text and binary keep the same places. */
const latin = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };

/** Whether a file is a Type 1 font: in blocks as Windows kept it, or as plain PostScript. */
export const isType1 = (b: Uint8Array): boolean => /^%!(PS-AdobeFont|FontType1)/.test(latin(b.subarray(b[0] === 0x80 && b[1] === 1 ? 6 : 0, 40)));

/** The file without its block marks. */
function unblocked(b: Uint8Array): Uint8Array {
  if (b[0] !== 0x80) return b;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), parts: Uint8Array[] = [];
  for (let at = 0; at + 6 <= b.length && b[at] === 0x80 && b[at + 1] !== 3;) {
    const size = v.getUint32(at + 2, true);
    if (at + 6 + size > b.length) throw new Error("a Type 1 font cut short");
    parts.push(b.subarray(at + 6, at + 6 + size));
    at += 6 + size;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Type 1's cipher undone; the first `skip` bytes are noise. */
function deciphered(b: Uint8Array, key: number, skip: number): Uint8Array {
  const out = new Uint8Array(b.length);
  let r = key;
  for (let i = 0; i < b.length; i++) { out[i] = b[i]! ^ (r >> 8); r = ((b[i]! + r) * 52845 + 22719) & 0xffff; }
  return out.subarray(skip);
}

function fromHex(b: Uint8Array): Uint8Array {
  const digits = latin(b).replace(/[^0-9a-f]/gi, ""), out = new Uint8Array(digits.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** A PostScript string's text. */
const unquoted = (s: string) => s.replace(/\\([0-7]{1,3}|[\s\S])/g, (_, c: string) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8) & 255) : ({ n: "\n", r: "\r", t: "\t" })[c] ?? c)).trim();

type Drawing = { readonly width: number; readonly contours: Drawn[]; readonly parts: SourcePart[] };

/** A glyph's program run: its contours, or the two glyphs an accented letter is made of. */
function drawing(program: Uint8Array, subrs: ReadonlyMap<number, Uint8Array>): Drawing {
  const contours: Drawn[] = [], parts: SourcePart[] = [], stack: number[] = [], handed: number[] = [];
  let at: Pt = { x: 0, y: 0 }, open: { start: Pt; segs: Drawn["segs"][number][] } | null = null, width = 0, side = 0, bend: Pt[] | null = null, steps = 0, over = false;
  const close = () => { if (open?.segs.length) contours.push(open); open = null; };
  const by = (dx: number, dy: number): Pt => (at = { x: at.x + dx, y: at.y + dy });
  const pen = () => (open ??= { start: at, segs: [] });
  const move = (dx: number, dy: number) => { if (bend) { bend.push(by(dx, dy)); return; } close(); by(dx, dy); };
  const line = (dx: number, dy: number) => { const o = pen(); o.segs.push({ to: by(dx, dy) }); };
  const curve = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => { const o = pen(); o.segs.push({ a: by(x1, y1), b: by(x2, y2), to: by(x3, y3) }); };
  const arg = (i: number) => { const v = stack[i]; if (v === undefined) throw new Error("a glyph's program lacks a number"); return v; };

  const run = (code: Uint8Array, depth: number): void => {
    if (depth > 10) throw new Error("a glyph's program calls itself");
    for (let i = 0; i < code.length && !over;) {
      if (++steps > 200000) throw new Error("a glyph's program does not end");
      const b = code[i++]!;
      if (b >= 32) {
        if (b <= 246) stack.push(b - 139);
        else if (b <= 250) stack.push((b - 247) * 256 + (code[i++] ?? 0) + 108);
        else if (b <= 254) stack.push(-(b - 251) * 256 - (code[i++] ?? 0) - 108);
        else { stack.push(((code[i] ?? 0) << 24) | ((code[i + 1] ?? 0) << 16) | ((code[i + 2] ?? 0) << 8) | (code[i + 3] ?? 0)); i += 4; }
        continue;
      }
      // Calls, division and what a call hands back work on the top of the stack; every other command empties it.
      if (b === 10) { const n = stack.pop(), sub = n === undefined ? undefined : subrs.get(n); if (!sub) throw new Error(`no subroutine ${n}`); run(sub, depth + 1); continue; }
      if (b === 11) return;
      const op = b === 12 ? 32 + (code[i++] ?? 0) : b;
      if (op === 32 + 12) { const d = stack.pop(), n = stack.pop(); if (!d || n === undefined) throw new Error("a glyph's program divides by nothing"); stack.push(n / d); continue; }
      if (op === 32 + 17) { stack.push(handed.pop() ?? 0); continue; }
      if (op === 32 + 16) {
        const which = stack.pop(), n = stack.pop() ?? 0, args = stack.splice(Math.max(0, stack.length - n));
        if (which === 1) { pen(); bend = []; }
        else if (which === 0 && bend) {
          // A shallow bend: seven places, the first only a guide, for two curves in a row.
          const p: Pt[] = bend;
          bend = null;
          if (p.length !== 7) throw new Error("a bend without its seven places");
          const o = pen();
          o.segs.push({ a: p[1]!, b: p[2]!, to: p[3]! }, { a: p[4]!, b: p[5]!, to: p[6]! });
          handed.push(at.y, at.x);
        } else if (which !== undefined && which >= 14 && which <= 18) throw new Error("a multiple master font");
        else if (which !== 2) handed.push(...args.reverse());
        continue;
      }
      switch (op) {
        case 4: move(0, arg(0)); break;
        case 5: line(arg(0), arg(1)); break;
        case 6: line(arg(0), 0); break;
        case 7: line(0, arg(0)); break;
        case 8: curve(arg(0), arg(1), arg(2), arg(3), arg(4), arg(5)); break;
        case 9: close(); break;
        case 13: side = arg(0); width = arg(1); at = { x: side, y: 0 }; break;
        case 14: over = true; break;
        case 21: move(arg(0), arg(1)); break;
        case 22: move(arg(0), 0); break;
        case 30: curve(0, arg(0), arg(1), arg(2), arg(3), 0); break;
        case 31: curve(arg(0), 0, arg(1), arg(2), 0, arg(3)); break;
        case 32 + 7: side = arg(0); width = arg(2); at = { x: side, y: arg(1) }; break;
        case 32 + 6: {
          const base = STANDARD[arg(3)], accent = STANDARD[arg(4)];
          if (!base || !accent) throw new Error("an accented letter of unknown parts");
          parts.push({ base, m: [1, 0, 0, 1, 0, 0] }, { base: accent, m: [1, 0, 0, 1, side + arg(1) - arg(0), arg(2)] });
          over = true;
          break;
        }
        default: break; // Hints, and the place a bend ends at, which `at` already is.
      }
      stack.length = 0;
    }
  };
  run(program, 0);
  close();
  return { width, contours, parts };
}

const WEIGHTS: readonly (readonly [RegExp, number])[] = [[/thin|hairline/i, 100], [/(extra|ultra)[\s-]?light/i, 200], [/light/i, 300], [/(semi|demi)([\s-]?bold)?/i, 600], [/(extra|ultra)[\s-]?bold/i, 800], [/black|heavy|ultra/i, 900], [/bold/i, 700], [/medium/i, 500]];

/** What an .afm or a .pfm file says of the spacing between pairs, by glyph name. */
export type Metrics = { readonly pairs: readonly (readonly [string, string, number])[]; readonly ascender: number | null; readonly descender: number | null };

/** The characters 128 to 159 of a Windows font, by glyph name. */
const WINDOWS = "Euro . quotesinglbase florin quotedblbase ellipsis dagger daggerdbl circumflex perthousand Scaron guilsinglleft OE . Zcaron . . quoteleft quoteright quotedblleft quotedblright bullet endash emdash tilde trademark scaron guilsinglright oe . zcaron Ydieresis".split(" ");
/** A Windows font's glyph name for a character; past 159 by its code, which finds the glyph just as well. */
const windowsName = (c: number): string => {
  if (c >= 160) return `uni${c.toString(16).toUpperCase().padStart(4, "0")}`;
  if (c >= 128) return WINDOWS[c - 128]!;
  return (c === 39 ? "quotesingle" : c === 96 ? "grave" : STANDARD[c]) ?? ".";
};
/** Where a .pfm file's header keeps the place of its pairs. */
const PFM_PAIRS = 131;

export function readMetrics(b: Uint8Array): Metrics {
  const text = latin(b);
  if (/^\s*StartFontMetrics/.test(text)) {
    const num = (key: string) => { const m = text.match(new RegExp(`^${key}\\s+(-?[\\d.]+)`, "m")); return m ? Number(m[1]) : null; };
    return { pairs: [...text.matchAll(/^[ \t]*KPX?\s+(\S+)\s+(\S+)\s+(-?[\d.]+)/gm)].map((m) => [m[1]!, m[2]!, Number(m[3])]), ascender: num("Ascender"), descender: num("Descender") };
  }
  const none: Metrics = { pairs: [], ascender: null, descender: null }, v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < PFM_PAIRS + 4 || v.getUint16(0, true) !== 0x100) return none;
  const at = v.getUint32(PFM_PAIRS, true);
  if (!at || at + 2 > b.length) return none;
  const count = Math.min(v.getUint16(at, true), Math.floor((b.length - at - 2) / 4));
  return { ...none, pairs: Array.from({ length: count }, (_, i) => [windowsName(b[at + 2 + i * 4]!), windowsName(b[at + 3 + i * 4]!), v.getInt16(at + 4 + i * 4, true)] as const) };
}

/** The font in a .pfb or .pfa file. Throws where it is none, or one of several masters. */
export function readType1(input: Uint8Array, metrics: Metrics | null = null): SourceFont {
  const file = unblocked(input), text = latin(file), locked = text.search(/\beexec\b/);
  if (locked < 0) throw new Error("a Type 1 font without its drawings");
  const head = text.slice(0, locked);
  if (/\/(WeightVector|BlendDesignPositions)\b/.test(head)) throw new Error("a multiple master font");
  let from = locked + 5;
  while (from < file.length && /\s/.test(text[from]!)) from++;
  const body = file.subarray(from), inside = deciphered(/^[0-9a-f\s]{8}/i.test(text.slice(from, from + 8)) ? fromHex(body) : body, 55665, 4), code = latin(inside);
  const noise = Number(code.match(/\/lenIV\s+(-?\d+)/)?.[1] ?? 4);
  const program = (at: number, size: number) => {
    if (at + size > inside.length) throw new Error("a Type 1 font cut short");
    const raw = inside.subarray(at, at + size);
    return noise < 0 ? raw : deciphered(raw, 4330, noise);
  };

  // Each program's length stands before it, so its bytes are stepped over and never read as text.
  const start = code.search(/\/CharStrings\b/), first = code.search(/\/Subrs\b/);
  if (start < 0) throw new Error("a Type 1 font without its drawings");
  const subrs = new Map<number, Uint8Array>(), sub = /\s*dup\s+(\d+)\s+(\d+)\s+\S+ /y, glyph = /\/(\S+)\s+(\d+)\s+\S+ /y;
  if (first >= 0) {
    sub.lastIndex = first + (code.slice(first, first + 60).match(/^\/Subrs\s+\d+\s+array/)?.[0].length ?? 6);
    for (let m = sub.exec(code); m; m = sub.exec(code)) {
      const end = sub.lastIndex + Number(m[2]);
      subrs.set(Number(m[1]), program(sub.lastIndex, Number(m[2])));
      sub.lastIndex = end + (code.slice(end, end + 40).match(/^\s*(noaccess\s+put|readonly\s+put|\S+)/)?.[0].length ?? 0);
    }
  }
  const programs = new Map<string, Uint8Array>();
  for (let at = code.indexOf("/", start + 12); at >= 0;) {
    glyph.lastIndex = at;
    const m = glyph.exec(code);
    if (!m) break;
    const end = glyph.lastIndex + Number(m[2]);
    if (!programs.has(m[1]!)) programs.set(m[1]!, program(glyph.lastIndex, Number(m[2])));
    const after = code.slice(end, end + 60), next = after.indexOf("/"), stop = after.search(/\bend\b/);
    if (next < 0 || (stop >= 0 && stop < next)) break;
    at = end + next;
  }
  if (!programs.size) throw new Error("a Type 1 font without glyphs");

  const string = (key: string) => { const m = head.match(new RegExp(`/${key}\\s*\\(((?:[^()\\\\]|\\\\[\\s\\S]|\\([^()]*\\))*)\\)`)); return m ? unquoted(m[1]!) : ""; };
  const numbers = (key: string) => head.match(new RegExp(`/${key}\\s*[[{]([^\\]}]*)[\\]}]`))?.[1]?.trim().split(/\s+/).map(Number).filter(Number.isFinite) ?? [];
  const [a = 0.001, b = 0, c = 0, d = 0.001] = numbers("FontMatrix"), em = Math.round(1 / (d || 0.001)), bent = b !== 0 || c !== 0 || Math.abs(a - d) > 1e-7;
  if (!(em >= 16 && em <= 16384)) throw new Error(`an em of ${em} units`);
  const fine = (v: number) => Math.round(v * 1000) / 1000, place = (p: Pt): Pt => (bent ? { x: fine((a * p.x + c * p.y) * em), y: fine((b * p.x + d * p.y) * em) } : p);
  const shaped = (o: Drawn): Drawn => (bent ? { start: place(o.start), segs: o.segs.map((s) => ("a" in s ? { a: place(s.a), b: place(s.b), to: place(s.to) } : { to: place(s.to) })) } : o);

  const keys = new Map([...head.matchAll(/\bdup\s+(8#[0-7]+|\d+)\s*\/(\S+)\s+put\b/g)].map((m) => [m[2]!, m[1]!.startsWith("8#") ? parseInt(m[1]!.slice(2), 8) : Number(m[1])]));
  const known = [...programs].map(([name, p]) => ({ name, chars: charsOfName(name), ...drawing(p, subrs) })), taken = new Set(known.flatMap((g) => g.chars));
  const glyphs = known.map(({ name, chars, width, contours, parts }): SourceGlyph => {
    // A font of pictures has names of its own: each goes to the key it sat on.
    const key = keys.get(name) ?? 0, typed = chars.length || key <= 32 || (key >= 127 && key <= 160) || taken.has(key) ? chars : [key];
    for (const n of typed) taken.add(n);
    return { name, chars: typed, width: bent ? fine(width * a * em) : width, contours: contours.map(shaped), parts: parts.map((p) => { const { x, y } = place({ x: p.m[4], y: p.m[5] }); return { ...p, m: [1, 0, 0, 1, x, y] }; }) };
  });

  const box = numbers("FontBBox"), full = string("FullName"), family = string("FamilyName") || full || (head.match(/\/FontName\s*\/(\S+)/)?.[1] ?? ""), weight = string("Weight");
  const rest = (full.startsWith(family) ? full.slice(family.length) : "").replace(/^[\s-]+/, ""), named = rest || weight || "Regular", heavy = [rest, weight].flatMap((s) => WEIGHTS.find(([like]) => like.test(s))?.[1] ?? []);
  const top = box[3] && box[3] > 0.5 * em && box[3] < 1.5 * em ? box[3] : 0.8 * em, bottom = box[1] && box[1] < 0 && box[1] > -0.8 * em ? box[1] : -0.2 * em;
  // The two files may name a glyph differently, so one that is missing is looked for by its character.
  const byChar = new Map(glyphs.flatMap((g) => g.chars.map((n) => [n, g.name] as const))), called = (name: string) => (programs.has(name) ? name : byChar.get(charsOfName(name)[0] ?? -1));
  const pairs = new Map((metrics?.pairs ?? []).flatMap(([x, y, room]) => { const l = called(x), r = called(y); return l && r && room ? [[`${l} ${r}`, [l, r, room] as [string, string, number]] as const] : []; }));
  return {
    family, style: /^(roman|normal|book|regular)$/i.test(named) ? "Regular" : named.replace(/\boblique\b/i, "Italic"), em,
    ascender: Math.max(top, metrics?.ascender ?? 0), descender: Math.min(bottom, metrics?.descender ?? 0), lineGap: 0, xHeight: null, capHeight: null,
    weight: heavy[0] ?? 400, italicAngle: Number(head.match(/\/ItalicAngle\s+(-?[\d.]+)/)?.[1] ?? 0), version: string("version").match(/\d+(\.\d+)?/)?.[0] ?? "1.000",
    names: new Map([[0, string("Notice") || string("Copyright")]]), glyphs, kerning: { first: new Map(), second: new Map(), pairs: [...pairs.values()] },
  };
}
