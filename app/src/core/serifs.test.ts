import { describe, expect, it } from "vitest";
import { STRETCH } from "./axis";
import type { Category } from "./catalog";
import { catalogFiles, shaper } from "./fixtures";
import { glyphMap } from "./cmap";
import { glyphData, parseGlyph, segments, type Glyph } from "./glyf";
import { readGsub, substitutes } from "./gsub";
import { drawAxis } from "./masters";
import { removal } from "./serifs";
import { readTables, tagAt, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { variableGlyph } from "./variation";

const SERF = { tag: "SERF", min: -100, default: 0, max: 0 };
const SERIF_FONTS: readonly [string, Category][] = [["literata", "serif"], ["fraunces", "serif"], ["playfair", "serif"], ["newsreader", "serif"], ["montagu-slab", "slab"]];
const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];

/** The font as the preview opens it: the Serifs axis drawn by `removal`, then every other axis stretched. */
function withSerifs(id: string, category: Category): Uint8Array {
  const source = file(id);
  return stretchFont(drawAxis(source, SERF, removal(readTables(source), category)!), STRETCH, [SERF.tag]).bytes;
}

/** The lightest, middle and heaviest weight the font was drawn with. */
function weights(font: Uint8Array): number[] {
  const fvar = readTables(font).get("fvar")!, v = view(fvar), at = v.getUint16(4), size = v.getUint16(10);
  const k = Array.from({ length: v.getUint16(8) }, (_, i) => i).find((i) => tagAt(fvar, at + i * size) === "wght")!;
  const min = v.getInt32(at + k * size + 4) / 65536, max = v.getInt32(at + k * size + 12) / 65536;
  return [min, Math.round((min + max) / 2), max];
}

/** Where a horizontal line at `y` crosses the glyph's outline, left to right, with the way each crossing winds. */
function crossings(glyph: Glyph, y: number): [number, number][] {
  const hits: [number, number][] = [];
  for (const contour of segments(glyph)) {
    for (const s of contour) {
      const cy = s.cy ?? (s.y0 + s.y1) / 2, cx = s.cx ?? (s.x0 + s.x1) / 2;
      const a = s.y0 - 2 * cy + s.y1, b = 2 * (cy - s.y0), c = s.y0 - y;
      const roots = Math.abs(a) < 1e-9 ? [-c / b] : [-1, 1].map((sign) => (-b + sign * Math.sqrt(b * b - 4 * a * c)) / (2 * a));
      for (const t of roots) {
        if (!(t >= 0 && t < 1)) continue;
        const dy = 2 * (1 - t) * (cy - s.y0) + 2 * t * (s.y1 - cy);
        if (dy !== 0) hits.push([(1 - t) ** 2 * s.x0 + 2 * (1 - t) * t * cx + t * t * s.x1, Math.sign(dy)]);
      }
    }
  }
  return hits.sort((p, q) => p[0] - q[0]);
}

/** How much of a horizontal line at `y` the glyph fills (nonzero winding), in font units. */
function ink(glyph: Glyph, y: number): number {
  const hits = crossings(glyph, y);
  let winding = 0, filled = 0;
  hits.forEach(([x, dir], k) => {
    winding += dir;
    if (winding !== 0 && k + 1 < hits.length) filled += hits[k + 1]![0] - x;
  });
  return filled;
}

describe("removal", () => {
  it("draws no minus end for a font that is not serif or slab, or one the user opened", () => {
    const tables = readTables(file("inter"));
    expect(removal(tables, "sans")).toBeNull();
    expect(removal(tables, null)).toBeNull();
    expect(removal(readTables(file("literata")), "serif")).not.toBeNull();
  });

  // Their stems lean 16 to 17 degrees, past what an edge may; Literata's italic leans 2.
  it("draws no minus end for an italic whose stems lean too far to be found", () => {
    for (const id of ["fraunces-italic", "playfair-italic", "newsreader-italic"]) expect(removal(readTables(file(id)), "serif"), id).toBeNull();
    expect(removal(readTables(file("literata-italic")), "serif")).not.toBeNull();
  });

  // A serif widens a stem where it ends; folded, the stem is as wide there as above its foot.
  for (const [id, category] of SERIF_FONTS) {
    it(`folds ${id}'s feet and top serifs at every weight`, () => {
      const font = withSerifs(id, category), t = readTables(font), v = view(t.get("OS/2")!);
      const xh = v.getInt16(86), cap = v.getInt16(88);
      const cases: [string, number, number][] = [["I", 0.03 * xh, 0.4 * cap], ["I", cap - 0.03 * xh, 0.6 * cap], ["H", 0.03 * xh, 0.3 * cap], ["H", cap - 0.03 * xh, 0.7 * cap], ["n", 0.03 * xh, 0.3 * xh]];
      for (const wght of weights(file(id))) {
        for (const [c, end, stem] of cases) {
          const at = variableGlyph(font, c.codePointAt(0)!)!;
          const serifed = at({ wght, SERF: 0 }), folded = at({ wght, SERF: -100 });
          expect(ink(serifed, end) - ink(serifed, stem), `${c} at ${end.toFixed(0)}, wght ${wght}, Serifs 0`).toBeGreaterThan(0.1 * xh);
          expect(Math.abs(ink(folded, end) - ink(folded, stem)), `${c} at ${end.toFixed(0)}, wght ${wght}, Serifs -100`).toBeLessThan(0.02 * xh);
        }
      }
    });
  }

  // Folding at a master the font was not drawn with would turn a thin stem inside out.
  for (const [id, category] of SERIF_FONTS) {
    it(`keeps ${id}'s stems as wide as they are between their serifs`, () => {
      const font = withSerifs(id, category), xh = view(readTables(font).get("OS/2")!).getInt16(86);
      for (const c of "lnh") {
        const at = variableGlyph(font, c.codePointAt(0)!)!;
        for (const wght of weights(file(id))) {
          const serifed = at({ wght, SERF: 0 }), folded = at({ wght, SERF: -100 });
          for (const share of [0.4, 0.5]) expect(Math.abs(ink(folded, share * xh) - ink(serifed, share * xh)), `${c} at ${share} x-height, wght ${wght}`).toBeLessThanOrEqual(1);
        }
      }
    });
  }

  // A sans one keeps its flag: folded, a one would read as an l.
  for (const [id, category] of SERIF_FONTS) {
    it(`keeps ${id}'s one's flag in every form and folds its foot`, () => {
      const font = withSerifs(id, category), os2 = view(readTables(font).get("OS/2")!), xh = os2.getInt16(86), cap = os2.getInt16(88);
      const one = variableGlyph(font, 0x31)!, top = (g: Glyph) => g.points.filter((p) => p.y > cap / 2);
      for (const wght of weights(file(id))) {
        const serifed = one({ wght, SERF: 0 }), folded = one({ wght, SERF: -100 });
        expect(top(folded), `wght ${wght}`).toEqual(top(serifed));
        expect(Math.abs(ink(folded, 0.03 * xh) - ink(folded, 0.4 * cap)), `foot at wght ${wght}`).toBeLessThan(0.02 * xh);
      }
      const source = readTables(file(id)), plan = removal(source, category)!;
      for (const gid of substitutes(readGsub(source.get("GSUB")!), [glyphMap(source.get("cmap")!).get(0x31)!])) {
        const data = glyphData(source, gid), g = data && parseGlyph(data);
        if (!g || !g.ends.length) continue;
        const middle = (Math.min(...g.points.map((p) => p.y)) + Math.max(...g.points.map((p) => p.y))) / 2;
        const drawn = plan(gid, g, -1)?.(g) ?? g.points, above = (ps: readonly { x: number; y: number }[]) => ps.flatMap((p, i) => (g.points[i]!.y > middle ? [[p.x, p.y]] : []));
        expect(above(drawn), `glyph ${gid}`).toEqual(above(g.points));
      }
    });
  }

  // Fraunces n's flag tips out at about 0.88 x-heights at every weight.
  it("folds a flag's slanted top into the stem (Fraunces n)", () => {
    const font = withSerifs("fraunces", "serif"), xh = view(readTables(font).get("OS/2")!).getInt16(86);
    const n = variableGlyph(font, "n".codePointAt(0)!)!, left = (g: Glyph, y: number) => crossings(g, y)[0]![0];
    for (const wght of weights(file("fraunces"))) {
      const serifed = n({ wght, SERF: 0 }), folded = n({ wght, SERF: -100 });
      expect(left(serifed, 0.88 * xh), `wght ${wght}, Serifs 0`).toBeLessThan(left(serifed, 0.4 * xh) - 0.05 * xh);
      expect(left(folded, 0.88 * xh), `wght ${wght}, Serifs -100`).toBeGreaterThan(left(folded, 0.4 * xh) - 0.02 * xh);
    }
  });

  // At the thin weight Fraunces N's diagonal starts left of its stem, over the top serif.
  it("leaves no part of a diagonal past a folded serif (Fraunces N)", () => {
    const font = withSerifs("fraunces", "serif"), os2 = view(readTables(font).get("OS/2")!), xh = os2.getInt16(86), cap = os2.getInt16(88);
    const N = variableGlyph(font, "N".codePointAt(0)!)!, left = (g: Glyph, y: number) => crossings(g, y)[0]![0];
    for (const wght of weights(file("fraunces"))) {
      const folded = N({ wght, SERF: -100 });
      expect(left(folded, 0.99 * cap), `wght ${wght}`).toBeGreaterThan(left(folded, 0.5 * cap) - 0.02 * xh);
    }
  });

  // Literata's brackets and plus sign have stroke ends a serif search would fold.
  it("leaves brackets and signs as they are", () => {
    const font = withSerifs("literata", "serif");
    for (const c of "[]+") {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      expect(at({ SERF: -100 }).points, c).toEqual(at({ SERF: 0 }).points);
    }
  });

  it("leaves round letters, a slab j's hook and µ's bowl as they are", () => {
    const font = withSerifs("montagu-slab", "slab");
    for (const c of "oeOW") {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      expect(at({ SERF: -100 }).points, c).toEqual(at({ SERF: 0 }).points);
    }
    const j = variableGlyph(font, "j".codePointAt(0)!)!, lowest = (g: Glyph) => Math.min(...g.points.map((p) => p.y));
    expect(lowest(j({ SERF: -100 }))).toBe(lowest(j({ SERF: 0 })));
    // µ's bowl meets its descender, drawn apart, on a line inside the letter: not an arm with a spur.
    const mu = variableGlyph(font, 0xb5)!, bowl = (g: Glyph) => g.points.filter((p) => p.x < 450);
    expect(bowl(mu({ SERF: -100 }))).toEqual(bowl(mu({ SERF: 0 })));
  });

  // Ư's horn and щ's tail come back to the cap height or the baseline, but past it; j's tail ends
  // on the descender like a serif, but its tip lies well past where it comes back over the stem.
  it("leaves a horn and a descender's tail as they are (Newsreader Ư and j, Literata щ)", () => {
    const cases: [string, number, (y: number, cap: number) => boolean][] = [["newsreader", 0x1af, (y, cap) => y > cap], ["literata", 0x449, (y) => y < 0], ["newsreader", 0x6a, (y) => y < -300]];
    for (const [id, code, past] of cases) {
      const font = withSerifs(id, "serif"), cap = view(readTables(font).get("OS/2")!).getInt16(88), at = variableGlyph(font, code)!;
      for (const wght of weights(file(id))) {
        const serifed = at({ wght, SERF: 0 }), outside = (g: Glyph) => g.points.filter((_, i) => past(serifed.points[i]!.y, cap));
        expect(outside(at({ wght, SERF: -100 })), `${id} wght ${wght}`).toEqual(outside(serifed));
      }
    }
  });

  // Playfair я's leg leaves its bowl's flat bottom and stands on the baseline, like a long spur; ц
  // draws its right stem's lower half as a contour of its own, standing on the baseline under a
  // flat line halfway up.
  it("leaves a leg and a stem's lower half as they are (Playfair я, ц)", () => {
    const font = withSerifs("playfair", "serif"), xh = view(readTables(font).get("OS/2")!).getInt16(86);
    const ya = variableGlyph(font, 0x44f)!, tse = variableGlyph(font, 0x446)!, left = (g: Glyph, y: number) => crossings(g, y)[0]![0];
    for (const wght of weights(file("playfair"))) {
      for (const share of [0.1, 0.3]) expect(Math.abs(left(ya({ wght, SERF: -100 }), share * xh) - left(ya({ wght, SERF: 0 }), share * xh)), `я, wght ${wght} at ${share} x-height`).toBeLessThanOrEqual(1);
      expect(Math.abs(ink(tse({ wght, SERF: -100 }), 0.4 * xh) - ink(tse({ wght, SERF: 0 }), 0.4 * xh)), `ц, wght ${wght}`).toBeLessThanOrEqual(1);
    }
  });

  // Playfair's small-cap f draws its bar as a contour of its own (its second), meeting the stem on
  // a line inside the letter: that line is no arm, and the bar's top is no spur.
  it("leaves a bar drawn apart from its stem as it is (Playfair small-cap f)", async () => {
    const font = file("playfair"), source = readTables(font), gid = Number((await shaper(font))("f", "en", ["smcp"]).split("@")[0]);
    const g = parseGlyph(glyphData(source, gid)!)!;
    const bar = (ps: readonly { x: number; y: number }[]) => ps.slice(g.ends[0]! + 1, g.ends[1]! + 1).map((p) => [p.x, p.y] as const);
    const xs = bar(g.points).map(([x]) => x), ys = bar(g.points).map(([, y]) => y);
    expect(xs).toHaveLength(4);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2 * (Math.max(...ys) - Math.min(...ys)));
    const drawn = removal(source, "serif")!(gid, g, -1)?.(g) ?? g.points;
    expect(bar(drawn)).toEqual(bar(g.points));
  });

  // Montagu Q's tail is a loop: its hole sits past a stroke's flat top like the notch of a wedge spur.
  it("leaves a looped tail open (Montagu Q)", () => {
    const Q = variableGlyph(withSerifs("montagu-slab", "slab"), "Q".codePointAt(0)!)!;
    for (const wght of weights(file("montagu-slab"))) expect(Q({ wght, SERF: -100 }).points, `wght ${wght}`).toEqual(Q({ wght, SERF: 0 }).points);
  });
});
