/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { glyphMap } from "./cmap";
import { catalogFiles } from "./fixtures";
import { glyphData, parseGlyph, type Glyph } from "./glyf";
import { endTuples, type Drawing } from "./masters";
import { readTables, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { outlineAt, readTuples, type Tuple } from "./variation";

const ONE = 16384;
const file = (prefix: string) => stretchFont(catalogFiles.find(([name]) => name.startsWith(prefix))![1]).bytes;
const axisCount = (font: Uint8Array) => view(readTables(font).get("fvar")!).getUint16(8);

/** The simple glyphs of some letters, with their tuples. */
function letters(font: Uint8Array, chars: string): { glyph: Glyph; tuples: Tuple[] }[] {
  const t = readTables(font), map = glyphMap(t.get("cmap")!);
  return [...chars].flatMap((c) => {
    const gid = map.get(c.codePointAt(0)!)!, glyph = parseGlyph(glyphData(t, gid)!);
    return glyph && glyph.points.length ? [{ glyph, tuples: readTuples(t.get("gvar")!, gid, glyph.points.length + 4) }] : [];
  });
}

/** The default and every tuple's peak, on the old axes. */
const masters = (old: number, tuples: readonly Tuple[]) => [new Array<number>(old).fill(0), ...tuples.map((t) => t.peak)];

function gap(a: Glyph, b: readonly { x: number; y: number }[]): number {
  return Math.max(...a.points.map((p, i) => Math.max(Math.abs(p.x - b[i]!.x), Math.abs(p.y - b[i]!.y))));
}

// Not linear in the outline: each point moves right by a tenth of its distance from the one before.
const pull: Drawing = (o) => {
  let first = 0;
  return o.ends.flatMap((last) => {
    const ring = o.points.slice(first, last + 1);
    first = last + 1;
    return ring.map((p, i) => {
      const q = ring[(i + ring.length - 1) % ring.length]!;
      return { x: p.x + Math.hypot(p.x - q.x, p.y - q.y) / 10, y: p.y };
    });
  });
};

describe("an axis end solved at the masters", () => {
  // Inter: two axes. Roboto Flex: thirteen, a few regions intermediate. Montagu Slab: most of them.
  for (const prefix of ["inter.", "roboto-flex.", "montagu-slab."]) {
    it(`draws the drawing of every master of ${prefix.slice(0, -1)}, within half a unit`, () => {
      const font = file(prefix), old = axisCount(font);
      for (const { glyph, tuples } of letters(font, "HOaegnosğş")) {
        for (const sign of [1, -1] as const) {
          const added = endTuples(glyph, tuples, pull, { axis: old, total: old + 1, sign });
          for (const at of masters(old, tuples)) {
            const want = pull(outlineAt(glyph, tuples, at)), got = outlineAt(glyph, [...tuples, ...added], [...at, sign * ONE]);
            expect(gap(got, want), `${JSON.stringify(at)} ${sign}`).toBeLessThanOrEqual(0.5 + 1e-9);
          }
        }
      }
    });
  }

  // gvar may list a glyph's tuples in any order.
  it("does not depend on the order a font lists its tuples in", () => {
    const font = file("montagu-slab."), old = axisCount(font);
    for (const { glyph, tuples } of letters(font, "Hgş")) {
      const listed = [...tuples].reverse();
      const added = endTuples(glyph, listed, pull, { axis: old, total: old + 1, sign: 1 });
      for (const at of masters(old, listed)) {
        expect(gap(outlineAt(glyph, [...listed, ...added], [...at, ONE]), pull(outlineAt(glyph, listed, at))), JSON.stringify(at)).toBeLessThanOrEqual(0.5 + 1e-9);
      }
    }
  });
});
