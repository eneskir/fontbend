/**
 * The CSS that puts a download on a web page: one @font-face per font under the family the user
 * named, each with the weight and style it was made at, so `font-weight: 700` picks the Bold.
 */
import type { Axis } from "./axis";
import type { Category } from "./catalog";
import { fileStem, type MadeNames } from "./download";
import type { AxisSetting } from "./settings";
import { isSloped } from "./settingsCode";

export type WebFace = { readonly names: MadeNames; readonly settings: Readonly<Record<string, AxisSetting>> };

/** The generic family a browser falls back to while the font loads, by the font's kind. */
const FALLBACK: Readonly<Record<Category, string>> = { sans: "sans-serif", serif: "serif", slab: "serif", display: "sans-serif", mono: "monospace", handwriting: "cursive" };

/** CSS weights run from 1 to 1000; a font made past them is held at the end. */
const cssWeight = (w: number) => String(Math.round(Math.min(1000, Math.max(1, w))));

/** The weight a face answers to: its own Weight, a range kept variable, or 400 for a font without Weight. */
function weightOf(axes: readonly Axis[], settings: WebFace["settings"]): string {
  const wght = axes.find((a) => a.tag === "wght");
  const s = settings.wght ?? wght?.default;
  if (s === undefined) return "400";
  return typeof s === "number" ? cssWeight(s) : `${cssWeight(s[0])} ${cssWeight(s[1])}`;
}

/** A CSS string: the text in double quotes, with backslashes and quotes escaped. */
const quoted = (text: string) => `"${text.replace(/["\\]/g, (c) => `\\${c}`)}"`;

/**
 * The @font-face rules for the files of a download, WOFF2 when it is made, else TTF, then the line that
 * uses the family. The file paths are the ZIP's names, beside the CSS.
 */
export function webCss(faces: readonly WebFace[], axes: readonly Axis[], category: Category | null, woff2: boolean): string {
  const family = quoted(faces[0]?.names.family ?? "");
  const rules = faces.map((f) => [
    "@font-face {",
    `  font-family: ${family};`,
    `  src: url(${quoted(`${fileStem(f.names)}.${woff2 ? "woff2" : "ttf"}`)}) format(${woff2 ? '"woff2"' : '"truetype"'});`,
    `  font-weight: ${weightOf(axes, f.settings)};`,
    `  font-style: ${isSloped(axes, f.settings) ? "italic" : "normal"};`,
    "  font-display: swap;",
    "}",
  ].join("\n"));
  return [...rules, `body {\n  font-family: ${family}, ${category ? FALLBACK[category] : "sans-serif"};\n}`].join("\n\n") + "\n";
}
