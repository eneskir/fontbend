/**
 * The CSS that puts a download on a web page: one @font-face per font under the family the user
 * named, each with the weight and style it was made at, so `font-weight: 700` picks the Bold.
 */
import type { Axis } from "./axis";
import type { Category } from "./catalog";
import { fileStem, type MadeNames } from "./download";
import { leans } from "./names";
import type { AxisSetting } from "./settings";

export type WebFace = { readonly names: MadeNames; readonly settings: Readonly<Record<string, AxisSetting>> };

/** The generic family a browser falls back to while the font loads, by the font's kind. */
const FALLBACK: Readonly<Record<Category, string>> = { sans: "sans-serif", serif: "serif", slab: "serif", display: "sans-serif", mono: "monospace", handwriting: "cursive" };

/** CSS weights run from 1 to 1000; a font made past them is held at the end. */
const cssWeight = (w: number) => String(Math.round(Math.min(1000, Math.max(1, w))));

/** The weight a face answers to: its own Weight, a range kept variable, or 400 for a font without Weight. */
function weightOf(axes: readonly Axis[], { names, settings }: WebFace): string {
  if (names.weight) return cssWeight(names.weight);
  const wght = axes.find((a) => a.tag === "wght");
  const s = settings.wght ?? wght?.default;
  if (s === undefined) return "400";
  return typeof s === "number" ? cssWeight(s) : `${cssWeight(s[0])} ${cssWeight(s[1])}`;
}

/** A CSS string: the text in double quotes, with backslashes and quotes escaped. */
const quoted = (text: string) => `"${text.replace(/["\\]/g, (c) => `\\${c}`)}"`;

/** The font files a page can load, the smallest first, with CSS's word for each. */
const WEB_FORMATS = [["woff2", "woff2"], ["ttf", "truetype"], ["otf", "opentype"]] as const;
/** The file of a download its web code loads; null when it holds none a page can load. */
export const webFormat = (formats: readonly string[]) => WEB_FORMATS.find(([f]) => formats.includes(f))?.[0] ?? null;

/**
 * The @font-face rules for the files of a download in the format `webFormat` picks, then the line that
 * uses the family. The file paths are the ZIP's names, beside the CSS.
 */
export function webCss(faces: readonly WebFace[], axes: readonly Axis[], category: Category | null, format: (typeof WEB_FORMATS)[number][0]): string {
  const word = WEB_FORMATS.find(([f]) => f === format)![1];
  const family = quoted(faces[0]?.names.family ?? "");
  const rules = faces.map((f) => [
    "@font-face {",
    `  font-family: ${family};`,
    `  src: url(${quoted(`${fileStem(f.names)}.${format}`)}) format("${word}");`,
    `  font-weight: ${weightOf(axes, f)};`,
    `  font-style: ${leans(f.names.style) ? "italic" : "normal"};`,
    "  font-display: swap;",
    "}",
  ].join("\n"));
  return [...rules, `body {\n  font-family: ${family}, ${category ? FALLBACK[category] : "sans-serif"};\n}`].join("\n\n") + "\n";
}

/** Text for an HTML page: the five characters HTML reads as markup, written as entities. */
const html = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`);

/** The sizes the specimen shows the words at. */
const SIZES = [72, 48, 32, 20, 14] as const;

/**
 * A page that shows the download in a browser from the ZIP's own folder: the user's words at five sizes,
 * then every face of a family with its weight and style. It links the CSS beside it and loads nothing else.
 */
export function specimenHtml(faces: readonly WebFace[], axes: readonly Axis[], cssName: string, words: string): string {
  const family = faces[0]?.names.family ?? "";
  const text = html(words.trim() || "Hamburgefonstiv");
  const lines = SIZES.map((s) => `<p style="font-size: ${s}px">${text}</p>`);
  const shown = faces.length > 1 ? faces.map((f) => {
    const weight = weightOf(axes, f).split(" ")[0], style = leans(f.names.style) ? "italic" : "normal";
    return `<p class="face" style="font-weight: ${weight}; font-style: ${style}"><small>${html(f.names.style)} ${weight}</small>${text}</p>`;
  }) : [];
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html(family)}</title>
<link rel="stylesheet" href="${html(cssName)}">
<style>
body { margin: 32px; color: #111; background: #fff; }
h1 { font-size: 16px; font-weight: 400; margin: 0 0 24px; }
p { margin: 0 0 16px; line-height: 1.2; overflow-wrap: anywhere; }
.chars { font-size: 32px; letter-spacing: 0.04em; }
.face { font-size: 32px; }
small { display: block; font: 12px/1.4 system-ui, sans-serif; color: #666; }
</style>
</head>
<body>
<h1>${html(family)}</h1>
${lines.join("\n")}
<p class="chars">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz<br>0123456789 .,:;!?&amp;@()</p>
${shown.join("\n")}
</body>
</html>
`;
}
