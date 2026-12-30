/// <reference types="vite/client" />
import { beforeAll, describe, expect, it } from "vitest";
import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import initSubset from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { glyphMap } from "./cmap";
import { catalogFiles } from "./fixtures";
import { outline } from "./glyf";
import { loadInstancer, type Instancer } from "./harfbuzz";
import { advances } from "./otf";
import { pdfOf, type Page } from "./pdf";
import { SAMPLES, type SampleId } from "./samples";
import { readTables, view } from "./sfnt";
import { loadShaper, type Shaper } from "./shaper";
import { PAPERS, SHEET_PARTS, sheetLetters, sheetPages, tableCodes, type SheetFonts, type SheetText } from "./sheet";
import { subsetCodePoints } from "./subsets";

let shape: Shaper, hb: Instancer;
beforeAll(async () => { shape = await loadShaper(initShaper); hb = await loadInstancer(await initSubset({})); });

const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
const cut = (font: Uint8Array, letters: string, at: Record<string, number> = {}) => hb.instance(font, at, {}, [...new Set([...letters].map((c) => c.codePointAt(0)!))]);
const passage = (id: SampleId) => ({ name: id, lang: SAMPLES[id].lang, text: SAMPLES[id].paragraph });
const titles: SheetText["titles"] = { sizes: "Sizes", text: "Text", family: "Weights", characters: "Characters", capitals: "Capitals", lowercase: "Lowercase", figures: "Figures", signs: "Signs" };

/** A sheet of a catalog font, set in one of the samples. */
function sheet(id: string, sample: SampleId, more: Partial<SheetText> = {}, weights: readonly number[] = [100, 700]) {
  const full = file(id), western = new Set(subsetCodePoints("western-turkish")!);
  const text: SheetText = {
    paper: "a4", parts: SHEET_PARTS, family: "My Font", line: SAMPLES[sample].line, passage: passage(sample),
    others: (["pangram", "turkish", "german", "russian"] as const).filter((o) => o !== sample).map(passage),
    codes: tableCodes([...glyphMap(readTables(full).get("cmap")!).keys()].filter((c) => western.has(c))), titles, ...more,
  };
  const need = sheetLetters(text, weights.map((wght) => `Q${wght} Jxz`));
  const fonts: SheetFonts = { main: cut(full, need.main), label: cut(file("recursive"), need.label), members: weights.map((wght) => ({ name: `Q${wght} Jxz`, font: cut(full, need.member, { wght }) })) };
  return { text, ...sheetPages(shape, fonts, text) };
}
const partOf = (page: Page) => page.runs.find((r) => Object.values(titles).includes(r.text))?.text;
/** Where a line ends, in points. */
const ends = (fonts: readonly Uint8Array[]) => {
  const facts = fonts.map((f) => { const t = readTables(f); return { em: view(t.get("head")!).getUint16(18), wide: advances(t) }; });
  return (r: Page["runs"][number]) => { const last = r.glyphs.at(-1)!, { em, wide } = facts[r.font]!; return r.x + ((last.x + wide[last.gid]!) * r.size) / em; };
};

describe("pages that show a font", () => {
  it.each([["inter", "pangram", "a4"], ["fraunces", "turkish", "letter"], ["caveat", "russian", "a4"], ["big-shoulders", "german", "letter"]] as const)("keeps every line of %s in the page's margins and prints no missing letter", (id, sample, paper) => {
    const { pages, fonts } = sheet(id, sample, { paper }), { width, height } = PAPERS[paper], end = ends(fonts);
    expect(pages.length).toBeGreaterThan(3);
    for (const { runs } of pages) for (const r of runs) {
      expect(r.glyphs.every((g) => g.gid > 0), r.text).toBe(true);
      expect(r.x, r.text).toBeGreaterThanOrEqual(39.9);
      expect(end(r), r.text).toBeLessThanOrEqual(width - 39.9);
      expect(r.y, r.text).toBeLessThanOrEqual(height - 28);
    }
  });

  it("shows every character of the table once, in its group", () => {
    const { text, pages } = sheet("inter", "pangram", { parts: ["characters"] }), shown = pages.flatMap((p) => p.runs.filter((r) => r.font === 0).map((r) => r.text));
    expect([...shown].sort()).toEqual(text.codes.map((c) => String.fromCodePoint(c)).sort());
    expect(shown.indexOf("Ş")).toBeLessThan(shown.indexOf("a"));
    expect(shown.indexOf("ş")).toBeLessThan(shown.indexOf("0"));
    expect(shown.indexOf("9")).toBeLessThan(shown.indexOf("!"));
    // The group's name stands over it again where the table goes on to the next page.
    expect(pages[1]!.runs.some((r) => r.text.startsWith("Lowercase"))).toBe(true);
  });

  it.each(["a4", "letter"] as const)("leaves no page all but empty on %s", (paper) => {
    const others = (["turkish", "german", "spanish", "french", "portuguese", "indonesian", "russian"] as const).map(passage);
    for (const [name] of catalogFiles) for (const parts of [["text"], ["characters"]] as const) {
      const id = name.split(".")[0]!;
      const { pages } = sheet(id, "pangram", { parts, paper, others }, []), lowest = Math.max(...pages.at(-1)!.runs.map((r) => r.y));
      expect(lowest, `${id} ${parts[0]}, ${pages.length} pages`).toBeGreaterThan(PAPERS[paper].height / 3);
    }
  });

  it("prints the name of every weight whole", () => {
    const [page] = sheet("inter", "pangram", { parts: ["family"] }).pages;
    expect(page!.runs.map((r) => r.text)).toEqual(expect.arrayContaining(["Q100 Jxz", "Q700 Jxz"]));
  });

  it("makes only the pages asked for, and none of a family the font does not have", () => {
    expect(sheet("inter", "pangram", { parts: ["sizes", "family"] }).pages.map(partOf)).toEqual(["Sizes", "Weights"]);
    expect(sheet("inter", "pangram", { parts: ["sizes", "family"] }, []).pages.map(partOf)).toEqual(["Sizes"]);
  });

  it("leaves out a language the font has no letters for", () => {
    const texts = (id: string) => sheet(id, "pangram", { parts: ["text"] }).pages.flatMap((p) => p.runs.map((r) => r.text));
    expect(texts("inter")).toContain("russian");
    expect(texts("big-shoulders")).not.toContain("russian");
    expect(texts("big-shoulders")).toContain("turkish");
  });

  it("breaks a word too long for the line", () => {
    const { pages, fonts } = sheet("inter", "pangram", { parts: ["sizes", "text"], line: "W".repeat(90), passage: { name: "x", lang: "en", text: "M".repeat(400) }, others: [] }), end = ends(fonts);
    for (const r of pages.flatMap((p) => p.runs)) expect(end(r)).toBeLessThanOrEqual(PAPERS.a4.width - 39.9);
    expect(pages[1]!.runs.filter((r) => r.size === 20).map((r) => r.text).join("")).toBe("M".repeat(400));
  });
});

/** A PDF read back by its own cross-reference table: each object's text, and its stream unpacked. */
async function read(pdf: Uint8Array) {
  const text = Array.from(pdf, (b) => String.fromCharCode(b)).join(""), from = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  expect(text.slice(from, from + 5)).toBe("xref\n");
  const rows = text.slice(from).match(/\d{10} 00000 n /g)!, out: { head: string; stream: Uint8Array | null }[] = [{ head: "", stream: null }];
  for (const [i, row] of rows.entries()) {
    const at = Number(row.slice(0, 10)), body = text.slice(at, text.indexOf("endobj", at));
    expect(body.startsWith(`${i + 1} 0 obj\n`)).toBe(true);
    const start = body.indexOf("stream\n"), length = Number(/\/Length (\d+)/.exec(body)?.[1]);
    out.push({ head: start < 0 ? body : body.slice(0, start), stream: start < 0 ? null : new Uint8Array(await new Response(new Blob([pdf.slice(at + start + 7, at + start + 7 + length)]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer()) });
  }
  return out;
}
const latin = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");
const spelled = (hex: string) => String.fromCharCode(...hex.match(/.{4}/g)!.map((h) => parseInt(h, 16)));

describe("a PDF of them", () => {
  it("holds text that can be read back, and the fonts' own outlines", async () => {
    const { pages, fonts, fonts: [main] } = sheet("fraunces", "turkish"), objects = await read(await pdfOf({ ...PAPERS.a4, title: "Yazı «1»", lang: "tr", fonts, pages }));
    const kids = [...objects[2]!.head.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
    expect(kids).toHaveLength(pages.length);
    expect(spelled(/\/Title <FEFF([0-9A-F]+)>/.exec(objects[3]!.head)![1]!)).toBe("Yazı «1»");

    const maps = fonts.map((_, i) => new Map([...latin(objects[4 + i * 5 + 4]!.stream!).matchAll(/^<([0-9A-F]{4})> <([0-9A-F]+)>$/gm)].map((m) => [m[1]!, spelled(m[2]!)])));
    for (const [i, kid] of kids.entries()) {
      const lines = latin(objects[kid + 1]!.stream!).split("\n").filter((l) => l.includes(" BT ")).map((l) => [...l.matchAll(/<([0-9A-F]{4})>/g)].map((m) => maps[Number(/\/F(\d+)/.exec(l)![1])]!.get(m[1]!) ?? "").join(""));
      expect(lines).toEqual(pages[i]!.runs.filter((r) => r.glyphs.length).map((r) => r.text));
    }
    const kept = readTables(objects[4 + 3]!.stream!), was = readTables(main!), gid = glyphMap(was.get("cmap")!).get("ğ".codePointAt(0)!)!;
    expect(kept.has("GSUB")).toBe(false);
    expect(outline(kept, gid)).toEqual(outline(was, gid));
  });

  it("copies x́ x x̀ as it was typed", async () => {
    const line = "x\u0301 x x\u0300", { pages, fonts } = sheet("fraunces", "pangram", { parts: ["sizes"], line });
    const objects = await read(await pdfOf({ ...PAPERS.a4, title: "x", lang: "en", fonts, pages })), page = latin(objects[4 + fonts.length * 5 + 1]!.stream!);
    const copied = [...page.matchAll(/ActualText <FEFF([0-9A-F]+)> >> BDC\n.* BT .*\nEMC/g)].map((m) => spelled(m[1]!));
// The other lines are left letter by letter, so a part of one can still be selected.
    const sizes = pages[0]!.runs.filter((r) => r.text.startsWith(line)).length;
    expect(copied).toHaveLength(sizes);
    expect(copied.every((t) => t.startsWith(line)) && sizes > 0).toBe(true);
  });

  it("puts each letter where the shaper set it", async () => {
    const { pages, fonts } = sheet("inter", "pangram", { parts: ["sizes"], line: "AVAVA To" }), objects = await read(await pdfOf({ ...PAPERS.a4, title: "x", lang: "en", fonts, pages }));
    const wide = new Map([...objects[5]!.head.matchAll(/(\d+) \[([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])])), { em } = { em: view(readTables(fonts[0]!).get("head")!).getUint16(18) };
    const run = pages[0]!.runs.find((r) => r.font === 0)!, line = latin(objects[4 + fonts.length * 5 + 1]!.stream!).split("\n").find((l) => l.includes("/F0 "))!;
    let pen = 0;
    const places: number[] = [];
    for (const [, gid, off] of line.slice(line.indexOf("[")).matchAll(/<([0-9A-F]{4})>|(-?[\d.]+)/g)) { if (off) pen -= Number(off); else { places.push(pen); pen += wide.get(parseInt(gid!, 16))!; } }
    expect(places).toHaveLength(run.glyphs.length);
    places.forEach((x, i) => expect(x).toBeCloseTo(((run.glyphs[i]!.x - run.glyphs[0]!.x) * 1000) / em, 1));
  });
});
