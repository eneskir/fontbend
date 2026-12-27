import { describe, expect, it } from "vitest";
import { HAND_LANGS, handKeys, handPages, keysOf, OLD_PAGES, pageNumber } from "./handSheets";
import { HAND_LINES, handBox, readPage, SHEET, templateSvg, type Gray } from "./handwriting";
import { charName } from "./draw";
import { paper, photo, printed, WRITTEN } from "./handPaper.fixture";
import { GROUPS } from "./charcheck";
import { variantKey } from "./variants";

/** The extent of an outline's points, in thousandths of an em. */
const extent = (d: string) => {
  const n = [...d.matchAll(/-?\d+/g)].map((m) => +m[0]), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), contours: d.split("M").length - 1 };
};

describe("Handwriting template", () => {
  it("asks for every letter of a language once, in both cases", () => {
    const names = { Czech: "cs", French: "fr", German: "de", Polish: "pl", Portuguese: "pt", Spanish: "es", Turkish: "tr" } as const;
    for (const [name, lang] of Object.entries(names)) {
      const keys = handKeys(lang, 1);
      expect([name, GROUPS.find((g) => g.name === name)!.letters.filter((c) => /\p{L}/u.test(c) && !keys.includes(c))]).toEqual([name, []]);
    }
    for (const lang of HAND_LANGS) {
      const keys = handKeys(lang, 3);
      expect([lang, new Set(keys).size]).toEqual([lang, keys.length]);
      expect([lang, keys.filter((k) => [...charName(k)].length !== 1 && !/^. \(\d\)$/u.test(charName(k)))]).toEqual([lang, []]);
      expect([lang, handKeys(lang, 1).filter((k) => k !== k.normalize("NFC"))]).toEqual([lang, []]);
    }
  });

  it("adds the small letters once more for each sample, on the same pages", () => {
    const once = handKeys("pt", 1), three = handKeys("pt", 3);
    expect(three.slice(0, once.length)).toEqual(once);
    expect(three.slice(once.length, once.length + 2)).toEqual([variantKey("a", 1), variantKey("b", 1)]);
    expect(three).toContain(variantKey("ã", 2));
    expect(["en", "pt"].map((l) => ([1, 3] as const).map((n) => handPages(l, n).length))).toEqual([[2, 3], [2, 3]]);
  });

  it("numbers every page of every language on its own", () => {
    const seen = new Map<number, string>();
    for (const lang of HAND_LANGS) handPages(lang, 3).forEach((keys, page) => {
      const n = pageNumber(lang, page);
      expect(seen.has(n)).toBe(false);
      expect(n).toBeLessThan(512);
      seen.set(n, lang);
      expect(keysOf(n)).toEqual(keys);
    });
  });

  it("keeps its boxes between the corner squares", () => {
    const { x, y } = handBox(62);
    expect(x + HAND_LINES.width).toBeLessThan(SHEET.width);
    expect(y + HAND_LINES.height).toBeLessThan(SHEET.height - 10);
  });

  it("escapes the words printed on it", () => {
    expect(templateSvg("en", 1, 0, "<b>", "&")).not.toContain("<b>");
  });
});

describe("Reading a written page", () => {
  // A phone held a little off square: the page tilted, nearer at the bottom.
  const tilted = [{ x: 250, y: 190 }, { x: 1260, y: 230 }, { x: 1310, y: 1790 }, { x: 190, y: 1720 }];

  it("finds the page in a tilted, unevenly lit photo and keeps each letter's size and place on the line", () => {
    const read = readPage(photo(paper(0, WRITTEN), 1500, 2000, tilted));
    if (!read.ok) throw new Error(read.problem);
    expect(read.keys).toEqual(handPages("en", 3)[0]);
    const O = extent(read.outlines.O!.d), l = extent(read.outlines.l!.d), i = extent(read.outlines.i!.d), g = extent(read.outlines.g!.d);
    // Baseline at 0 and cap height at 700, within 20 units (a third of a millimetre on paper).
    for (const e of [O, l]) { expect(Math.abs(e.minY)).toBeLessThan(20); expect(Math.abs(e.maxY - 700)).toBeLessThan(20); }
    expect(O.contours).toBe(2);
    expect(i.contours).toBe(2);
    expect(Math.abs(i.minY)).toBeLessThan(20);
    expect(g.minY).toBeLessThan(-150);
    expect(Math.abs(O.minX - 50)).toBeLessThan(3);
    expect(read.outlines.A).toBeUndefined();
    expect(read.empty).toContain("A");
    expect(read.touching).toEqual([]);
  });

  it("reads the second page turned upside down, small marks included", () => {
    const upsideDown = [tilted[2]!, tilted[3]!, tilted[0]!, tilted[1]!];
    const read = readPage(photo(paper(1, { ",": WRITTEN["."]! }), 1500, 2000, upsideDown, 7));
    if (!read.ok) throw new Error(read.problem);
    expect(read.keys).toEqual(handPages("en", 3)[1]);
    expect(Object.keys(read.outlines)).toEqual([","]);
    const dot = extent(read.outlines[","]!.d);
    expect(dot.contours).toBe(1);
    expect(Math.abs(dot.minY)).toBeLessThan(20);
  });

  it("reads a language's own letters and a second sample of one", () => {
    const written = { "ã": WRITTEN.O!, [variantKey("l", 1)]: WRITTEN.l!, [variantKey("i", 2)]: WRITTEN.i! };
    const taken = [0, 1, 2].flatMap((page) => {
      const read = readPage(photo(paper(page, written, "pt"), 1200, 1600, [{ x: 100, y: 120 }, { x: 1080, y: 100 }, { x: 1100, y: 1460 }, { x: 120, y: 1480 }], page + 3));
      if (!read.ok) throw new Error(read.problem);
      expect(read.keys).toEqual(handPages("pt", 3)[page]);
      return Object.keys(read.outlines);
    });
    expect(taken.sort()).toEqual(Object.keys(written).sort());
  });

  it("still reads a page of the first sheets, with boxes for signs that are made now", () => {
    // The second French page as it was printed.
    const keys = [..."vwxyzàâæçéèêëîïôœùûüÿ0123456789.,:;!?'\"-()&@#%$€/+=*«»", ...[..."abcdefghi"].map((c) => variantKey(c, 1))];
    const written = { ":": WRITTEN.i!, "=": WRITTEN.x!, ")": WRITTEN.l!, "é": WRITTEN.O!, [variantKey("i", 1)]: WRITTEN.i! };
    const read = readPage(photo(printed(keys, 5 * 16 + 1, written), 1500, 2000, tilted));
    if (!read.ok) throw new Error(read.problem);
    expect(read.keys).toEqual(keys);
    expect(Object.keys(read.outlines).sort()).toEqual(Object.keys(written).sort());
  });

  it("still reads the pages printed before the languages came", () => {
    // The two pages as they were: three code boxes, the page's number in them, and 48 boxes in rows of six.
    const old = (page: number, at: number) => (x: number, y: number) => {
      const square = (l: number, t: number, size: number) => x >= l && x <= l + size && y >= t && y <= t + size;
      if (x < -12 || y < -12 || x > SHEET.width + 12 || y > SHEET.height + 12) return 90;
      if (square(0, 0, 10)) return square(3, 3, 4) ? 235 : 25;
      if (square(174, 0, 10) || square(174, 240, 10) || square(0, 240, 10) || square(page ? 89 : 96.5, 2, 6)) return 25;
      const u = x - (7 + (at % 6) * 29), v = y - (18 + Math.floor(at / 6) * 27);
      return u >= 11.8 && u <= 13.2 && v >= 5 && v <= 17 ? 30 : 235;
    };
    for (const [page, c] of [[0, "l"], [1, "ş"]] as const) {
      const read = readPage(photo(old(page, OLD_PAGES[page]!.indexOf(c)), 1200, 1600, [{ x: 100, y: 120 }, { x: 1080, y: 100 }, { x: 1100, y: 1460 }, { x: 120, y: 1480 }]));
      if (!read.ok) throw new Error(read.problem);
      expect(read.keys).toEqual(OLD_PAGES[page]);
      expect(Object.keys(read.outlines)).toEqual([c]);
      const e = extent(read.outlines[c]!.d);
      expect(Math.abs(e.minY)).toBeLessThan(20);
      expect(Math.abs(e.maxY - 700)).toBeLessThan(20);
    }
  });

  it("says so when there is no page", () => {
    const blank: Gray = { width: 400, height: 300, data: new Uint8Array(400 * 300).fill(200) };
    expect(readPage(blank)).toEqual({ ok: false, problem: "notFound" });
  });
});
