/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { glyphMap } from "./cmap";
import { copyPoints, type Copies } from "./copies";
import { CHARS, catalogFiles, checksumOk, drawn, places } from "./fixtures";
import { glyphData, outline, parseGlyph, type Glyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { readTables, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { readSource } from "./transform";
import { outlineAt, readTuples, scalar, variableGlyph } from "./variation";

const hb = await loadInstancer(await initWasm({}));
const ONE = 16384;

const file = (prefix: string) => stretchFont(catalogFiles.find(([n]) => n.startsWith(prefix))![1]).bytes;
const rings = (g: Glyph) => g.ends.map((last, k) => Array.from({ length: last - (k ? g.ends[k - 1]! : -1) }, (_, i) => (k ? g.ends[k - 1]! + 1 : 0) + i));
const doubled = (_: number, g: Glyph): Copies => rings(g).map((r) => r.flatMap((i) => [0, 1].map(() => ({ from: i, on: g.points[i]!.on }))));
// The old contours, and one more on the first three points of the first.
const added = (_: number, g: Glyph): Copies => [...rings(g).map((r) => r.map((i) => ({ from: i, on: g.points[i]!.on }))), [0, 1, 2].map((i) => ({ from: i, on: true }))];

/** Largest distance from a point of `old` to either of its two copies in `twice`. */
function doubledGap(old: Glyph, twice: Glyph): number {
  expect(twice.points.length).toBe(2 * old.points.length);
  return Math.max(0, ...old.points.flatMap((p, i) => [0, 1].map((k) => {
    const q = twice.points[2 * i + k]!;
    return q.on === p.on ? Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) : Infinity;
  })));
}

describe("copied points", () => {
  for (const [name, bytes] of catalogFiles.filter(([n]) => !n.includes("italic"))) {
    it(`leave ${name.slice(0, name.indexOf("."))} drawn as before with every point doubled`, () => {
      const plain = stretchFont(bytes).bytes, copied = copyPoints(plain, doubled);
      expect(checksumOk(copied)).toBe(true);
      // maxp's limits hold every glyph, composites with their parts.
      const t = readTables(copied), maxp = view(t.get("maxp")!);
      for (let g = 0; g < maxp.getUint16(4); g++) {
        const o = outline(t, g), composite = readSource(glyphData(t, g)).kind === "composite";
        if (o) expect([o.points.length, o.ends.length], `glyph ${g}`).toEqual([Math.min(o.points.length, maxp.getUint16(composite ? 10 : 6)), Math.min(o.ends.length, maxp.getUint16(composite ? 12 : 8))]);
      }
      // As variations apply: exactly.
      for (const c of CHARS) {
        const was = variableGlyph(plain, c.codePointAt(0)!), now = variableGlyph(copied, c.codePointAt(0)!);
        if (!was || !now) continue;
        for (const loc of places(plain, 50)) expect(doubledGap(was(loc), now(loc)), `${c} at ${JSON.stringify(loc)}`).toBe(0);
      }
      // As HarfBuzz makes a static instance: within the unit it rounds to.
      for (const loc of places(plain, 4)) {
        const want = drawn(hb.instance(plain, loc)), got = drawn(hb.instance(copied, loc));
        expect(got.map((x) => x.c)).toEqual(want.map((x) => x.c));
        got.forEach((x, i) => expect(doubledGap(want[i]!.g, x.g), `${x.c} at ${JSON.stringify(loc)}`).toBeLessThanOrEqual(1));
      }
    }, 60000);
  }

  it("keep Inter's composites drawn with their doubled parts", () => {
    const plain = file("inter."), copied = copyPoints(plain, doubled);
    for (const loc of places(plain, 4)) {
      const want = drawn(hb.instance(plain, loc)), got = drawn(hb.instance(copied, loc));
      for (const c of "ĞİşÖ") {
        const i = got.findIndex((x) => x.c === c);
        expect(got[i]!.source.kind, c).toBe("composite");
        expect(doubledGap(want[i]!.g, got[i]!.g), `${c} at ${JSON.stringify(loc)}`).toBeLessThanOrEqual(1);
      }
    }
  });

  for (const prefix of ["inter.", "montagu-slab."]) {
    it(`move an added contour with the points it copies in ${prefix.slice(0, -1)}, the old ones exactly`, () => {
      const plain = file(prefix), copied = copyPoints(plain, added);
      const before = readTables(plain), after = readTables(copied), map = glyphMap(before.get("cmap")!);
      const axes = view(before.get("fvar")!).getUint16(8);
      let seed = 11;
      const random = () => Math.round(((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 * ONE - ONE);
      for (const c of CHARS) {
        const gid = map.get(c.codePointAt(0)!)!, g = parseGlyph(glyphData(before, gid)!), h = parseGlyph(glyphData(after, gid)!);
        if (!g || !h || !g.points.length) continue;
        const was = readTuples(before.get("gvar")!, gid, g.points.length + 4), now = readTuples(after.get("gvar")!, gid, h.points.length + 4);
        // Every master, and places anywhere in the normalized design space.
        for (const at of [...was.map((t) => t.peak), ...Array.from({ length: 20 }, () => Array.from({ length: axes }, random))]) {
          const old = outlineAt(g, was, at).points, got = outlineAt(h, now, at).points;
          expect(got.slice(0, old.length), `${c} at ${at}`).toEqual(old);
          // A copy listed where its point is inferred carries a rounded delta: half a unit per tuple, as much as it applies.
          const bound = 0.5 * was.reduce((sum, t) => sum + scalar(t, at), 0) + 1e-9;
          got.slice(old.length).forEach((p, k) => expect(Math.max(Math.abs(p.x - old[k]!.x), Math.abs(p.y - old[k]!.y)), `${c} at ${at}`).toBeLessThanOrEqual(bound));
        }
      }
    });
  }
});
