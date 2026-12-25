/// <reference types="vite/client" />
import { expect, it } from "vitest";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { recursive, subsetWasm } from "./fixtures";
import { lettersOf } from "./letters";
import { readTables } from "./sfnt";
import { loadInstancer } from "./harfbuzz";
import type { AxisSetting } from "./settings";
import data from "../catalog.json";

it("makes the largest font after another one, the same as it makes it first", async () => {
  const font = parseCatalog(data).fonts.find((f) => f.id === "recursive")!, names = { family: "Test Fontbend", style: "Regular" as const };
  const own = font.axes.filter((a) => !a.synthetic), drawn = font.axes.filter((a) => a.synthetic === "drawn");
  const whole = Object.fromEntries(own.map((a): [string, AxisSetting] => [a.tag, [a.min, a.max]]));
  // Serifs and Softness kept as sliders beside the font's own: 24 MB on the way in.
  const large = Object.fromEntries([...own.map((a): [string, AxisSetting] => [a.tag, [a.min, (a.min + a.max) / 2]]), ...drawn.map((a): [string, AxisSetting] => [a.tag, [a.min, a.max]])]);
  const maker = async () => fontMaker(await loadInstancer(subsetWasm), { original: recursive, category: font.category, axes: font.axes });
  const make = await maker();
  make(whole, names);
  expect(make(large, names).bytes).toEqual((await maker())(large, names).bytes);
}, 60_000);

it("keeps what a large font's sliders do to its letters", async () => {
  const font = parseCatalog(data).fonts.find((f) => f.id === "recursive")!, names = { family: "Test Fontbend", style: "Regular" as const };
  const make = fontMaker(await loadInstancer(subsetWasm), { original: recursive, category: font.category, axes: font.axes });
  const n = (font: Uint8Array, values: Record<string, number>) => JSON.stringify(lettersOf(font)("n", values)!.ink);
  // Serifs and Softness are drawn into the letters as sliders of their own, which takes the most room there is.
  const drawn = make({ MONO: [0, 0.5], CASL: [0, 0.5], wght: [300, 1000], slnt: [-15, 0], SERF: [0, 100], SOFT: [0, 100] }, names).bytes;
  const alone = make({ wght: [300, 1000] }, names).bytes, all = make({ MONO: [0, 1], CASL: [0, 1], wght: [300, 1000], slnt: [-15, 0], CRSV: [0, 1] }, names).bytes;
  for (const sliding of [alone, all, drawn]) {
    expect(readTables(sliding).has("gvar")).toBe(true);
    for (const wght of [300, 1000]) expect(n(sliding, { wght })).toBe(n(make({ wght }, names).bytes, {}));
  }
}, 60_000);
