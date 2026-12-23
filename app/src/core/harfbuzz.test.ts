/// <reference types="vite/client" />
import { expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { recursive } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import type { AxisSetting } from "./settings";
import data from "../catalog.json";

it("makes the largest font after another one, the same as it makes it first", async () => {
  const font = parseCatalog(data).fonts.find((f) => f.id === "recursive")!, names = { family: "Test Fontbend", style: "Regular" as const };
  const own = font.axes.filter((a) => !a.synthetic), drawn = font.axes.filter((a) => a.synthetic === "drawn");
  const whole = Object.fromEntries(own.map((a): [string, AxisSetting] => [a.tag, [a.min, a.max]]));
  // Serifs and Softness kept as sliders beside the font's own: 24 MB on the way in.
  const large = Object.fromEntries([...own.map((a): [string, AxisSetting] => [a.tag, [a.min, (a.min + a.max) / 2]]), ...drawn.map((a): [string, AxisSetting] => [a.tag, [a.min, a.max]])]);
  const maker = async () => fontMaker(await loadInstancer(await initWasm({})), { original: recursive, category: font.category, axes: font.axes });
  const make = await maker();
  make(whole, names);
  expect(make(large, names).bytes).toEqual((await maker())(large, names).bytes);
}, 60_000);
