/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { glyphMap } from "./cmap";
import { CHARS, catalogFiles, checksumOk, drawn, places, shaper } from "./fixtures";
import { glyphData, parseGlyph, type Glyph } from "./glyf";
import { sharedPeaks } from "./gvar";
import { loadInstancer } from "./harfbuzz";
import { drawAxis, endTuples, type Drawing, type Frame } from "./masters";
import { readTables, view } from "./sfnt";
import { stretchFont } from "./stretch";
import { outlineAt, readTuples, type Tuple } from "./variation";

const hb = await loadInstancer(await initWasm({}));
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

/** How many axes each table that lists them says the font has; GDEF's from its variation store's regions. */
function axisCounts(font: Uint8Array): Record<string, number> {
  const t = readTables(font), at = (tag: string, offset: number) => view(t.get(tag)!).getUint16(offset);
  const out: Record<string, number> = { fvar: at("fvar", 8), gvar: at("gvar", 4) };
  if (t.has("avar")) out.avar = at("avar", 6);
  const gdef = t.get("GDEF"), g = gdef && view(gdef);
  const store = g && gdef!.length >= 18 && g.getUint16(2) >= 3 ? g.getUint32(14) : 0;
  if (store) out.GDEF = g!.getUint16(store + g!.getUint32(store + 2));
  return out;
}

/** How many tuples carry their own peak, rather than pointing at one of gvar's shared peaks; with `on`, only those at 0 on that axis. */
function ownPeaks(gvar: Uint8Array, on = -1): number {
  const v = view(gvar), axes = v.getUint16(4), long = (v.getUint16(14) & 1) === 1, dataAt = v.getUint32(16);
  const offset = (i: number) => (long ? v.getUint32(20 + i * 4) : v.getUint16(20 + i * 2) * 2);
  let count = 0;
  for (let g = 0; g < v.getUint16(12); g++) {
    if (offset(g + 1) <= offset(g)) continue;
    let at = dataAt + offset(g) + 4;
    for (let k = 0; k < (v.getUint16(dataAt + offset(g)) & 0x0fff); k++) {
      const index = v.getUint16(at + 2), own = (index & 0x8000) !== 0;
      if (own && (on < 0 || v.getInt16(at + 4 + on * 2) === 0)) count++;
      at += 4 + (own ? axes * 2 : 0) + (index & 0x4000 ? axes * 4 : 0);
    }
  }
  return count;
}

function gap(a: Glyph, b: readonly { x: number; y: number }[]): number {
  return Math.max(...a.points.map((p, i) => Math.max(Math.abs(p.x - b[i]!.x), Math.abs(p.y - b[i]!.y))));
}

// Not linear in the outline: each point moves by a tenth of its distance from the one before,
// right (pull) or down (drop). Moving a contour moves its drawing with it, so a composite of moved
// parts is drawn as its parts are.
const along = (dx: number, dy: number): Drawing => (o) => {
  let first = 0;
  return o.ends.flatMap((last) => {
    const ring = o.points.slice(first, last + 1);
    first = last + 1;
    return ring.map((p, i) => {
      const q = ring[(i + ring.length - 1) % ring.length]!, d = Math.hypot(p.x - q.x, p.y - q.y) / 10;
      return { x: p.x + dx * d, y: p.y + dy * d };
    });
  });
};
const pull = along(1, 0), drop = along(0, -1);
const FRAME: Frame = { left: 0, right: 600 };

describe("an axis end solved at the masters", () => {
  // Inter: two axes. Roboto Flex: thirteen, a few regions intermediate. Montagu Slab: most of them.
  for (const prefix of ["inter.", "roboto-flex.", "montagu-slab."]) {
    it(`draws the drawing of every master of ${prefix.slice(0, -1)}, within half a unit`, () => {
      const font = file(prefix), old = axisCount(font);
      for (const { glyph, tuples } of letters(font, "HOaegnosğş")) {
        for (const sign of [1, -1] as const) {
          const added = endTuples(glyph, tuples, pull, { axis: old, total: old + 1, sign }, FRAME);
          for (const at of masters(old, tuples)) {
            const want = pull(outlineAt(glyph, tuples, at), FRAME), got = outlineAt(glyph, [...tuples, ...added], [...at, sign * ONE]);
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
      const added = endTuples(glyph, listed, pull, { axis: old, total: old + 1, sign: 1 }, FRAME);
      for (const at of masters(old, listed)) {
        expect(gap(outlineAt(glyph, [...listed, ...added], [...at, ONE]), pull(outlineAt(glyph, listed, at), FRAME)), JSON.stringify(at)).toBeLessThanOrEqual(0.5 + 1e-9);
      }
    }
  });
});

describe("a drawn axis written into a font", () => {
  const AXIS = { tag: "TEST", min: -100, default: 0, max: 100 };
  const both = (_: number, __: Glyph, sign: 1 | -1) => (sign > 0 ? pull : drop);
  // Moving a part's contours moves its drawing only when the part is not scaled, turned or mirrored.
  const moved = (x: ReturnType<typeof drawn>[number]) => x.source.kind !== "composite" || x.source.parts.every((p) => p.m.join() === "1,0,0,1");
  const SHAPED = "AVATAR Tôy fiyatı WAVE Ty, x́ q̈ ṇ̂ g̃́ Şırnak";

  for (const [name, bytes] of catalogFiles.filter(([n]) => !n.includes("italic"))) {
    it(`draws each end in ${name.slice(0, name.indexOf("."))} at every master, and the font as before at the default`, async () => {
      const plain = stretchFont(bytes).bytes, font = drawAxis(plain, AXIS, both), old = axisCount(plain);
      expect(checksumOk(font)).toBe(true);
      // avar is written for every font. Every table that lists axes counts the new one: OTS, which browsers run on web fonts,
      // refuses GDEF and drops avar otherwise.
      const counts = axisCounts(font);
      expect(Object.keys(counts).sort()).toEqual([...new Set([...Object.keys(axisCounts(plain)), "avar"])].sort());
      expect(new Set(Object.values(counts))).toEqual(new Set([old + 1]));
      // As written into gvar: every master within half a unit at either end; exactly as before at
      // the default, there and anywhere in the old design space.
      const before = readTables(plain), after = readTables(font), map = glyphMap(before.get("cmap")!);
      // The old tuples still point at the shared peaks they pointed at, rather than each carrying its own.
      expect(sharedPeaks(after.get("gvar")!)).toEqual(sharedPeaks(before.get("gvar")!).map((p) => [...p, 0]));
      expect(ownPeaks(after.get("gvar")!, old)).toBe(ownPeaks(before.get("gvar")!));
      let seed = 11;
      const random = () => Math.round(((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 * ONE - ONE);
      for (const c of CHARS) {
        const gid = map.get(c.codePointAt(0)!), glyph = gid === undefined ? null : parseGlyph(glyphData(before, gid)!);
        if (!glyph || !glyph.points.length) continue;
        const was = readTuples(before.get("gvar")!, gid!, glyph.points.length + 4), now = readTuples(after.get("gvar")!, gid!, glyph.points.length + 4);
        for (const at of Array.from({ length: 20 }, () => Array.from({ length: old }, random))) {
          expect(outlineAt(glyph, now, [...at, 0]), `${c} at ${at}`).toEqual(outlineAt(glyph, was, at));
        }
        for (const at of masters(old, was)) {
          expect(outlineAt(glyph, now, [...at, 0]), `${c} at ${at}`).toEqual(outlineAt(glyph, was, at));
          for (const [sign, draw] of [[1, pull], [-1, drop]] as const) {
            expect(gap(outlineAt(glyph, now, [...at, sign * ONE]), draw(outlineAt(glyph, was, at), FRAME)), `${c} at ${at}, ${sign}`).toBeLessThanOrEqual(0.5 + 1e-9);
          }
        }
      }
      // As HarfBuzz makes a static instance, within the unit it rounds to (it rounds values within
      // float noise of a half either way, by how many tuples a glyph has): as before at the default;
      // at the ends, the drawing of the default, composites drawn as their parts.
      for (const loc of places(plain, 4)) {
        const want = drawn(hb.instance(plain, loc)), got = drawn(hb.instance(font, { ...loc, TEST: 0 }));
        expect(got.map((x) => x.c)).toEqual(want.map((x) => x.c));
        got.forEach((x, i) => expect(gap(x.g, want[i]!.g.points), `${x.c} at ${JSON.stringify(loc)}`).toBeLessThanOrEqual(1));
      }
      const start = drawn(hb.instance(plain, {}));
      for (const [value, draw] of [[100, pull], [-100, drop]] as const) {
        const got = drawn(hb.instance(font, { TEST: value }));
        expect(got.map((x) => x.c)).toEqual(start.map((x) => x.c));
        got.forEach((x, i) => { if (moved(start[i]!)) expect(gap(x.g, draw(start[i]!.g, FRAME)), `${x.c} at ${value}`).toBeLessThanOrEqual(1); });
      }
      // Kerning and marks, variable ones too: GDEF's store took the axis, and the axis moves none of them.
      for (const loc of places(plain, 2)) {
        const want = (await shaper(hb.instance(plain, loc)))(SHAPED, "en");
        for (const value of [100, -100]) expect((await shaper(hb.instance(font, { ...loc, TEST: value })))(SHAPED, "en"), `${JSON.stringify(loc)}, ${value}`).toBe(want);
      }
    }, 120000);
  }

  it("leaves a glyph its plan gives no drawing as it was, at either end", () => {
    const plain = file("inter."), font = drawAxis(plain, AXIS, () => null);
    const want = drawn(hb.instance(plain, {}));
    for (const value of [100, -100]) drawn(hb.instance(font, { TEST: value })).forEach((x, i) => expect(gap(x.g, want[i]!.g.points), x.c).toBe(0));
  });

  it("gives the plan each simple glyph's default outline, once per end", () => {
    const plain = file("inter."), t = readTables(plain), calls: string[] = [];
    drawAxis(plain, { ...AXIS, min: 0 }, (gid, glyph, sign) => {
      expect(glyph).toEqual(parseGlyph(glyphData(t, gid)!));
      calls.push(`${gid}${sign}`);
      return null;
    });
    expect(calls.length).toBe(new Set(calls).size);
    expect(calls.every((c) => c.endsWith("1") && !c.endsWith("-1"))).toBe(true);
  });

  it("drops HVAR, VVAR and MVAR, whose regions would lack the axis", () => {
    const raw = catalogFiles.find(([n]) => n.startsWith("literata."))![1], t = readTables(drawAxis(raw, AXIS, both));
    expect(["HVAR", "VVAR", "MVAR"].filter((tag) => readTables(raw).has(tag))).toEqual(["HVAR", "VVAR", "MVAR"]);
    expect(["HVAR", "VVAR", "MVAR"].filter((tag) => t.has(tag))).toEqual([]);
  });

  it("refuses an axis the font has, or one with no range", () => {
    const plain = file("inter.");
    expect(() => drawAxis(plain, { tag: "wght", min: 100, default: 400, max: 900 }, () => null)).toThrow(/already has wght/);
    expect(() => drawAxis(plain, { tag: "TEST", min: 0, default: 0, max: 0 }, () => null)).toThrow(/no range/);
  });
});
