import { expect, it } from "vitest";
import { withinReach, writeGvar, type Written } from "./gvar";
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
