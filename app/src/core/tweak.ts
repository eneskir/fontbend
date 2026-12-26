/**
 * Changes to single letters: size, width, a move up or down, and the space on each side. Lengths are in
 * thousandths of an em, as letter spacing is, so a change means the same in any font. The letter's
 * outline, its variations and its advance all change together, so it still moves with every axis.
 * Composites that use the glyph (á on a) follow it, their marks where they were.
 */
import { glyphMap } from "./cmap";
import { flatten } from "./flatten";
import type { Glyph } from "./glyf";
import { widenGvar, type Written } from "./gvar";
import { MIXABLE } from "./mixing";
import { advanceOffset, writeGlyphs } from "./newaxes";
import { readTables, view, writeFont } from "./sfnt";
import { encodeSimple } from "./transform";

/** Size and width in percent; up, left and right in thousandths of an em. */
export type Tweak = { readonly size: number; readonly width: number; readonly up: number; readonly left: number; readonly right: number };
/** Character → its change; a letter left out is as the font draws it. */
export type Tweaks = Readonly<Record<string, Tweak>>;

export const NO_TWEAK: Tweak = { size: 100, width: 100, up: 0, left: 0, right: 0 };
export const TWEAK_RANGE: Readonly<Record<keyof Tweak, { min: number; max: number }>> = {
  size: { min: 50, max: 200 }, width: { min: 50, max: 200 }, up: { min: -500, max: 500 }, left: { min: -300, max: 300 }, right: { min: -300, max: 300 },
};
const KEYS = ["size", "width", "up", "left", "right"] as const;
const WHOLE = /^-?\d+$/;

export const isPlain = (t: Tweak): boolean => KEYS.every((k) => t[k] === NO_TWEAK[k]);

const byCode = (a: string, b: string) => a.codePointAt(0)! - b.codePointAt(0)!;

/** The characters that can be changed: any that leaves ink. */
export const TWEAKABLE = /^[\p{L}\p{N}\p{P}\p{S}]$/u;
/** A sign is written as its code, as "." and "," part the changes. */
const nameOf = (c: string) => (MIXABLE.test(c) ? c : `0x${c.codePointAt(0)!.toString(16)}`);
const charOf = (name: string) => { const code = /^0x([0-9a-f]{2,5})$/.exec(name); return code ? String.fromCodePoint(parseInt(code[1]!, 16)) : MIXABLE.test(name) ? name : ""; };

/** "a.110.100.0.-20.20,R.100.90.0.0.0": each changed character with its five numbers, in code order; "" for none. */
export const tweakText = (tweaks: Tweaks): string =>
  Object.keys(tweaks).sort(byCode).map((c) => [nameOf(c), ...KEYS.map((k) => tweaks[c]![k])].join(".")).join(",");

/** The changes in `text`, or null when any part is not a character with five whole numbers in range, or a letter comes twice. */
export function readTweaks(text: string): Tweaks | null {
  if (text === "") return {};
  const out: Record<string, Tweak> = {};
  for (const part of text.split(",")) {
    const [name, ...nums] = part.split("."), c = charOf(name!);
    if (!TWEAKABLE.test(c) || c in out || nums.length !== KEYS.length || !nums.every((n) => WHOLE.test(n))) return null;
    const t = Object.fromEntries(KEYS.map((k, i) => [k, Number(nums[i])])) as Tweak;
    if (KEYS.some((k) => t[k] < TWEAK_RANGE[k].min || t[k] > TWEAK_RANGE[k].max) || isPlain(t)) return null;
    out[c] = t;
  }
  return out;
}

/** `font` with each tweaked letter redrawn; the same bytes when nothing changes. */
export function tweakLetters(font: Uint8Array, tweaks: Tweaks): Uint8Array {
  const chars = Object.keys(tweaks);
  if (!chars.length) return font;
  const tables = readTables(font);
  const need = (tag: string) => tables.get(tag) ?? (() => { throw new Error(`tweakLetters: no ${tag} table`); })();
  const gvar = need("gvar"), hhea = need("hhea"), hmtx = need("hmtx");
  const em = view(need("head")).getUint16(18), map = glyphMap(need("cmap"));
  const replaced = new Map<number, { data: Uint8Array; lsb: number }>(), tuples = new Map<number, Written[]>(), advances = new Map<number, number>();
  for (const c of chars) {
    const t = tweaks[c]!, g = map.get(c.codePointAt(0)!);
    if (g === undefined || replaced.has(g)) continue;
    const f = flatten(tables, gvar, g);
    if (!f) continue;
    const sy = t.size / 100, sx = sy * (t.width / 100), up = (t.up * em) / 1000, left = (t.left * em) / 1000, right = (t.right * em) / 1000;
    const n = f.glyph.points.length;
    const glyph: Glyph = { points: f.glyph.points.map((p) => ({ x: Math.round(p.x * sx + left), y: Math.round(p.y * sy + up), on: p.on })), ends: f.glyph.ends };
    // Scaled about the origin with the points, the phantoms keep the letter's place in its advance at every axis value.
    tuples.set(g, f.tuples.map((u) => ({ peak: u.peak, start: u.start, end: u.end, points: null, dx: u.dx.map((d, i) => (i < n + 2 ? Math.round(d * sx) : 0)), dy: u.dy.map((d, i) => (i < n ? Math.round(d * sy) : 0)) })));
    const data = encodeSimple(glyph, true);
    replaced.set(g, { data, lsb: n ? view(data).getInt16(2) : 0 });
    advances.set(g, Math.max(0, Math.round(view(hmtx).getUint16(advanceOffset(hhea, g)) * sx + left + right)));
  }
  if (!replaced.size) return font;
  const out = new Map(tables);
  writeGlyphs(tables, out, replaced);
  const metricsOut = out.get("hmtx")!;
  for (const [g, adv] of advances) view(metricsOut).setUint16(advanceOffset(hhea, g), adv);
  out.set("gvar", widenGvar(gvar, 0, new Map(), tuples));
  // HVAR holds the old advances' variations.
  for (const tag of ["HVAR", "VVAR"]) out.delete(tag);
  return writeFont(font, out);
}
