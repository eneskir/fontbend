import { expect, test } from "vitest";
import { addPairs, evenPairs, kitPairs } from "./evenPairs";
import { KIT, KITS, kitDrawings } from "./kit";

const box = (l: number, b: number, r: number, t: number) => `M${l} ${b}L${l} ${t}L${r} ${t}L${r} ${b}Z`;

test("open pairs close up, straight and round ones stay, in every ready alphabet", () => {
  for (const [id, kit] of Object.entries(KITS)) {
    const pairs = evenPairs(kitDrawings(kit));
    for (const p of ["AV", "VA", "To", "LT", "P.", "r.", "Ya"]) expect(pairs[p], `${id} ${p}`).toBeLessThan(-25);
    for (const p of ["HH", "OO", "oo", "ıı", "()", "TT", "7.", ".4", "74"]) expect(pairs[p], `${id} ${p}`).toBeUndefined();
  }
});

test("a wider alphabet keeps its pairs under six tenths of the room between two stems", () => {
  const letters = kitDrawings({ ...KIT, room: 180 }), n = [...letters.H!.d.matchAll(/-?[0-9]+/g)].map(Number).filter((_, i) => i % 2 === 0);
  const usual = letters.H!.advance - (Math.max(...n) - Math.min(...n));
  expect(Math.min(...Object.values(evenPairs(letters)))).toBeGreaterThanOrEqual(-Math.ceil(usual * 0.6));
});

test("letters whose ink would touch move apart; one without ink or without a measure moves nothing", () => {
  const H = { d: box(60, 0, 140, 700), advance: 200 }, tight = { d: box(0, 0, 80, 700), advance: 80 };
  expect(evenPairs({ H, x: tight }).xx).toBeGreaterThan(0);
  expect(evenPairs({ H, x: tight }).HH).toBeUndefined();
  expect(evenPairs({ H, x: { d: "", advance: 200 } })).toEqual({});
  expect(evenPairs({ x: tight })).toEqual({});
});

test("a letter drawn by hand is paired as it is drawn, and the user's own pairs are added", () => {
  const own = { A: { d: box(60, 0, 140, 700), advance: 200 } };
  expect(kitPairs(KIT, {}).AV).toBeLessThan(0);
  expect(kitPairs(KIT, own).AA).toBeUndefined();
  expect(kitPairs(KIT, own)).toBe(kitPairs({ ...KIT }, own));
  expect(addPairs({ AV: -50, To: -90 }, { AV: 10, xy: 5 })).toEqual({ AV: -40, To: -90, xy: 5 });
});
