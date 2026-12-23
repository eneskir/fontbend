import { expect, it } from "vitest";
import data from "../catalog.json";
import { blankFont } from "./blank";
import { parseCatalog } from "./catalog";
import { drawLetters } from "./draw";
import { setKern, startEditing } from "./editor";
import { evenFont, followed, followedIn } from "./evenPairs";
import { catalogFiles, shaper } from "./fixtures";
import { hasPairs, kernLetters, kernRoom, kernText, plainOf, readKerns } from "./kern";
import { KIT, kitDrawings } from "./kit";
import { seedVariable } from "./seed";
import { readTables, writeFont } from "./sfnt";

const width = (row: string, i = 0) => Number(/@(-?[0-9]+)/.exec(row.split(" ")[i]!)![1]);
const inter = catalogFiles.find(([name]) => name.startsWith("inter."))![1];
/** The font with its pair spacing taken out. */
const unpaired = (font: Uint8Array) => { const tables = new Map(readTables(font)); tables.delete("GPOS"); return writeFont(font, tables); };

it("takes the accents off a letter, and leaves letters that only look accented", () => {
  expect([..."ÁğıİïçøłAß"].map(plainOf).join("")).toBe("AgıIicøłAß");
  expect([kernRoom({ AV: -40 }, true, "Á", "V"), kernRoom({ AV: -40 }, false, "Á", "V"), kernRoom({ AV: -40, ÁV: 10 }, true, "Á", "V")]).toEqual([-40, 0, 10]);
});

it("gives accented letters their plain letters' pairs, as close as their accents allow", async () => {
  const kerns = followedIn(inter, { AV: -80, Ti: -150, oo: 30, ÀV: 20 });
  expect([kerns["ÁV"], kerns["ÀV"], kerns["öó"], kerns["öo"]]).toEqual([-80, 20, 30, 30]);
  // The dots of ï would run under the T's arm.
  expect(kerns["Tï"] ?? 0).toBeGreaterThan(-150);
  const before = await shaper(inter), after = await shaper(kernLetters(inter, kerns)), em = 2048;
  expect(width(after("ÁV", "en")) - width(before("ÁV", "en"))).toBe(Math.round(-80 * em / 1000));
  expect(followed({}, [..."AÁ"], () => null)).toEqual({});
});

it("evens out a font without pairs, and leaves one that has them", async () => {
  expect(hasPairs(inter)).toBe(true);
  expect(evenFont(inter)).toBe(inter);
  const bare = unpaired(inter), even = evenFont(bare);
  expect([hasPairs(bare), hasPairs(even)]).toEqual([false, true]);
  const before = await shaper(bare), after = await shaper(even), move = (pair: string) => width(after(pair, "en")) - width(before(pair, "en"));
  for (const pair of ["AV", "To", "LT", "ÁV", "Tö"]) expect(move(pair)).toBeLessThan(0);
  for (const pair of ["HH", "nn", "11"]) expect(move(pair)).toBe(0);
});

it("keeps an accented letter's pair at no room, against the plain letters' pair", () => {
  const state = setKern(startEditing(parseCatalog(data).fonts[0]!), "AV", -80);
  expect(setKern(state, "ÁV", 0).settings.kerns).toEqual({ AV: -80, "ÁV": 0 });
  expect(setKern(state, "HV", 0)).toBe(state);
  expect(setKern(setKern(state, "ÁV", 0), "ÁV", null).settings.kerns).toEqual({ AV: -80 });
  expect(readKerns(kernText({ AV: -80, "ÁV": 0 }))).toEqual({ AV: -80, "ÁV": 0 });
});

it("writes more pairs than one table can hold", async () => {
  const letters = [..."aeiouncszgl"], kerns = Object.fromEntries(letters.flatMap((a) => letters.map((b) => [a + b, 40])));
  const all = followedIn(inter, kerns), before = await shaper(inter), after = await shaper(kernLetters(inter, all));
  expect(Object.keys(all).length * 4).toBeGreaterThan(0xffff);
  for (const pair of ["ao", "zz", "öğ", "ńž"]) expect(width(after(pair, "en")) - width(before(pair, "en"))).toBe(Math.round(40 * 2048 / 1000));
});

it("measures only the letters drawn in an empty alphabet", async () => {
  const font = seedVariable(drawLetters(blankFont(), Object.fromEntries(Object.entries(kitDrawings(KIT)).filter(([c]) => "nATo".includes(c)))));
  const before = await shaper(font), after = await shaper(evenFont(font, new Set("nATo"))), move = (pair: string) => width(after(pair, "en")) - width(before(pair, "en"));
  expect(move("To")).toBeLessThan(0);
  expect([move("nn"), move("TV"), move("HH")]).toEqual([0, 0, 0]);
  expect(evenFont(font, new Set())).toBe(font);
});

it("evens out letters drawn by hand in an empty alphabet", async () => {
  const font = seedVariable(drawLetters(blankFont(), Object.fromEntries(Object.entries(kitDrawings(KIT)).filter(([c]) => "HAVTon".includes(c)))));
  const before = await shaper(font), after = await shaper(evenFont(font));
  expect(width(after("AV", "en"))).toBeLessThan(width(before("AV", "en")));
  expect(width(after("HH", "en"))).toBe(width(before("HH", "en")));
});
