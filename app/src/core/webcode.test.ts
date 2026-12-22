import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { madeNames } from "./download";
import { familySettings } from "./family";
import { specimenHtml, webCss, webFormat } from "./webcode";

const fonts = parseCatalog(catalog).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;
const faces = (id: string, settings: Parameters<typeof familySettings>[1], choice = { weights: false, italics: false }, name = "Firstname") =>
  familySettings(font(id).axes, settings, choice).map((s) => ({ names: madeNames(font(id), name, font(id).axes, s), settings: s }));

describe("web code", () => {
  it("writes one @font-face for the font, by its file in the ZIP, and the line that uses it", () => {
    expect(webCss(faces("inter", { wght: 640 }), font("inter").axes, "sans", "woff2")).toBe(`@font-face {
  font-family: "Firstname";
  src: url("Firstname-wght640.woff2") format("woff2");
  font-weight: 640;
  font-style: normal;
  font-display: swap;
}

body {
  font-family: "Firstname", sans-serif;
}
`);
  });

  it("gives each font of a family its weight and style, so CSS picks them by font-weight and font-style", () => {
    const css = webCss(faces("inter", {}, { weights: true, italics: true }), font("inter").axes, "sans", "ttf");
    const rules = [...css.matchAll(/url\("([^"]+)"\) format\("truetype"\);\n {2}font-weight: (\d+);\n {2}font-style: (\w+);/g)].map((m) => `${m[1]} ${m[2]} ${m[3]}`);
    expect(rules).toEqual([
      "Firstname-Regular.ttf 400 normal",
      "Firstname-wght100.ttf 100 normal",
      "Firstname-wght100slnt-12.ttf 100 italic",
      "Firstname-slnt-12.ttf 400 italic",
      "Firstname-wght700.ttf 700 normal",
      "Firstname-wght700slnt-12.ttf 700 italic",
      "Firstname-wght900.ttf 900 normal",
      "Firstname-wght900slnt-12.ttf 900 italic",
    ]);
  });

  it("holds a weight past CSS's range at 1000, writes a kept range as a range, and quotes the name safely", () => {
    expect(webCss(faces("fraunces", { wght: 1300 }), font("fraunces").axes, "serif", "woff2")).toContain("font-weight: 1000;");
    expect(webCss(faces("inter", { wght: [300, 700] }), font("inter").axes, "sans", "woff2")).toContain("font-weight: 300 700;");
    expect(webCss(faces("inter", {}, undefined, 'My "Big" Sans'), font("inter").axes, "sans", "woff2")).toContain('font-family: "My \\"Big\\" Sans", sans-serif;');
  });
});

describe("specimen page", () => {
  it("links the CSS beside it, shows the words at five sizes, and escapes what HTML would read", () => {
    const page = specimenHtml(faces("inter", { wght: 640 }), font("inter").axes, "Firstname.css", `<b>"Tom & Jerry"</b>`);
    expect(page).toContain(`<link rel="stylesheet" href="Firstname.css">`);
    expect(page.match(/&#60;b&#62;&#34;Tom &#38; Jerry&#34;&#60;\/b&#62;/g)).toHaveLength(5);
    expect(page).not.toContain("<b>");
    expect(page).not.toMatch(/https?:/);
  });

  it("shows every face of a family by the weight and style its @font-face answers to", () => {
    const page = specimenHtml(faces("inter", {}, { weights: true, italics: true }), font("inter").axes, "Firstname.css", "Hi");
    expect([...page.matchAll(/class="face" style="font-weight: (\d+); font-style: (\w+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toContain("700 italic");
  });
  it("loads the smallest file a page can read, and none from a drawing source", () => {
    expect(webFormat(["ttf", "woff2", "otf"])).toBe("woff2");
    expect(webFormat(["ttf", "otf"])).toBe("ttf");
    expect(webFormat(["otf", "ufo"])).toBe("otf");
    expect(webFormat(["ufo"])).toBeNull();
    expect(webCss(faces("inter", { wght: 640 }), font("inter").axes, "sans", "otf")).toMatch(/\.otf"\) format\("opentype"\);/);
  });
});
