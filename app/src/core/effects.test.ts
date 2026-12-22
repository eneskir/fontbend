import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { describe, expect, it } from "vitest";
import { without, toGlyph } from "./cut";
import { drawEffect, EFFECT_IDS, effectText, readEffect, startingEffect, type Effect } from "./effects";
import { catalogFiles, checksumOk } from "./fixtures";
import { glyphMap } from "./cmap";
import { outline, segments, type Glyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { advanceOffset } from "./newaxes";
import { polygons } from "./polygons";
import { readTables, view } from "./sfnt";

const hb = await loadInstancer(await initWasm({}));
const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const CHARS = [..."oedabgpqOQBDRAPC0468ÖÇğ"].map((c) => c.codePointAt(0)!);
const fixed = (id: string, wght = 700) => hb.instance(file(id), { wght }, {}, CHARS);

const glyphOf = (font: Uint8Array, c: string): Glyph => {
  const t = readTables(font);
  return outline(t, glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!)!;
};
const advance = (font: Uint8Array, c: string) => {
  const t = readTables(font);
  return view(t.get("hmtx")!).getUint16(advanceOffset(t.get("hhea")!, glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!));
};

/** Ink on a grid of `n` by `n` points over the glyph, by winding. */
function grid(glyph: Glyph, n: number): { ink: boolean[]; cell: number } {
  const polys = polygons(glyph), xs = glyph.points.map((p) => p.x), ys = glyph.points.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = (Math.max(...xs) - x0) / (n - 2), h = (Math.max(...ys) - y0) / (n - 2);
  const at = (x: number, y: number) => {
    let turns = 0;
    for (const p of polys) p.forEach((b, i) => {
      const a = p[(i + p.length - 1) % p.length]!;
      if (a.y > y !== b.y > y && a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x) > x) turns += b.y > a.y ? 1 : -1;
    });
    return turns !== 0;
  };
  return { ink: Array.from({ length: n * n }, (_, i) => at(x0 + ((i % n) - 0.51) * w, y0 + (Math.floor(i / n) - 0.51) * h)), cell: w * h };
}

/** How many grid points of white the letter closes in. */
function closedIn(glyph: Glyph, n = 90): number {
  const { ink } = grid(glyph, n), seen = [...ink], stack = [0];
  seen[0] = true;
  while (stack.length) {
    const i = stack.pop()!, x = i % n;
    for (const [k, ok] of [[i - 1, x > 0], [i + 1, x < n - 1], [i - n, i >= n], [i + n, i < n * n - n]] as const) if (ok && !seen[k]) { seen[k] = true; stack.push(k); }
  }
  return seen.filter((s) => !s).length;
}
const inkArea = (glyph: Glyph) => { const { ink, cell } = grid(glyph, 160); return ink.filter(Boolean).length * cell; };

describe("effects", () => {
  it("writes an effect with its values and reads it back, refusing anything else", () => {
    for (const id of EFFECT_IDS) expect(readEffect(effectText(startingEffect(id)))).toEqual(startingEffect(id));
    for (const bad of ["", "blur.10", "glitch", "glitch.60", "glitch.60.3.1", "glitch.999.3", "glitch.60.0", "stencil.4.5", "stencil.-20", "toString.1"]) expect(readEffect(bad)).toBeNull();
  });

  it("opens every counter with Stencil, in fonts of overlapping strokes too", () => {
    for (const id of ["inter", "fraunces", "roboto-flex", "recursive", "jetbrains-mono"]) {
      const font = fixed(id), made = drawEffect(font, startingEffect("stencil"));
      expect(checksumOk(made)).toBe(true);
      for (const c of "oedabgpqOQBDRAP068Öğ") {
        expect(closedIn(glyphOf(font, c)), `${id} ${c} before`).toBeGreaterThan(8);
        // A pocket under 8 points of 8100 is where a slanted stroke meets the bridge.
        expect(closedIn(glyphOf(made, c)), `${id} ${c}`).toBeLessThan(8);
        expect(advance(made, c)).toBe(advance(font, c));
      }
    }
  });

  it("only takes ink away with Stencil, more with a wider gap", () => {
    const font = fixed("inter");
    for (const c of "oBC") {
      const [was, some, more] = [font, drawEffect(font, { id: "stencil", values: [30] }), drawEffect(font, { id: "stencil", values: [110] })].map((f) => inkArea(glyphOf(f, c)));
      expect(some!).toBeLessThan(was!);
      expect(more!).toBeLessThan(some!);
      expect(more! / was!).toBeGreaterThan(0.6);
    }
  });

  it.each(["inter", "fraunces", "roboto-flex", "caveat"])("leaves the edge alone with Outline: the same size, a hole along every stroke, more ink with a thicker line: %s", (id) => {
    const font = fixed(id), [thin, thick] = [20, 34].map((line) => drawEffect(font, { id: "outline", values: [line] }));
    expect(checksumOk(thin!)).toBe(true);
    for (const c of "oeBdg8") {
      const [was, some, more] = [font, thin!, thick!].map((f) => glyphOf(f, c)), xs = (g: Glyph) => g.points.map((p) => p.x);
      expect(Math.abs(Math.min(...xs(some!)) - Math.min(...xs(was!)))).toBeLessThanOrEqual(1);
      expect(Math.abs(Math.max(...xs(some!)) - Math.max(...xs(was!)))).toBeLessThanOrEqual(1);
      expect(closedIn(some!), `${id} ${c}`).toBeGreaterThan(closedIn(was!));
      expect(inkArea(some!)).toBeLessThan(inkArea(was!));
      expect(inkArea(more!)).toBeGreaterThan(inkArea(some!));
      expect(advance(thin!, c)).toBe(advance(font, c));
    }
  });

  it.each(["inter", "fraunces", "roboto-flex", "playfair"])("opens a line in every letter with Inline, wider when set so: %s", (id) => {
    const font = fixed(id), [thin, wide] = [16, 32].map((line) => drawEffect(font, { id: "inline", values: [line] }));
    expect(checksumOk(thin!)).toBe(true);
    for (const c of "oedabgpqBDR068") {
      const [was, some, more] = [font, thin!, wide!].map((f) => inkArea(glyphOf(f, c)));
      expect(some!, `${id} ${c}`).toBeLessThan(was!);
      expect(more!, `${id} ${c}`).toBeLessThan(some!);
    }
  });

  it.each(["inter", "fraunces", "roboto-flex", "playfair"])("stands letters on a side with Shadow, the letter itself untouched: %s", (id) => {
    const font = fixed(id), [short, long] = [40, 100].map((depth) => drawEffect(font, { id: "shadow", values: [depth, 20] })), em = view(readTables(font).get("head")!).getUint16(18);
    expect(checksumOk(long!)).toBe(true);
    const deep = (f: Uint8Array) => view(readTables(f).get("OS/2")!).getUint16(76);
    expect(deep(long!) - deep(font)).toBe(Math.round(0.1 * em));
    expect(view(readTables(long!).get("head")!).getInt16(38)).toBeLessThanOrEqual(Math.min(...glyphOf(long!, "g").points.map((p) => p.y)));
    for (const c of "oBdg8") {
      const [was, some, more] = [font, short!, long!].map((f) => glyphOf(f, c)), side = (of: "x" | "y", g: Glyph) => g.points.map((p) => p[of]);
      expect(Math.min(...side("x", more!))).toBe(Math.min(...side("x", was!)));
      expect(Math.max(...side("y", more!))).toBe(Math.max(...side("y", was!)));
      expect(Math.abs(Math.max(...side("x", more!)) - Math.max(...side("x", was!)) - 0.1 * em)).toBeLessThanOrEqual(2);
      expect(inkArea(some!)).toBeGreaterThan(inkArea(was!));
      expect(inkArea(more!)).toBeGreaterThan(inkArea(some!));
      expect(advance(long!, c) - advance(font, c)).toBe(Math.round(0.095 * em));
    }
  });

  it("leaves a letter whole with Inline where too little ink would be left", () => {
    const light = fixed("inter", 100);
    expect(inkArea(glyphOf(drawEffect(light, { id: "inline", values: [80] }), "o"))).toBeCloseTo(inkArea(glyphOf(light, "o")), 0);
  });

  it("moves slices with Glitch and keeps the ink and the height, every letter with the same extra room", () => {
    for (const id of ["inter", "fraunces", "roboto-flex"]) {
      const font = fixed(id), effect: Effect = { id: "glitch", values: [80, 4] }, made = drawEffect(font, effect), em = view(readTables(font).get("head")!).getUint16(18);
      expect(checksumOk(made)).toBe(true);
      for (const c of "oBdg8") {
        const was = glyphOf(font, c), now = glyphOf(made, c), ys = (g: Glyph) => g.points.map((p) => p.y);
        expect(Math.min(...ys(now))).toBe(Math.min(...ys(was)));
        expect(Math.max(...ys(now))).toBe(Math.max(...ys(was)));
        // The hair each slice runs under the next is ink over ink, or sticks out by under 3 % of the letter.
        expect(Math.abs(inkArea(now) / inkArea(was) - 1), `${id} ${c}`).toBeLessThan(0.03);
        expect(advance(made, c) - advance(font, c)).toBe(Math.round((80 * em) / 4000));
      }
    }
  });

  it("closes a cut stroke from its outer side to its inner one", () => {
    const ring = (r: number, back: boolean) => { const p = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => ({ x: x!, y: y!, on: true })); return back ? p.reverse() : p; };
    const frame: Glyph = { points: [...ring(100, false), ...ring(50, true)], ends: [3, 7] };
    const cut = toGlyph(without(segments(frame), { left: -10.5, right: 9.5, bottom: -150.5, top: 150.5 }));
    expect(cut.ends).toHaveLength(2);
    expect(cut.points).toHaveLength(16);
  });

  it("refuses a font that still has sliders", () => {
    expect(() => drawEffect(file("inter"), startingEffect("glitch"))).toThrow(/sliders/);
  });
});
