import { expect, it } from "vitest";
import { widenGvar, withinReach, writeGvar, type Written } from "./gvar";
import { readTuples } from "./variation";

const ONE = 16384;
/** A tuple of two axes that moves two points. */
const tuple = (peak: number[], region: readonly [number[], number[]] | null = null): Written => ({ peak, start: region?.[0] ?? null, end: region?.[1] ?? null, points: null, dx: [peak[0]! % 90, 7], dy: [3, peak[1]! % 50] });
const heavy = tuple([ONE, 0]), light = tuple([-ONE, 0]), leaning = tuple([0, ONE]), both = tuple([ONE, ONE]), middle = tuple([8000, 0], [[4000, 0], [12000, 0]]);
const table = writeGvar(2, [heavy.peak], [[heavy, light, leaning], [], [both, middle], [leaning]]);
const left = (kept: readonly (readonly [number, number])[]) => { const t = withinReach(table, kept); return [0, 1, 2, 3].map((g) => readTuples(t, g, 2)); };

it("leaves out the tuples that change nothing in the part of the axes that is kept, and none of the others", () => {
  const as = (...glyphs: Written[][]) => glyphs;
  expect(left([[0, ONE], [0, 0]])).toEqual(as([heavy], [], [middle], []));
  expect(left([[-ONE, 0], [0, 0]])).toEqual(as([light], [], [], []));
  expect(left([[0, 0], [0, ONE]])).toEqual(as([leaning], [], [], [leaning]));
  // A tuple still counts between the start of its region and its peak, and not at the start itself.
  expect(left([[0, 4001], [0, 0]])).toEqual(as([heavy], [], [middle], []));
  expect(left([[0, 4000], [0, 0]])).toEqual(as([heavy], [], [], []));
  expect(left([[12000, ONE], [ONE, ONE]])).toEqual(as([heavy, leaning], [], [both], [leaning]));
});

it("is the same table where every tuple counts", () => {
  expect(withinReach(table, [[-ONE, ONE], [0, ONE]])).toBe(table);
});

/** Tuples of 14 axes, each with a region of its own, as a font with many masters has them once every slider is on it. */
const masters = (n: number): Written[] => Array.from({ length: n }, (_, i) => {
  const at = (k: number) => Array.from({ length: 14 }, (_, axis) => ((i >> axis) & 1 ? k : 0));
  return { peak: at(ONE), start: at(100), end: at(ONE), points: null, dx: [n - i, 0], dy: [0, 0] };
});
const readsBack = (glyphs: readonly Written[][]) => { const made = writeGvar(14, [], glyphs); return glyphs.map((_, g) => readTuples(made, g, 2)); };

it("writes a peak many letters have once, so a letter with many masters keeps them all", () => {
  // With every peak in it, 1000 headers of 88 bytes would not fit in 16 bits.
  const many = masters(1000);
  expect(readsBack([many, many])).toEqual([many, many]);
});

it("leaves out what moves a letter least where its masters have no room", () => {
  const all = masters(3000), [kept] = readsBack([all]);
  expect(kept!.length).toBeGreaterThan(600);
  expect(kept!.length).toBeLessThan(1200);
  expect(all).toEqual(expect.arrayContaining(kept!.slice(0, 5)));
  // A tuple of one more slider counts half, so what is left out weighs no more than anything that is kept.
  const weighs = (t: { readonly peak: readonly number[]; readonly dx: readonly number[] }) => t.dx[0]! / 2 ** t.peak.filter(Boolean).length, there = new Set(kept!.map((t) => t.peak.join()));
  expect(Math.max(...all.filter((t) => !there.has(t.peak.join())).map(weighs))).toBeLessThanOrEqual(Math.min(...kept!.map(weighs)));
});

it("keeps the font's own tuples when axes are added to a letter that has no room for more", () => {
  const own = masters(700), made = widenGvar(writeGvar(14, [], [own, own]), 4, new Map([[0, masters(900).map((t) => ({ ...t, peak: [...t.peak, 0, 0, 0, ONE], start: [...t.start!, 0, 0, 0, 0], end: [...t.end!, 0, 0, 0, ONE], dx: [1, 0] }))]]));
  const wide = own.map((t) => ({ ...t, peak: [...t.peak, 0, 0, 0, 0], start: [...t.start!, 0, 0, 0, 0], end: [...t.end!, 0, 0, 0, 0] })), first = readTuples(made, 0, 2);
  expect(first.length).toBeLessThan(1600);
  expect(first.slice(0, 700)).toEqual(wide);
  expect(readTuples(made, 1, 2)).toEqual(wide);
});
