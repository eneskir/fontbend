import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import { describe, expect, it } from "vitest";
import { catalogFiles } from "../core/fixtures";
import { loadShaper } from "../core/shaper";
import { shapesOf } from "../core/shapes";
import { look } from "./look";

const inter = catalogFiles.find(([n]) => n.startsWith("inter."))![1];
const shape = await loadShaper(initShaper);
/** The share of pixels that are not white in some rows. */
const dark = (p: ReturnType<typeof look>["pixels"], from: number, to: number) => { let n = 0; for (let y = from; y < to; y++) for (let x = 0; x < p.width; x++) if (p.at(x, y)[0] < 128) n++; return n / ((to - from) * p.width); };

describe("a picture of a font", () => {
  it("grows with what it is asked to show", () => {
    const plain = look(shape, inter, {}).pixels, text = look(shape, inter, { text: ["Pier 7", "Harbor Lane"] }).pixels, large = look(shape, inter, { letters: ["R", "a"] });
    expect(text.height).toBeGreaterThan(plain.height + 200);
    expect(large.pixels.height).toBeGreaterThan(plain.height + 400);
    expect(dark(text, 0, text.height)).toBeGreaterThan(0.03);
    expect(large.lines[0]).toBe(0);
    expect(large.lines.length).toBe(3);
  });

  it("shows a whole alphabet large in little more room than a few letters", () => {
    const high = (letters: string) => look(shape, inter, { letters: [...letters] }).pixels.height - look(shape, inter, {}).pixels.height;
    expect(high("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")).toBeLessThan(high("AB") * 2);
    // Letters that go below the line keep clear of the row after them.
    expect(high("gggg")).toBeGreaterThan(high("nnnn") + 20);
  });

  it("marks the points a letter was drawn with", () => {
    const l = shapesOf({ d: "M100 0L100 700L500 700L500 0Z", advance: 600 })!, blue = (p: ReturnType<typeof look>["pixels"]) => { let n = 0; for (let y = 0; y < 700; y++) for (let x = 0; x < p.width; x++) { const [r, g, b] = p.at(x, y); if (b > r + 80 && b >= g) n++; } return n; };
    expect(blue(look(shape, inter, { letters: ["H"], shapes: () => l.shapes }).pixels)).toBeGreaterThan(4 * 16); // four points, each a ring some pixels wide
    expect(blue(look(shape, inter, { letters: ["H"] }).pixels)).toBe(0);
  });

  it("marks no point where two shapes run into each other", () => {
    const box = (l: number, r: number) => ({ ink: "add" as const, nodes: [{ x: l, y: 0 }, { x: l, y: 700 }, { x: r, y: 700 }, { x: r, y: 0 }] });
    const count = (shapes: ReturnType<typeof box>[]) => { const p = look(shape, inter, { letters: ["H"], shapes: () => shapes }).pixels; let n = 0; for (let y = 0; y < 700; y++) for (let x = 0; x < p.width; x++) { const [r, , b] = p.at(x, y); if (b > r + 80) n++; } return n; };
    expect(count([box(100, 300), box(200, 500)])).toBe(count([box(100, 500)]));
  });

  it("sets each line of a text with line breaks on its own", () => {
    const high = (text: string[]) => look(shape, inter, { text }).pixels.height;
    expect(high(["Pier 7\n\nHarbor Lane"])).toBe(high(["Pier 7", "Harbor Lane"]));
  });

  it("shows the text it is given at the reading sizes too", () => {
    const high = (small: number[], text: string[]) => look(shape, inter, { small, text }).pixels.height;
    expect(high([18], ["Pier 7"]) - high([], ["Pier 7"])).toBeGreaterThan(high([18], []) - high([], []) + 18);
  });

  it("keeps a long line inside the picture", () => {
    const p = look(shape, inter, { text: ["W".repeat(60)] }).pixels;
    for (let y = 0; y < p.height; y++) expect(p.at(p.width - 10, y)[0]).toBe(255);
  });

  it("shows nothing but a pair when asked for it alone, and large", () => {
    const only = look(shape, inter, { text: ["AV"], only: true }).pixels, all = look(shape, inter, { text: ["AV"] }).pixels;
    const tall = (p: typeof only) => { let run = 0, most = 0; for (let y = 0; y < p.height; y++) { run = dark(p, y, y + 1) > 0 ? run + 1 : 0; most = Math.max(most, run); } return most; };
    expect(tall(only)).toBeGreaterThan(tall(all) * 3);
    expect(only.height).toBeLessThan(all.height + 100);
    expect(only.height).toBeLessThan(tall(only) * 2.4);
  });
});
