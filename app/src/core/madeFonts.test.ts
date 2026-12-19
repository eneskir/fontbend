/// <reference types="vite/client" />
/**
 * Writes the font files Fontbend makes from every catalog font for tools/check_made_fonts.py,
 * which runs them through OpenType Sanitizer, the checker browsers load web fonts with. It runs
 * only when that tool sets MADE_FONTS_DIR.
 */
import { it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { fontMaker } from "./build";
import { parseCatalog } from "./catalog";
import { catalogFiles } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { letterOptions } from "./options";
import { previewFont } from "./previewFont";
import data from "../catalog.json";

// Node's file functions and environment, typed here: the app's type check leaves Node's types out, and only this test writes files.
declare const process: { readonly env: Readonly<Record<string, string | undefined>> };
type Files = { mkdirSync(path: string, options: { recursive: true }): void; writeFileSync(path: string, data: Uint8Array): void };
const { mkdirSync, writeFileSync } = (await import(/* @vite-ignore */ `node:${"fs"}`)) as Files;
const dir = process.env.MADE_FONTS_DIR;

// The preview font, and downloads at every axis's minimum and maximum (Serifs and Softness drawn), with the font's own axes kept variable,
// with every letter option made the default, with spacing and line height at their ends, with the dots of i and j moved and sized to their ends, and with the maker's details.
it.skipIf(!dir)("writes the preview and downloads of every catalog font", async () => {
  mkdirSync(dir!, { recursive: true });
  const hb = await loadInstancer(await initWasm({}));
  const names = { family: "Test Fontbend", style: "Regular" as const };
  for (const font of parseCatalog(data).fonts) {
    const file = catalogFiles.find(([f]) => f.startsWith(`${font.id}.`))![1];
    const maker = fontMaker(hb, { original: file, category: font.category, axes: font.axes });
    const own = font.axes.filter((a) => !a.synthetic);
    const write = (kind: string, bytes: Uint8Array) => writeFileSync(`${dir}/${font.id}--${kind}.ttf`, bytes);
    write("preview", previewFont(file, font.axes, font.category, false));
    write("min", maker(Object.fromEntries(font.axes.map((a) => [a.tag, a.min])), names).bytes);
    write("max", maker(Object.fromEntries(font.axes.map((a) => [a.tag, a.max])), names).bytes);
    const options = letterOptions(file).map((o) => o.tag);
    if (options.length) write("options", maker({}, names, "all", { options }).bytes);
    write("spacing", maker({}, names, "all", { tracking: -100, leading: 80 }).bytes);
    if (own.length) write("variable-spaced", maker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names, "all", { tracking: 300, leading: 300 }).bytes);
    write("dots", maker({ DOTG: 200, DOTZ: 200, DOTS: 100, wght: 900 }, names).bytes);
    write("dots-small", maker({ DOTG: -100, DOTZ: 50 }, names).bytes);
    if (own.length) write("variable-dots", maker({ ...Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), DOTG: 120, DOTZ: 140 }, names).bytes);
    write("info", maker({}, { ...names, info: { designer: "Firstname Lastname", url: "https://example.com", version: "2.5" } }).bytes);
    if (own.length) write("variable", maker(Object.fromEntries(own.map((a) => [a.tag, [a.min, a.max] as [number, number]])), names).bytes);
  }
}, 600000);
