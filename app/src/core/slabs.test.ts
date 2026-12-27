import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { STRETCH } from "./axis";
import type { Category } from "./catalog";
import { glyphMap } from "./cmap";
import { catalogFiles, crossings, weights } from "./fixtures";
import { glyphData, parseGlyph, type Glyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { advanceOffset, fvarTags, lsbOffset } from "./newaxes";
import { SERF } from "./axis";
import { serifs } from "./serifs";
import { findSlabs, slabCopies, slabDrawing } from "./slabs";
import { readTables, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { variableGlyph } from "./variation";

const hb = await loadInstancer(await initWasm({}));
const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];

/** The font as the preview opens it: the Serifs axis drawn, then every other axis stretched. Built once per font
 *  and category, since several tests read the same font. */
const built = new Map<string, Uint8Array>();
const withSlabs = (id: string, category: Category = "sans") => {
  const key = `${id} ${category}`;
  if (!built.has(key)) built.set(key, stretchFont(serifs(file(id), category), STRETCH, [SERF.tag]).bytes);
  return built.get(key)!;
};

/** The stretches of a horizontal line at `y` the glyph fills (nonzero winding), as [from, to]. */
function runs(glyph: Glyph, y: number): [number, number][] {
  const out: [number, number][] = [];
  let winding = 0;
  crossings(glyph, y).forEach(([x, dir], k, all) => {
    const was = winding;
    winding += dir;
    if (was === 0 && winding !== 0) out.push([x, x]);
    else if (was !== 0 && winding === 0) out.at(-1)![1] = x;
    if (k === all.length - 1 && winding !== 0) out.pop();
  });
  return out;
}
const ink = (g: Glyph, y: number) => runs(g, y).reduce((n, [a, b]) => n + b - a, 0);

// Inter cuts its stems flat, Nunito rounds them, Big Shoulders is narrow and Commissioner's heavy
// weight tightly spaced.
const SANS = ["inter", "nunito", "big-shoulders", "commissioner"];

describe("slabs", () => {
  for (const id of SANS) {
    // An i is a composite of a dotless i and its dot; Nunito's l ends in a tail.
    it(`gives ${id}'s H, I, n, ı slab feet and H, I, ı, l slab tops at every weight`, () => {
      const font = withSlabs(id), os2 = view(readTables(font).get("OS/2")!), xh = os2.getInt16(86), cap = os2.getInt16(88);
      // A line just inside each end, and one across the stems.
      const cases: [string, number, number][] = [["H", 1, 0.3 * cap], ["I", 1, 0.5 * cap], ["n", 1, 0.3 * xh], ["ı", 1, 0.5 * xh], ["H", cap - 1, 0.7 * cap], ["I", cap - 1, 0.5 * cap], ["ı", xh - 1, 0.5 * xh]];
      for (const wght of weights(file(id))) {
        for (const [c, end, stem] of cases) {
          const at = variableGlyph(font, c.codePointAt(0)!)!, plain = at({ wght, SERF: 0 }), slabbed = at({ wght, SERF: 100 });
          const where = `${c} at ${end}, wght ${wght}`;
          expect(ink(slabbed, end) - ink(slabbed, stem), where).toBeGreaterThan(0.02 * xh);
          expect(ink(slabbed, stem), where).toBeCloseTo(ink(plain, stem), 3);
        }
        // Commissioner cuts its l's top on a slant, as a t's: a slab would sit on one corner.
        if (id === "commissioner") continue;
        const l = variableGlyph(font, "l".codePointAt(0)!)!, top = (g: Glyph) => Math.max(...g.points.map((p) => p.y)) - 1;
        expect(ink(l({ wght, SERF: 100 }), top(l({ wght, SERF: 0 }))) - ink(l({ wght, SERF: 100 }), 0.5 * xh), `l's top, wght ${wght}`).toBeGreaterThan(0.02 * xh);
      }
    });
  }

  // Each slab is a contour of its own, on the stem's end and with no area until the axis moves it.
  for (const id of SANS) {
    it(`draws ${id} as before at Serifs 0`, () => {
      const plain = stretchFont(file(id), STRETCH).bytes, font = withSlabs(id);
      for (const c of "HnlıEdkpmb1") {
        const was = variableGlyph(plain, c.codePointAt(0)!), now = variableGlyph(font, c.codePointAt(0)!);
        expect(now === null, c).toBe(was === null);
        if (!was || !now) continue;
        for (const wght of weights(file(id))) {
          const a = was({ wght }), b = now({ wght, SERF: 0 });
          expect(b.points.slice(0, a.points.length), `${c} wght ${wght}`).toEqual(a.points);
          for (const y of [1, 0.5 * a.points.reduce((m, p) => Math.max(m, p.y), 0)]) expect(ink(b, y), `${c} wght ${wght} at ${y}`).toBeCloseTo(ink(a, y), 6);
        }
      }
    });
  }

  // Two slabs facing each other each take less than half the room between their stems.
  for (const id of SANS) {
    it(`keeps ${id}'s slabs apart where two meet across a counter`, () => {
      const font = withSlabs(id), xh = view(readTables(font).get("OS/2")!).getInt16(86);
      const cap = view(readTables(font).get("OS/2")!).getInt16(88);
      for (const [c, stem] of [["n", 0.3 * xh], ["m", 0.3 * xh], ["h", 0.3 * xh], ["H", 0.3 * cap]] as const) {
        const at = variableGlyph(font, c.codePointAt(0)!)!;
        for (const wght of weights(file(id))) {
          const g = at({ wght, SERF: 100 }), feet = runs(g, 1), stems = runs(g, stem);
          expect(feet.length, `${c} wght ${wght}`).toBe(stems.length);
          feet.slice(1).forEach(([from], k) => expect(from - feet[k]![1], `${c} wght ${wght}, gap ${k}`).toBeGreaterThan(0));
        }
      }
    });
  }

  // A slab takes at most half the room between its stem and the glyph's side, at every weight, so
  // the slabs of two letters side by side never meet. The weight moves the sides, so each weight's.
  for (const [name, bytes] of catalogFiles) {
    it(`keeps ${name}'s slabs within half the room to the glyph's sides`, () => {
      const font = serifs(bytes, "sans");
      for (const wght of fvarTags(bytes).includes("wght") ? weights(bytes) : [null]) {
        // The ink's left and right ends, and the glyph's origin and advance, in a static instance.
        const sides = (serif: number) => {
          const t = readTables(hb.instance(font, { ...(wght !== null && { wght }), SERF: serif })), cmap = glyphMap(t.get("cmap")!), hmtx = view(t.get("hmtx")!), hhea = t.get("hhea")!;
          return [..."HIınmhl"].map((c) => {
            const g = cmap.get(c.codePointAt(0)!)!, data = glyphData(t, g)!, xs = parseGlyph(data)!.points.map((p) => p.x);
            const origin = view(data).getInt16(2) - hmtx.getInt16(lsbOffset(hhea, g)), advance = hmtx.getUint16(advanceOffset(hhea, g));
            return { c, left: Math.min(...xs) - origin, right: origin + advance - Math.max(...xs) };
          });
        };
        // Ink already past the side (an italic's overhang) gets no slab there.
        const plain = sides(0), half = (room: number) => Math.min(room, room / 2) - 1;
        sides(100).forEach(({ c, left, right }, k) => {
          expect(left, `${c} wght ${wght}`).toBeGreaterThanOrEqual(half(plain[k]!.left));
          expect(right, `${c} wght ${wght}`).toBeGreaterThanOrEqual(half(plain[k]!.right));
        });
      }
    });
  }

  it("draws thin slabs at the thin weight and thick ones at the heavy weight", () => {
    for (const id of SANS) {
      const font = withSlabs(id), xh = view(readTables(font).get("OS/2")!).getInt16(86);
      const H = variableGlyph(font, "H".codePointAt(0)!)!, w = weights(file(id)), thin = w[0]!, heavy = w[2]!;
      // How far up from the baseline the foot stays wider than the stem.
      const thickness = (wght: number) => {
        const g = H({ wght, SERF: 100 }), stem = ink(g, 0.3 * xh);
        let y = 1;
        while (ink(g, y) > stem + 1) y++;
        return y;
      };
      expect(thickness(thin), id).toBeGreaterThan(1);
      expect(thickness(heavy), id).toBeGreaterThan(2 * thickness(thin));
    }
  });

  // Recursive rounds one corner of a stem's end and not the other, so its sides end at two heights.
  it("finds a stem end whose corners are rounded (Recursive)", () => {
    const font = withSlabs("recursive"), cap = view(readTables(font).get("OS/2")!).getInt16(88);
    const H = variableGlyph(font, "H".codePointAt(0)!)!;
    for (const wght of weights(file("recursive"))) for (const y of [1, cap - 1]) expect(ink(H({ wght, SERF: 100 }), y) - ink(H({ wght, SERF: 100 }), 0.3 * cap), `wght ${wght} at ${y}`).toBeGreaterThan(0);
  });

  // A font from a file may leave a curve's lowest point unmarked: here a 100 wide stem's foot is one
  // curve dipping to y 0 between on-curve points at y 50.
  it("puts a slab on a curve's lowest point when no on-curve point marks it", () => {
    const glyph: Glyph = { points: [[200, 700, true], [200, 50, true], [150, -50, false], [100, 50, true], [100, 700, true]].map(([x, y, on]) => ({ x: x as number, y: y as number, on: on as boolean })), ends: [4] };
    const slabs = findSlabs(glyph, 500, [0, 500, 700], 15), foot = slabs.find((s) => s.up === 1);
    expect(foot).toBeDefined();
    const copies = slabCopies(glyph, slabs), ends = copies.map((_, k) => copies.slice(0, k + 1).flat().length - 1);
    const to = slabDrawing(slabs, 1000)({ points: copies.flat().map(({ from, on }) => ({ ...glyph.points[from]!, on })), ends }, { left: 0, right: 300 });
    expect(Math.min(...to.slice(foot!.at, foot!.at + 4).map((p) => p.y))).toBeCloseTo(0, 0);
  });

  // A round end's slab sits on its lowest point, the stem's own foot no lower.
  it("puts a round end's slab on the end's lowest point (Nunito)", () => {
    const font = withSlabs("nunito");
    for (const c of "ln") {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      for (const wght of weights(file("nunito"))) {
        const low = (g: Glyph) => Math.min(...g.points.map((p) => p.y));
        expect(Math.abs(low(at({ wght, SERF: 100 })) - low(at({ wght, SERF: 0 }))), `${c} wght ${wght}`).toBeLessThanOrEqual(1);
      }
    }
  });

  // Signs are no letters; an O's straight sides hold a counter, not a stem; a beak, a G's spur, a 1's
  // flag, a D's or E's inner ends lie between the baseline and the cap height.
  const plainCases: [string, Category, string][] = [["inter", "sans", "+[]|"], ["big-shoulders", "display", "O0"], ["literata", "serif", "ZsS27"],
    ["recursive", "sans", "D"], ["commissioner", "sans", "G"], ["shantell-sans", "display", "I"], ["nunito", "sans", "1"], ["newsreader", "serif", "EF"]];
  for (const [id, category, chars] of plainCases) {
    it(`leaves ${id}'s ${chars} as they are`, () => {
      const font = withSlabs(id, category);
      for (const c of chars) {
        const at = variableGlyph(font, c.codePointAt(0)!);
        expect(at, `${id} ${c}`).not.toBeNull();
        for (const wght of weights(file(id))) expect(at!({ wght, SERF: 100 }).points, `${id} ${c} wght ${wght}`).toEqual(at!({ wght, SERF: 0 }).points);
      }
    });
  }

  it("leaves a font with a Serifs axis of its own as it is", () => {
    const once = serifs(file("inter"), "sans");
    expect(serifs(once, "sans")).toBe(once);
  });
});
