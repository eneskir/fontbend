import { expect, test } from "vitest";
import { edges, evenPairs, kitPairs, nearest, pairRoom, roomOf, withKitPairs } from "./evenPairs";
import { blankFont } from "./blank";
import { glyphMap } from "./cmap";
import { drawLetters } from "./draw";
import { catalogFiles } from "./fixtures";
import { KIT, KITS, kitDrawings } from "./kit";
import { lettersOf } from "./letters";
import { advances } from "./otf";
import { readTables } from "./sfnt";
import { outlineOf } from "./shapes";
import { kernRows } from "./ufo";

const box = (l: number, b: number, r: number, t: number) => `M${l} ${b}L${l} ${t}L${r} ${t}L${r} ${b}Z`;

test("open pairs close up, straight and round ones stay, in every ready alphabet", () => {
  for (const [id, kit] of Object.entries(KITS)) {
    const { pairs } = kitPairs(kit, {});
    for (const p of ["AV", "VA", "To", "LT", "P.", "r.", "Ya"]) expect(pairs[p], `${id} ${p}`).toBeLessThan(-25);
    for (const p of ["HH", "OO", "oo", "ıı", "()", "TT", "7.", ".4", "74"]) expect(pairs[p], `${id} ${p}`).toBeUndefined();
    // The white over the arch of h is its own: no font maker closes these.
    for (const p of ["hl", "hi", "bl", "nl", "hk"]) expect(pairs[p], `${id} ${p}`).toBeUndefined();
  }
});

test("a wider alphabet keeps its pairs under half the room between two stems", () => {
  const letters = kitDrawings({ ...KIT, room: 180 }), n = [...letters.H!.d.matchAll(/-?[0-9]+/g)].map(Number).filter((_, i) => i % 2 === 0);
  const usual = letters.H!.advance - (Math.max(...n) - Math.min(...n));
  expect(Math.min(...Object.values(evenPairs(letters)))).toBeGreaterThanOrEqual(-Math.ceil(usual * 0.5));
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
  expect(kitPairs(KIT, {}).pairs.AV).toBeLessThan(0);
  expect(kitPairs(KIT, own).pairs.AA).toBeUndefined();
  expect(kitPairs(KIT, own)).toBe(kitPairs({ ...KIT }, own));
  // Two letters drawn by hand stand as far apart as they were drawn.
  const both = { A: { d: box(0, 0, 80, 700), advance: 80 }, V: { d: box(0, 0, 80, 700), advance: 80 } };
  expect(["AV", "VA", "AA"].map((p) => kitPairs(KIT, both).pairs[p])).toEqual([undefined, undefined, undefined]);
  expect(kitPairs(KIT, both).pairs.AW).toBeGreaterThan(0);
  // Unless every pair is asked to stand evenly: these two would touch.
  expect(kitPairs(KIT, both, undefined, true).pairs.AV).toBeGreaterThan(0);
  expect(kitPairs(KIT, both).pairs.AV).toBeUndefined();
  const made = { pairs: { AV: -50, To: -90, Tö: -40 }, kin: new Map([["ö", "o"], ["ó", "o"], ["Á", "A"]]) };
  expect("To Tö Tó ÁV AV xy".split(" ").map((p) => pairRoom(made, { AV: 10, xy: 5 }, p[0]!, p[1]!))).toEqual([-90, -40, -90, -50, -40, 5]);
});

test("a dash between figures keeps the same room on both sides, one between letters may come near", () => {
  for (const kit of Object.values(KITS)) {
    const made = kitPairs(kit, {});
    for (const p of ["7–", "–7", "5–", "–1", "7-", "-4"]) expect(pairRoom(made, {}, p[0]!, p[1]!), p).toBe(0);
  }
  expect(pairRoom(kitPairs(KITS.plain, {}), {}, "T", "-")).toBeLessThan(-10);
});

test("two umlauts stay apart when aa closes up", () => {
  const H = { d: box(40, 0, 460, 700), advance: 500 }, a = { d: box(120, 0, 380, 500), advance: 500 };
  const ä = { d: a.d + box(8, 600, 160, 680) + box(340, 600, 492, 680), advance: 500 };
  const kin = new Map([["ä", "a"]]), pairs = evenPairs({ H, a, ä }, kin);
  expect(pairs.aa).toBeLessThan(-16);
  expect(16 + pairRoom({ pairs, kin }, {}, "ä", "ä")).toBeGreaterThan(0);
});

test("accented letters share their letter's pairs in the font, but an accent stays clear of its neighbour", () => {
  const letters = kitDrawings(KIT), made = kitPairs(KIT, {}), font = withKitPairs(drawLetters(blankFont(), letters), made), tables = readTables(font), map = glyphMap(tables.get("cmap")!);
  const rows = kernRows(tables.get("GPOS"), advances(tables).length), gid = (c: string) => map.get(c.codePointAt(0)!)!, room = (p: string) => rows.get(gid(p[0]!))?.[gid(p[1]!)] ?? 0;
  for (const p of ["AV", "ÁV", "ÀV", "To", "Tø", "Vą", "Va", "HH", "Hé", "Tö", "Tï", "Tî", "fî"]) expect(room(p), p).toBe(pairRoom(made, {}, p[0]!, p[1]!));
  expect([room("ÁV"), room("Vą")]).toEqual([room("AV"), room("Va")]);
  expect(room("To")).toBeLessThan(-25);
  // ï is wider than ı above it, where the T is.
  expect(room("Tï")).toBeGreaterThan(room("Tı"));
  // The pairs of all 353 characters stay small.
  expect(tables.get("GPOS")!.length).toBeLessThan(40000);
});

test("small letters stand under the tick of ď and ľ as near as beside d and l, tall ones clear of it", () => {
  for (const [id, kit] of Object.entries(KITS)) {
    const letters = kitDrawings(kit), { pairs } = kitPairs(kit, {}), stem = roomOf(edges(letters.H!)).least;
    const wide = (p: string) => letters[p[0]!]!.advance + (pairs[p] ?? 0), near = (p: string) => nearest(edges(letters[p[0]!]!), edges(letters[p[1]!]!)) + (pairs[p] ?? 0);
    for (const p of ["ďa", "ďo", "ľa", "ľu"]) expect(wide(p) - wide(p.normalize("NFD")[0]! + p[1]!), `${id} ${p}`).toBeLessThan(stem * 0.25);
    for (const p of ["ďh", "ľb", "ľk", "ľú"]) expect(near(p), `${id} ${p}`).toBeGreaterThan(stem * 0.35);
  }
});

test("measures a letter inside its own outline", () => {
  // The C of Caveat has an edge that is all but level, whose slope once threw it far out to the left.
  const look = lettersOf(catalogFiles.find(([n]) => n.startsWith("caveat."))![1], false);
  for (const c of "CGOS") {
    const { ink, advance } = look(c, {})!, d = outlineOf(ink), xs = [...d.matchAll(/(-?[0-9.]+) -?[0-9.]+/g)].map((m) => Number(m[1])), side = edges({ d, advance });
    expect(Math.min(...side.left), c).toBeGreaterThan(Math.min(...xs) - 0.01);
    expect(advance - Math.min(...side.right), c).toBeLessThan(Math.max(...xs) + 0.01);
  }
});
