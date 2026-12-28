/**
 * The catalog as the app publishes it at its root, for people and AI agents: catalog.json (schema
 * in README) and llms.txt. Both are made from catalog.json at build time, never written by hand.
 */
import { HEIGHT_AXES, reach } from "./axis";
import { MESSAGES } from "../i18n";
import type { Catalog, CatalogFont, Category } from "./catalog";

/** What each kind of font usually serves, by its catalog category. */
const USES: Record<Category, string> = {
  sans: "interfaces, signs and body text",
  serif: "long reading, books and editorial text",
  slab: "headlines, posters and sturdy body text",
  display: "headlines, posters and large sizes",
  mono: "code, tables and aligned numbers",
  handwriting: "notes, cards and informal headings",
};

/** Plain axis names, the interface's English ones; an axis without one is named by its tag. */
const name = (tag: string) => MESSAGES.en[`axis.${tag}`] ?? tag;

const round = (n: number) => Math.round(n * 100) / 100;

/** The settings link of a font at some values, all characters and both files, relative to the app's address. */
export const settingsLink = (font: CatalogFont, values: Readonly<Record<string, number>> = {}) =>
  `#v=1&f=${font.id}${Object.entries(values).map(([tag, v]) => `&${tag}=${v}`).join("")}&sub=all&out=ttf,woff2`;

/** catalog.json: each font of the catalog, then of the library, with its axes, how far Fontbend moves them, and where the font comes from. */
export function publicCatalog(catalog: Catalog, library: readonly CatalogFont[] = []) {
  return {
    schemaVersion: 1,
    source: catalog.source,
    link: "#v=1&f={id}&{tag}={value}&opt={ss01,cv11,zero,...}&sub={all|western-turkish|western|basic|text&subt={text}}&out={ttf,woff2,otf,ufo,line}",
    fonts: [...catalog.fonts, ...library].map((f) => ({
      id: f.id,
      family: f.family,
      category: f.category,
      version: f.version,
      license: f.own ? "MIT-0" : "OFL-1.1",
      copyright: f.copyright,
      glyphs: f.glyphs,
      // Both lists admit only fonts with every Turkish letter.
      turkish: true,
      source: f.own ? `https://fontbend.com/${f.files.upright.path}` : `https://github.com/${catalog.source.repository}/blob/${catalog.source.commit}/${f.files.upright.source}`,
      axes: f.axes.map((a) => {
        const r = reach(a);
        return { tag: a.tag, name: name(a.tag), min: a.min, default: a.default, max: a.max, reach: { min: round(r.min), max: round(r.max) }, ...(a.synthetic ? { addedByFontbend: true } : {}) };
      }),
    })),
  };
}

/** llms.txt: what Fontbend is, then each font, what it suits, its axes and a settings link to try. */
export function llmsText(catalog: Catalog, library: readonly CatalogFont[] = []): string {
  const font = (f: CatalogFont) => {
    const wght = f.axes.find((a) => a.tag === "wght")!;
    const { min, max } = reach(wght), other = Math.round(max > wght.default ? Math.min(max, wght.default + 200) : Math.max(min, wght.default - 200));
    // The heights, the same for every font, are told once above the fonts.
    const axes = f.axes.filter((a) => !(a.synthetic && HEIGHT_AXES.some((b) => b.tag === a.tag))).map((a) => `${name(a.tag) === a.tag ? a.tag : `${name(a.tag)} (${a.tag}`} ${name(a.tag) === a.tag ? "(" : ""}${a.min} to ${a.max}${a.synthetic ? ", added by Fontbend" : ""})`).join(", ");
    return [
      `### ${f.family}`,
      `- Category: ${f.category}. Suits ${USES[f.category!]}.`,
      `- Axes: ${axes}.`,
      `- ${f.glyphs} glyphs, all Turkish letters, ${f.own ? "MIT No Attribution: anyone may change it and sell it" : "SIL Open Font License 1.1"}.`,
      `- Try it: [${f.family} at weight ${other}](/${settingsLink(f, { wght: other })})`,
    ].join("\n");
  };
  return [
    "# Fontbend",
    "",
    "> A free, open-source font maker in the browser. Pick an open-source variable font, open a font file (TTF, OTF, WOFF, WOFF2, UFO, Glyphs or Type 1) or start from a blank alphabet, move its weight, width and slant (also past the font's own range), add or fold serifs and round its corners, draw letters point by point, make a whole alphabet from eight sliders, check its Turkish and Latin letters, and download the result as a font of your own (TTF, WOFF2, OTF, UFO or single lines for plotters). Fonts stay on the user's device: no server, no accounts.",
    "",
    "A Windows app of the same site is in the Microsoft Store: https://apps.microsoft.com/detail/9N2752TCCWL3",
    "",
    "## Make a font from a program",
    "",
    "[fontbend.mjs](/fontbend.mjs) is Fontbend as one file for Node.js 22 or later, with nothing to install. Download it from https://fontbend.com/fontbend.mjs and run `node fontbend.mjs help`. `help drawing` says how good letters are drawn, `help settings` how effects and spacing are set. A font is one small JSON file: an alphabet set by eight numbers or one of the fonts below, and the letters you draw over it. `new` starts the file and `look` draws a picture of the font. `check` names what is off. `make` writes the font (.ttf) and a project (.fontbend).",
    "",
    "A person opens the project at https://fontbend.com/ (My fonts, or dropped on the page), drags points and saves it. `take` brings their changes back into the JSON file. `hand` reads letters from photos (JPEG, PNG) of the handwriting sheet that fontbend.com prints. For a program without a terminal, `node fontbend.mjs mcp <folder>` offers the commands as tools of the Model Context Protocol.",
    "",
    "To work on the font a person has open on the site, both at once, follow https://fontbend.com/connect.txt.",
    "",
    "## Settings links",
    "",
    "A link opens a font with its settings: the app's address, then `#v=1&f=<font id>`, one `&<axis tag>=<value>` per changed axis, `&sub=` with the characters kept (`all`, `western-turkish`, `western`, `basic`, or `text` with `&subt=` and up to 200 characters) and `&out=` with the files (one or more of `ttf`, `woff2`, `otf`, `ufo` and `line`, comma-separated). For example `/#v=1&f=fraunces&wdth=90&wght=820&sub=all&out=ttf,woff2`. A value outside an axis's reach is moved to its end.",
    "",
    `- Four heights move from 100, the font's own, in every font whose axes below don't name them: ${HEIGHT_AXES.map((a) => `${name(a.tag).toLowerCase()} (${a.tag} ${a.min} to ${a.max})`).join(", ")}.`,
    "- [Catalog as JSON](/catalog.json): every font with its axes and their reach.",
    `- Fonts come from ${catalog.source.repository} at commit ${catalog.source.commit}, but for ${catalog.fonts.filter((f) => f.own).map((f) => f.family).join(", ")}, which were made with Fontbend.`,
    "",
    "## Fonts",
    "",
    catalog.fonts.map(font).join("\n\n"),
    "",
    ...(library.length ? ["## More fonts", "", `${library.length} more open fonts, by the id a settings link takes; their axes are in [catalog.json](/catalog.json).`, "", library.map((f) => f.id).join(", "), ""] : []),
  ].join("\n");
}
