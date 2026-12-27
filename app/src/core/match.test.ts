/// <reference types="vite/client" />
import { beforeAll, describe, expect, it } from "vitest";
import decompress from "woff2-encoder/decompress";
import data from "../catalog.json";
import own from "../own.json";
import { withSynthetic } from "./axis";
import { parseCatalog } from "./catalog";
import type { Gray } from "./handwriting";
import { lettersIn, match, shapesOnly, told, wordPath, type Candidate } from "./match";
import { withOwnFonts } from "./library";
import { inkIn, type Ink } from "./trace";

/** The catalog's small files, which the page searches in too. */
const files = import.meta.glob<string>("../../public/catalog/*/*-first.*.woff2", { query: "?inline", import: "default", eager: true });
const IDS = ["inter", "nunito", "playfair", "big-shoulders", "jetbrains-mono", "kite-parade"];
const catalog = withOwnFonts(parseCatalog(data), own).fonts;
let fonts: Candidate[] = [];
const of = (id: string) => fonts.find((f) => f.id === id)!;

async function small(id: string): Promise<Candidate> {
  const file = Object.entries(files).find(([path]) => path.includes(`/${id}-first.`))![1], axes = withSynthetic(catalog.find((f) => f.id === id)!.axes, false);
  return { id, axes, font: shapesOnly((await decompress(Uint8Array.from(atob(file.slice(file.indexOf(",") + 1)), (c) => c.charCodeAt(0)))).slice(), axes) };
}

beforeAll(async () => {
  fonts = await Promise.all(IDS.map(small));
});

/** A word drawn by a font as a picture, `size` pixels to the em, its letters `room` further apart. */
function picture(id: string, text: string, values: Readonly<Record<string, number>>, { size = 90, light = false, room = 6 } = {}): Gray {
  const words = [...text].map((c) => wordPath(of(id).font, c, values)), k = size / 1000, width = Math.ceil(words.reduce((sum, w) => sum + w.width * k + room, 0)) + size, height = Math.ceil(size * 1.6), ink = new Float32Array(width * height);
  let pen = size / 2;
  for (const word of words) {
    const lines = word.path.split("M").filter(Boolean).flatMap((ring) => { const p = ring.split("L").map((q) => q.split(" ").map(Number) as [number, number]); return p.slice(1).map((b, i) => [...p[i]!, ...b] as const); });
    for (let y = 0; y < height; y++) for (let part = 0; part < 4; part++) {
      const at = (y + (part + 0.5) / 4 - size * 1.1) / k, cross = lines.filter(([, a, , b]) => a <= at !== b <= at).map(([x0, y0, x1, y1]) => ({ x: pen + (x0 + ((at - y0) * (x1 - x0)) / (y1 - y0)) * k, way: y1 > y0 ? 1 : -1 })).sort((a, b) => a.x - b.x);
      let wind = 0;
      cross.forEach((c, i) => { wind += c.way; if (wind && cross[i + 1]) for (let x = Math.floor(c.x); x < cross[i + 1]!.x; x++) ink[y * width + x]! += Math.max(0, Math.min(x + 1, cross[i + 1]!.x) - Math.max(x, c.x)) / 4; });
    }
    pen += word.width * k + room;
  }
  return { width, height, data: Uint8Array.from(ink, (v) => (light ? 30 + 200 * Math.min(1, v) : 235 - 200 * Math.min(1, v))) };
}
const read = (g: Gray): Ink => inkIn(g)!;
const search = (g: Gray, text: string) => { const ink = read(g); return match(ink, told(ink, lettersIn(ink), text, fonts[0]!.font), fonts); };

describe("the font nearest to a word in a picture", () => {
  it("is the one it was drawn with, at the same Weight", () => {
    const [first, second] = search(picture("nunito", "Bakery", { wght: 700 }), "Bakery");
    expect(first!.id).toBe("nunito");
    expect(first!.off).toBeLessThan(0.06);
    expect(second!.off).toBeGreaterThan(1.5 * first!.off);
    expect(Math.abs(first!.values.wght! - 700)).toBeLessThan(40);
  });

  it("is found by light letters on a dark ground, narrowed and slanted by Fontbend's own sliders", () => {
    const [first] = search(picture("inter", "Quartz", { wght: 500, wdth: 85, slnt: -9 }, { light: true }), "Quartz");
    expect(first!.id).toBe("inter");
    expect(Math.abs(first!.values.wdth! - 85)).toBeLessThan(5);
    expect(Math.abs(first!.values.slnt! + 9)).toBeLessThan(2);
  });

  it("is found when it has one weight, which Fontbend made bolder", () => {
    const [first] = search(picture("kite-parade", "Harbour", { wght: 700 }), "Harbour");
    expect(first!.id).toBe("kite-parade");
    expect(Math.abs(first!.values.wght! - 700)).toBeLessThan(60);
  });

  it("is looked for among every font with a first look, as one that fails would end the search", async () => {
    const ink = read(picture("inter", "l", {})), all = await Promise.all(catalog.filter((f) => f.firstLook).map((f) => small(f.id)));
    expect(match(ink, told(ink, lettersIn(ink), "l", fonts[0]!.font), all).length).toBe(all.length);
  }, 90_000);

  it("is found in a small picture", () => {
    expect(search(picture("playfair", "Harbour", { wght: 600 }, { size: 40 }), "Harbour")[0]!.id).toBe("playfair");
  });

  it("leaves out fonts without one of the letters, and says how far it is", () => {
    const heard: number[] = [], ink = read(picture("inter", "ab", {})), shapes = told(ink, lettersIn(ink), "aб", fonts[0]!.font);
    expect(match(ink, shapes, fonts, (share) => heard.push(share))).toEqual([]);
    expect(heard).toEqual([...heard].sort((a, b) => a - b));
  });
});

describe("the letters of a picture", () => {
  it("come in reading order with their dots, line by line", () => {
    const one = picture("inter", "ij!", {}), two = picture("inter", "ab", {}), width = Math.max(one.width, two.width), data = new Uint8Array(width * (one.height + two.height)).fill(235);
    [one, two].forEach((g, i) => { for (let y = 0; y < g.height; y++) data.set(g.data.subarray(y * g.width, (y + 1) * g.width), (y + i * one.height) * width); });
    const seen = lettersIn(read({ width, height: one.height + two.height, data }));
    expect(seen.map((s) => s.which.length)).toEqual([2, 2, 2, 1, 1]);
    expect(seen.map((s) => s.box.t > one.height)).toEqual([false, false, false, true, true]);
  });

  it("are shared out where letters touch", () => {
    const ink = read(picture("inter", "Marble", { wght: 900 }, { room: -14 })), seen = lettersIn(ink), shapes = told(ink, seen, "Marble", fonts[0]!.font);
    expect(seen.length).toBeLessThan(6);
    expect(shapes.length).toBe(seen.length);
    expect(shapes.map((s) => s.chars).join("")).toBe("Marble");
  });

  it("are put together where one is in pieces", () => {
    const g = picture("inter", "HOH", { wght: 300 }), { box } = lettersIn(read(g))[0]!, data = g.data.slice();
    // The first H loses the middle of its bar.
    for (let y = 0; y < g.height; y++) for (let x = Math.round((box.l + box.r) / 2) - 4; x < (box.l + box.r) / 2 + 4; x++) data[y * g.width + x] = 235;
    const ink = read({ ...g, data }), seen = lettersIn(ink), shapes = told(ink, seen, "H O H", fonts[0]!.font);
    expect(seen.length).toBe(4);
    expect(shapes.map((s) => s.chars)).toEqual(["H", "O", "H"]);
    expect(shapes[0]!.seen.which.length).toBe(2);
  });

  it("are none where nothing is said", () => {
    const ink = read(picture("inter", "ab", {}));
    expect(told(ink, lettersIn(ink), "  ", fonts[0]!.font)).toEqual([]);
    expect(told(ink, [], "ab", fonts[0]!.font)).toEqual([]);
  });
});
