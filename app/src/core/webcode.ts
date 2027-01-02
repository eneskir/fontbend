/**
 * The CSS that puts a download on a web page: one @font-face per font under the family the user
 * named, each with the weight and style it was made at, so `font-weight: 700` picks the Bold.
 */
import type { Axis } from "./axis";
import { styleName } from "./axisNames";
import type { Category } from "./catalog";
import { glyphMap } from "./cmap";
import { fileStem, type MadeNames } from "./download";
import { leans } from "./names";
import { advances } from "./otf";
import type { AxisSetting } from "./settings";
import { readTables, view } from "./sfnt";

/** One font of the download; with `parts`, its file is cut into those (core/webparts). */
export type WebFace = { readonly names: MadeNames; readonly settings: Readonly<Record<string, AxisSetting>>; readonly parts?: readonly { readonly id: string; readonly range: string }[] };

/** The folder of the ZIP that holds a font's parts. */
export const PARTS_FOLDER = "web";
export const partFile = (names: MadeNames, id: string) => `${PARTS_FOLDER}/${fileStem(names)}-${id}.woff2`;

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

/** How often each letter comes in running English, and the space, out of 1000. */
const RUNNING: readonly (readonly [string, number])[] = [..."etaoinshrdlucmfwgypbvkxjqz"].map((c, i) => [c, [102, 75, 65, 62, 57, 57, 53, 50, 50, 33, 33, 23, 22, 20, 18, 17, 16, 15, 14, 12, 8, 5, 1, 1, 1, 1][i]!] as const);
const SPACE = 180;
/**
 * Fonts nearly every device has, with the average width of running text in each and in its bold, in thousandths of an
 * em (measured in Chrome on Windows). The names after the first are fonts of the same widths on other systems.
 */
const STAND_INS = {
  sans: { names: ["Arial", "Liberation Sans", "Arimo"], width: [440.1, 476] },
  serif: { names: ["Times New Roman", "Liberation Serif", "Tinos"], width: [398.6, 424.4] },
  mono: { names: ["Courier New", "Liberation Mono", "Cousine"], width: [600.1, 600.1] },
} as const;
const STAND_IN: Readonly<Record<Category, keyof typeof STAND_INS>> = { sans: "sans", serif: "serif", slab: "serif", display: "sans", mono: "mono", handwriting: "sans" };
const BOLD_FROM = 600;

/** How a system font is sized to stand in for one of the user's: percentages for CSS, by the widths and heights in its file. */
export type StandIn = { readonly bold: boolean; readonly size: number; readonly ascent: number; readonly descent: number; readonly gap: number };

/** The stand-in for a font file; null for a font without the letters that running text needs. */
export function standIn(font: Uint8Array, category: Category | null, weight: number): StandIn | null {
  const tables = readTables(font), map = glyphMap(tables.get("cmap")!), wide = advances(tables), em = view(tables.get("head")!).getUint16(18), hhea = view(tables.get("hhea")!);
  let sum = 0, times = 0;
  for (const [c, n] of [...RUNNING, [" ", SPACE] as const]) {
    const glyph = map.get(c.codePointAt(0)!);
    if (glyph === undefined) return null;
    sum += wide[glyph]! * n; times += n;
  }
  const bold = weight >= BOLD_FROM, size = (sum / times / em) * 1000 / STAND_INS[STAND_IN[category ?? "sans"]].width[bold ? 1 : 0];
  // The heights are shares of the text's size, which size-adjust scales too.
  const height = (at: number) => Math.abs(hhea.getInt16(at)) / em / size;
  return size > 0 ? { bold, size, ascent: height(4), descent: height(6), gap: height(8) } : null;
}

/** The stand-ins for a download: one for its upright nearest Regular, and one for its Bold when it has both. */
export function standIns(files: readonly { readonly face: WebFace; readonly font: Uint8Array }[], axes: readonly Axis[], category: Category | null): StandIn[] {
  const upright = files.filter((f) => !leans(f.face.names.style)), of = (upright.length ? upright : files).map((f) => ({ ...f, weight: faceWeight(axes, f.face) }));
  const nearest = (weight: number) => of.reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a));
  if (!of.length) return [];
  const regular = nearest(400), bold = nearest(700);
  return [regular, ...(regular.weight < BOLD_FROM && bold.weight >= BOLD_FROM ? [bold] : [])].flatMap((f) => standIn(f.font, category, f.weight) ?? []);
}

const percent = (n: number) => `${Number((n * 100).toFixed(1))}%`;
/** The rules that name a system font as the stand-in, one for the regular and one for the bold when the download has both. */
function standInRules(name: string, stands: readonly StandIn[], category: Category | null): string[] {
  const { names } = STAND_INS[STAND_IN[category ?? "sans"]];
  return stands.map((s) => [
    "@font-face {",
    `  font-family: ${name};`,
    `  src: ${names.map((n) => `local("${n}${s.bold ? " Bold" : ""}")`).join(", ")};`,
    ...(stands.length > 1 ? [`  font-weight: ${s.bold ? "700" : "400"};`] : []),
    `  size-adjust: ${percent(s.size)};`,
    `  ascent-override: ${percent(s.ascent)};`,
    `  descent-override: ${percent(s.descent)};`,
    `  line-gap-override: ${percent(s.gap)};`,
    "}",
  ].join("\n"));
}

/** The weight CSS picks a face by; the start of the range where Weight is kept as a slider. */
export const faceWeight = (axes: readonly Axis[], face: WebFace) => Number(weightOf(axes, face).split(" ")[0]);

/** The font files a page can load, the smallest first, with CSS's word for each. */
const WEB_FORMATS = [["woff2", "woff2"], ["ttf", "truetype"], ["otf", "opentype"]] as const;
/** The file of a download its web code loads; null when it holds none a page can load. */
export const webFormat = (formats: readonly string[]) => WEB_FORMATS.find(([f]) => formats.includes(f))?.[0] ?? null;

/**
 * The @font-face rules for the files of a download in the format `webFormat` picks, then the line that
 * uses the family. The file paths are the ZIP's names, beside the CSS. `stands` are the system fonts a page
 * shows while these load.
 */
export function webCss(faces: readonly WebFace[], axes: readonly Axis[], category: Category | null, format: (typeof WEB_FORMATS)[number][0], stands: readonly StandIn[] = []): string {
  const word = WEB_FORMATS.find(([f]) => f === format)![1];
  const name = faces[0]?.names.family ?? "", family = quoted(name), standing = quoted(`${name} stand-in`);
  const rules = faces.flatMap((f) => {
    const files = f.parts?.length ? f.parts.map((p) => ({ path: partFile(f.names, p.id), range: p.range })) : [{ path: `${fileStem(f.names)}.${format}`, range: null }];
    return files.map(({ path, range }) => [
      "@font-face {",
      `  font-family: ${family};`,
      `  src: url(${quoted(path)}) format("${word}");`,
      `  font-weight: ${weightOf(axes, f)};`,
      `  font-style: ${leans(f.names.style) ? "italic" : "normal"};`,
      "  font-display: swap;",
      ...(range ? [`  unicode-range: ${range};`] : []),
      "}",
    ].join("\n"));
  });
  const system = standInRules(standing, stands, category);
  if (system.length) system[0] = `/* A system font at this font's widths and heights, shown while it loads, so the page does not jump. */\n${system[0]}`;
  return [...rules, ...system, `body {\n  font-family: ${family}, ${system.length ? `${standing}, ` : ""}${category ? FALLBACK[category] : "sans-serif"};\n}`].join("\n\n") + "\n";
}

/** Text for an HTML page: the five characters HTML reads as markup, written as entities. */
const html = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`);

/** The sizes the specimen shows the words at. */
const SIZES = [72, 48, 32, 20, 14] as const;

/**
 * A page that shows the download in a browser from the ZIP's own folder: the user's words at five sizes,
 * then every face of a family with its weight and style, and a slider for each axis the file keeps, with the CSS for
 * the place it stands at. It links the CSS beside it and loads nothing else. `has`: the characters in the files; nothing
 * else is shown, as it would come in another font, and words that need more give way to the characters themselves.
 */
export function specimenHtml(faces: readonly WebFace[], axes: readonly Axis[], cssName: string, words: string, has: ReadonlySet<number>, nameOf: (tag: string) => string = (tag) => tag): string {
  const family = faces[0]?.names.family ?? "";
  const known = (c: string) => has.has(c.codePointAt(0)!), all = (s: string) => [...s].every((c) => /\s/u.test(c) || known(c));
  const own = [...has].map((c) => String.fromCodePoint(c)).filter((c) => /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(c));
  const text = html([words.trim(), "Hamburgefonstiv"].find((w) => w && all(w)) ?? own.slice(0, 26).join(""));
  const rows = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789 .,:;!?&@()"].map((row) => html([...row].filter((c) => c === " " || known(c)).join("").trim())).filter(Boolean);
  const lines = SIZES.map((s) => `<p style="font-size: ${s}px">${text}</p>`);
  const shown = faces.length > 1 ? faces.map((f) => {
    const [weight, last] = weightOf(axes, f).split(" "), style = leans(f.names.style) ? "italic" : "normal";
    // The names a font file has room for are Regular and Bold; its weight says which of the nine it is.
    const name = (!last && (f.names.weight || axes.some((a) => a.tag === "wght")) && styleName(Number(weight), style === "italic")) || f.names.style;
    return `<p class="face" style="font-weight: ${weight}; font-style: ${style}"><small>${html(name)}${last ? "" : ` ${weight}`}</small>${text}</p>`;
  }) : [];
  const kept = Object.entries(faces[0]?.settings ?? {}).flatMap(([tag, v]) => {
    const axis = axes.find((a) => a.tag === tag);
    return typeof v === "number" || !axis ? [] : [{ tag, min: v[0], max: v[1], at: Math.min(v[1], Math.max(v[0], axis.default)) }];
  });
  const sliders = kept.length ? `
<form>
${kept.map((k) => `<label>${html(nameOf(k.tag))} <input type="range" name="${html(k.tag)}" min="${k.min}" max="${k.max}" value="${k.at}" step="${k.max - k.min > 20 ? 1 : 0.01}"></label>`).join("\n")}
<code></code>
</form>
<script>
const sliders = [...document.querySelectorAll("input")];
const show = () => {
  const settings = sliders.map((s) => '"' + s.name + '" ' + s.value).join(", ");
  document.body.style.fontVariationSettings = settings;
  document.querySelector("code").textContent = "font-variation-settings: " + settings + ";";
};
for (const s of sliders) s.addEventListener("input", show);
show();
</script>` : "";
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
small, form { display: block; font: 12px/1.4 system-ui, sans-serif; font-variation-settings: normal; color: #666; }
form { margin: 0 0 32px; }
label { display: grid; grid-template-columns: 120px 240px; align-items: center; min-height: 28px; }
code { display: block; margin-top: 8px; user-select: all; }
</style>
</head>
<body>
<h1>${html(family)}</h1>${sliders}
${lines.join("\n")}
${rows.length ? `<p class="chars">${rows.join("<br>")}</p>\n` : ""}${shown.join("\n")}
</body>
</html>
`;
}
