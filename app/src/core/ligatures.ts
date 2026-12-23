/**
 * Letters that join into one drawing, such as fi: how a font's own ligatures join glyphs, and the rules that put the
 * user's own in. A drawing of several characters (core/draw) is one glyph without a code point; `liga`, which every
 * program applies by itself, puts it in the place of the letters it is made of.
 */
import { addLookup, coverage, EMPTY, featureAlternates, readGsub, singleTarget, readLigatures, writeGsub, writeLigatures, type Gsub } from "./gsub";
import { view } from "./sfnt";

/** The most letters one drawing may join. */
export const JOINED_MAX = 4;
const PART = /^[^\p{Z}\p{C}]{2,4}$/u;

/** Whether a drawing's key stands for letters that join, two to four of them. */
export const joins = (key: string): boolean => PART.test(key);

/** A drawing's characters as code points (hex), "66-69" for fi, and back; "" for anything else. */
export const keyText = (key: string): string => [...key].map((c) => c.codePointAt(0)!.toString(16)).join("-");
export function readKey(text: string): string {
  if (!/^[0-9a-f]{1,6}(?:-[0-9a-f]{1,6}){0,3}$/.test(text)) return "";
  const codes = text.split("-").map((h) => parseInt(h, 16));
  return codes.every((c) => c <= 0x10ffff) ? String.fromCodePoint(...codes) : "";
}

const SINGLE = 1, LIGATURE = 4, APPLIED = ["liga", "clig", "rlig"];

/** What the font's own ligatures make of `glyphs`: one glyph where it joins them all. */
export function joined(g: Gsub, glyphs: readonly number[]): readonly number[] {
  const v = view(g.bytes), out = [...glyphs];
  const lookups = [...new Set(g.features.filter((f) => APPLIED.includes(f.tag)).flatMap((f) => f.lookups))].sort((a, b) => a - b).flatMap((i) => g.lookups[i] ?? []);
  for (const l of lookups) {
    if (l.type !== LIGATURE || !("at" in l)) continue;
    const rules = l.at.flatMap((at) => readLigatures(v, at));
    for (let i = 0; i < out.length; i++) {
      const rule = rules.find((r) => r.parts.every((part, n) => out[i + n] === part));
      if (rule) out.splice(i, rule.parts.length, rule.glyph);
    }
  }
  return out;
}

/** The glyphs the font puts in a glyph's place at some axis values (an s for large sizes), before any other rule runs. */
function swapped(g: Gsub): ReadonlyMap<number, readonly number[]> {
  const v = view(g.bytes), out = new Map<number, number[]>();
  for (const i of new Set(featureAlternates(v, g.variations).flatMap((a) => a.lookups))) {
    const l = g.lookups[i];
    if (l?.type !== SINGLE || !("at" in l)) continue;
    for (const at of l.at) coverage(v, at + v.getUint16(at + 2)).forEach((gid, k) => out.set(gid, [...(out.get(gid) ?? []), singleTarget(v, at, gid, k)]));
  }
  return out;
}

/** GSUB with a rule for each of `rules`: the glyphs that join, and the one drawn for them. `gsub`: the font's own, if any. */
export function withJoins(gsub: Uint8Array | undefined, rules: readonly (readonly [parts: readonly number[], glyph: number])[]): Uint8Array {
  const g = gsub ? readGsub(gsub) : EMPTY, others = swapped(g);
  const ways = ([parts, glyph]: (typeof rules)[number]) => parts.reduce<number[][]>((all, p) => all.flatMap((way) => [p, ...(others.get(p) ?? [])].map((q) => [...way, q])), [[]]).map((way) => ({ glyph, parts: way }));
  // The longest first, so ffi is not taken for ff and an i.
  const data = [writeLigatures(rules.flatMap(ways).sort((a, b) => b.parts.length - a.parts.length))];
  // Before the font's own rules, which may join the letters themselves or change one; after the small capitals, which keep theirs apart.
  const caps = g.features.filter((f) => f.tag === "smcp" || f.tag === "c2sc").flatMap((f) => f.lookups);
  return writeGsub(addLookup(g, "liga", { type: LIGATURE, flag: 0, markSet: null, data }, Math.max(-1, ...caps) + 1));
}
