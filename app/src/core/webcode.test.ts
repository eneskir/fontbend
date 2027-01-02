import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { madeNames } from "./download";
import { familySettings } from "./family";
import { catalogFiles, only } from "./fixtures";
import { specimenHtml, standIn, standIns, webCss, webFormat } from "./webcode";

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

describe("web code for a page that loads fast", () => {
  const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];

  it("names each part of a font with the characters it holds", () => {
    const [face] = faces("inter", { wght: 640 }), parts = [{ id: "latin", range: "U+20-7E" }, { id: "greek", range: "U+370-3FF" }];
    const css = webCss([{ ...face!, parts }], font("inter").axes, "sans", "woff2");
    expect([...css.matchAll(/url\("([^"]+)"\)[^}]*unicode-range: ([^;]+);/g)].map((m) => [m[1], m[2]])).toEqual([["web/Firstname-wght640-latin.woff2", "U+20-7E"], ["web/Firstname-wght640-greek.woff2", "U+370-3FF"]]);
    expect(css.match(/font-weight: 640;/g)).toHaveLength(2);
  });

  it("sizes a system font to the user's: the same line widths and heights", () => {
    const inter = standIn(file("inter"), "sans", 400)!;
    // Inter runs wider than Arial; its line reaches 0.96875 em over and 0.2412 em under the baseline.
    expect(inter.size).toBeGreaterThan(1.03);
    expect(inter.size).toBeLessThan(1.12);
    expect(inter.ascent * inter.size).toBeCloseTo(0.96875, 3);
    expect(inter.descent * inter.size).toBeCloseTo(0.2412, 3);
    for (const f of fonts) { const s = standIn(file(f.id), f.category, 400)!; expect(s.size, f.id).toBeGreaterThan(0.5); expect(s.size, f.id).toBeLessThan(1.5); }
    expect(standIn(only(file("inter"), (c) => c < 0x44), "sans", 400)).toBeNull();
  });

  it("uses the system font's bold where the download has both, and puts it before the last resort", () => {
    const all = faces("inter", {}, { weights: true, italics: true }), stands = standIns(all.map((face) => ({ face, font: file("inter") })), font("inter").axes, "sans");
    expect(stands.map((s) => s.bold)).toEqual([false, true]);
    const css = webCss(all, font("inter").axes, "sans", "woff2", stands);
    expect(css).toContain('src: local("Arial Bold"), local("Liberation Sans Bold"), local("Arimo Bold");\n  font-weight: 700;');
    expect(css).toContain('font-family: "Firstname", "Firstname stand-in", sans-serif;');
    const one = faces("inter", { wght: 800 });
    expect(standIns([{ face: one[0]!, font: file("inter") }], font("inter").axes, "sans").map((s) => s.bold)).toEqual([true]);
  });
});

describe("specimen page", () => {
  const latin = new Set(Array.from({ length: 95 }, (_, i) => 0x20 + i));

  it("shows only what the files hold, and their own characters where the words need more", () => {
    const shown = (words: string, chars: string) => specimenHtml(faces("inter", { wght: 640 }), font("inter").axes, "fonts.css", words, new Set([...chars].map((c) => c.codePointAt(0)!)));
    const digits = shown("Sphinx of black quartz", " 123");
    expect([...digits.matchAll(/<p[^>]*>([^<]*)/g)].map((m) => m[1])).toEqual(["123", "123", "123", "123", "123", "123"]);
    expect(shown("3 21", " 123")).toContain("72px\">3 21</p>");
    expect(shown("Hi", "אב ")).not.toContain('class="chars"');
  });

  it("gives a slider to each axis the file keeps, and none to a font without any", () => {
    const { axes } = font("inter"), page = specimenHtml(faces("inter", { wght: [300, 700], slnt: 0 }), axes, "fonts.css", "Hi", latin, (tag) => (tag === "wght" ? "Weight" : tag));
    expect([...page.matchAll(/<label>(\w+) <input type="range" name="(\w+)" min="(\d+)" max="(\d+)" value="(\d+)"/g)].map((m) => m.slice(1))).toEqual([["Weight", "wght", "300", "700", "400"]]);
    expect(specimenHtml(faces("inter", { wght: 640 }), axes, "fonts.css", "Hi", latin)).not.toContain("<script>");
    // The slider sets the weight, so the faces are named without one.
    expect([...specimenHtml(faces("inter", { wght: [300, 700] }, { weights: false, italics: true }), axes, "fonts.css", "Hi", latin).matchAll(/<small>([^<]+)</g)].map((m) => m[1])).toEqual(["Regular", "Italic"]);
  });

  it("links the CSS beside it, shows the words at five sizes, and escapes what HTML would read", () => {
    const page = specimenHtml(faces("inter", { wght: 640 }), font("inter").axes, "Firstname.css", `<b>"Tom & Jerry"</b>`, latin);
    expect(page).toContain(`<link rel="stylesheet" href="Firstname.css">`);
    expect(page.match(/&#60;b&#62;&#34;Tom &#38; Jerry&#34;&#60;\/b&#62;/g)).toHaveLength(5);
    expect(page).not.toContain("<b>");
    expect(page).not.toMatch(/https?:/);
  });

  it("shows every face of a family by the weight and style its @font-face answers to", () => {
    const page = specimenHtml(faces("inter", {}, { weights: true, italics: true }), font("inter").axes, "Firstname.css", "Hi", latin);
    expect([...page.matchAll(/class="face" style="font-weight: (\d+); font-style: (\w+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toContain("700 italic");
    expect([...page.matchAll(/<small>([^<]+)</g)].map((m) => m[1])).toEqual(expect.arrayContaining(["Thin 100", "Regular 400", "Italic 400", "Bold Italic 700", "Black 900"]));
  });
  it("loads the smallest file a page can read, and none from a drawing source", () => {
    expect(webFormat(["ttf", "woff2", "otf"])).toBe("woff2");
    expect(webFormat(["ttf", "otf"])).toBe("ttf");
    expect(webFormat(["otf", "ufo"])).toBe("otf");
    expect(webFormat(["ufo"])).toBeNull();
    expect(webCss(faces("inter", { wght: 640 }), font("inter").axes, "sans", "otf")).toMatch(/\.otf"\) format\("opentype"\);/);
  });
});
