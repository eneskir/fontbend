/** Kerning tables no catalog font has and fonts of the library do: written here by hand, on Inter's letters. */
import { describe, expect, it } from "vitest";
import { covered } from "./alike";
import { glyphMap } from "./cmap";
import { inter, shaper } from "./fixtures";
import { mapLayout } from "./layout";
import { readTables, view, writeFont } from "./sfnt";
import { addAxes, type SyntheticAxis } from "./synth";

const WDTH: SyntheticAxis = { tag: "wdth", min: 75, default: 100, max: 125 };
const map = glyphMap(readTables(inter).get("cmap")!), gid = (c: string) => map.get(c.codePointAt(0)!)!;
const words = (...xs: number[]) => xs.flatMap((x) => [(x >> 8) & 0xff, x & 0xff]);
const byGlyph = (letters: string) => [...letters].sort((a, b) => gid(a) - gid(b));

/** GPOS with one kern lookup for each list of subtables, in the default script. */
function gpos(...lookups: { type: number; subtables: number[][] }[]): Uint8Array {
  const scripts = [...words(1), ...[..."DFLT"].map((c) => c.charCodeAt(0)), ...words(8), ...words(4, 0), ...words(0, 0xffff, 1, 0)];
  const features = [...words(1), ...[..."kern"].map((c) => c.charCodeAt(0)), ...words(8), ...words(0, lookups.length, ...lookups.map((_, i) => i))];
  const tables = lookups.map(({ type, subtables }) => {
    const at = subtables.map((_, i) => 6 + subtables.length * 2 + subtables.slice(0, i).reduce((n, s) => n + s.length, 0));
    return [...words(type, 0, subtables.length, ...at), ...subtables.flat()];
  });
  const list = [...words(tables.length, ...tables.map((_, i) => 2 + tables.length * 2 + tables.slice(0, i).reduce((n, t) => n + t.length, 0))), ...tables.flat()];
  return Uint8Array.from([...words(1, 0, 10, 10 + scripts.length, 10 + scripts.length + features.length), ...scripts, ...features, ...list]);
}
/** Pairs of letters, each with its own room: `room(first, second)`. */
function pairs(first: string, second: string, room: (a: number, b: number) => number): number[] {
  const a = byGlyph(first), b = byGlyph(second), size = 2 + b.length * 4, sets = 10 + a.length * 2;
  return [...words(1, sets + a.length * size, 4, 0, a.length, ...a.map((_, i) => sets + i * size)), ...a.flatMap((_, i) => words(b.length, ...b.flatMap((y, j) => [gid(y), room(i, j)]))), ...covered(a.map(gid))];
}
/** The same pairs, each letter a class of its own; the first letter is class 0. */
function classes(first: string, second: string, room: (a: number, b: number) => number): number[] {
  const a = byGlyph(first), b = byGlyph(second), rows = 16 + a.length * (b.length + 1) * 2;
  const def = (letters: readonly string[], from: number) => words(2, letters.length, ...letters.flatMap((c, i) => [gid(c), gid(c), i + from]));
  const cov = covered(a.map(gid)), one = def(a.slice(1), 1);
  return [...words(2, rows, 4, 0, rows + cov.length, rows + cov.length + one.length, a.length, b.length + 1), ...a.flatMap((_, i) => words(0, ...b.map((_, j) => room(i, j)))), ...cov, ...one, ...def(b, 1)];
}
/** A single positioning that moves nothing, which only keeps its letters from the subtables after it. */
const still = (letters: string) => [...words(1, 6, 0), ...covered(byGlyph(letters).map(gid))];

/** Inter with this GPOS and no GDEF, as fonts are whose kerning never varies. */
const withGpos = (table: Uint8Array) => {
  const tables = new Map(readTables(inter));
  tables.set("GPOS", table);
  tables.delete("GDEF");
  return writeFont(inter, tables);
};
/** How far each pair's kerning moves the second letter, at a width. */
async function kerns(font: Uint8Array, text: readonly string[], wdth: number): Promise<number[]> {
  const shape = await shaper(font, { wdth }), first = (s: string) => Number(/@(-?\d+)/.exec(s)![1]);
  return text.map((t) => first(shape(t, "en")) - first(shape(t, "en", ["-kern"])));
}

const FIRST = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", MANY = [...map.keys()].filter((c) => c > 0x20 && c < 0x250).map((c) => String.fromCodePoint(c)).filter((c, i, all) => all.findIndex((d) => gid(d) === gid(c)) === i).join("");

describe("kerning tables", () => {
  it("widens kerning that never varied, in a font with no variation store", async () => {
    const made = addAxes(withGpos(gpos({ type: 2, subtables: [pairs("AT", "Vo", (a, b) => -100 - 20 * a - 40 * b)] })), [WDTH]);
    const at = async (wdth: number) => kerns(made, ["AV", "Ao", "TV", "To", "AA"], wdth);
    const plain = await at(100);
    expect(new Set(plain.slice(0, 4))).toEqual(new Set([-100, -120, -140, -160]));
    expect(plain[4]).toBe(0);
    expect(await at(125)).toEqual(plain.map((x) => x * 1.25));
    expect(await at(75)).toEqual(plain.map((x) => x * 0.75));
  });

  it("keeps a subtable shorter than the Extension that points to it, and what it does", async () => {
    const made = addAxes(withGpos(gpos({ type: 1, subtables: [still("A"), [...words(1, 8, 4, 50), ...covered(byGlyph("AT").map(gid))]] })), [WDTH]);
    expect(await kerns(made, ["A", "T"], 100)).toEqual([0, 50]);
    expect((await kerns(made, ["A", "T"], 125)).map(Math.round)).toEqual([0, 63]);
  });

  it.each([["pairs", pairs], ["classes", classes]] as const)("cuts %s in parts where their variations outgrow 16-bit offsets, and loses none", async (_, make) => {
    // Every pair its own room, so no two share the table that says how it varies.
    const seconds = [...MANY].slice(0, 230).join(""), a = byGlyph(FIRST), b = byGlyph(seconds), room = (i: number, j: number) => -(4 + 4 * (i * b.length + j) % 30000);
    const made = addAxes(withGpos(gpos({ type: 2, subtables: [make(FIRST, seconds, room)] })), [WDTH]);
    const some = a.flatMap((x, i) => [0, 7, 99, 180, 229].map((j) => ({ text: x + b[j]!, room: room(i, j) }))), text = some.map((s) => s.text);
    expect(await kerns(made, text, 100)).toEqual(some.map((s) => s.room));
    const wide = await kerns(made, text, 125);
    some.forEach((s, k) => expect(Math.abs(wide[k]! - s.room * 1.25), s.text).toBeLessThanOrEqual(1));
  }, 60_000);

  it("moves two ligature carets that share one variation alike", () => {
    // GDEF 1.3: two carets of one ligature at 300 and 600, both pointing at one device, and a store with one item.
    const store = [...words(1, 0, 8 + 4, 1), ...words(0, 12 + 10), ...words(1, 1), ...words(0, 0x4000, 0x4000), ...words(1, 1, 1, 0), ...words(40)];
    const device = words(0, 0, 0x8000), caret = (x: number, to: number) => words(3, x, to);
    const lig = [...words(2, 6, 12), ...caret(300, 12), ...caret(600, 6), ...device], list = [...words(8, 1, 6), 0, 0, ...words(1, 1, gid("A")), ...lig];
    list.splice(0, list.length, ...words(6, 1, 12), ...words(1, 1, gid("A")), ...lig);
    const head = words(1, 3, 0, 0, 18, 0, 0, 0, 18 + list.length);
    const gdef = Uint8Array.from([...head, ...list, ...store]), out = mapLayout(new Map([["GDEF", gdef]]), { a: 0.5, b: 0, c: 0 }).get("GDEF")!, v = view(out);
    const at = 18 + 12, carets = [at + v.getUint16(at + 2), at + v.getUint16(at + 4)];
    expect(carets.map((c) => v.getInt16(c + 2))).toEqual([150, 300]);
    const devices = carets.map((c) => c + v.getUint16(c + 4));
    expect(devices[0]).toBe(devices[1]);
    expect([v.getUint16(devices[0]!), v.getUint16(devices[0]! + 2)]).toEqual([1, 0]);
  });
});
