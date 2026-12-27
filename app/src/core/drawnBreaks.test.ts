/// <reference types="vite/client" />
/**
 * Where Serifs and Softness start to break letters in each catalog font, kept in
 * ../drawnBreaks.json for the sliders' break marks (core/catalog). The test fails while the file
 * lags behind the drawing; `npx vitest run app/src/core/drawnBreaks.test.ts -u` rewrites it.
 *
 * A letter breaks where a contour of a letter or figure turns the other way than at the axis's
 * default, as scripts/build-catalog.py measures the font's own axes. Serifs and Softness break
 * only with another axis at an end, so that axis sits at its default, at its own ends and at its
 * reach ends one at a time, except past its own break point, where the user is warned already.
 */
import { expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { breakPast, HEIGHT_AXES, NAMED_LETTERS, reach, STRETCH } from "./axis";
import { parseCatalog, type CatalogFont } from "./catalog";
import { glyphMap } from "./cmap";
import { catalogFiles } from "./fixtures";
import { outline, rings, type Glyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { drawAxes } from "./previewFont";
import { readTables } from "./sfnt";
import { stretchFont } from "./stretch";
import data from "../catalog.json";

const hb = await loadInstancer(await initWasm({}));

/** Each letter and figure the font maps, composites resolved, by glyph id. */
function letters(font: Uint8Array): Map<number, Glyph> {
  const t = readTables(font), out = new Map<number, Glyph>();
  for (const [cp, gid] of glyphMap(t.get("cmap")!)) {
    if (out.has(gid) || !/[\p{L}\p{Nd}]/u.test(String.fromCodePoint(cp))) continue;
    const g = outline(t, gid);
    if (g?.points.length) out.set(gid, g);
  }
  return out;
}

/**
 * Per glyph id, the first k in (0, 1] where a contour of base + k (end - base) turns the other way;
 * glyphs that never turn are left out. A contour's signed area is a quadratic in k, so its roots
 * are where it turns. Contours nearly flat in base are skipped: their sign is noise.
 */
function flips(base: Map<number, Glyph>, end: Map<number, Glyph>): Map<number, number> {
  const out = new Map<number, number>();
  for (const [gid, g0] of base) {
    let first: number | null = null;
    const g1 = end.get(gid)!;
    const terms = rings(g0).map((ring) => ring.reduce<[number, number, number]>(([a, b, c], i, n) => {
      const j = ring[(n + 1) % ring.length]!;
      const p = g0.points[i]!, q = g0.points[j]!;
      const dp = { x: g1.points[i]!.x - p.x, y: g1.points[i]!.y - p.y }, dq = { x: g1.points[j]!.x - q.x, y: g1.points[j]!.y - q.y };
      return [a + p.x * q.y - q.x * p.y, b + p.x * dq.y + dp.x * q.y - q.x * dp.y - dq.x * p.y, c + dp.x * dq.y - dq.x * dp.y];
    }, [0, 0, 0]));
    const biggest = Math.max(...terms.map(([a]) => Math.abs(a))) || 1;
    for (const [a, b, c] of terms) {
      if (Math.abs(a) <= 1e-3 * biggest) continue;
      const d = b * b - 4 * a * c;
      const roots = c === 0 ? (b ? [-a / b] : []) : d <= 0 ? [] : [(-b - Math.sqrt(d)) / (2 * c), (-b + Math.sqrt(d)) / (2 * c)];
      for (const r of roots) if (r > 0 && r <= 1 && (first === null || r < first)) first = r;
    }
    if (first !== null) out.set(gid, first);
  }
  return out;
}

type Sides = { breaksBelow?: number; breaksAbove?: number; letters?: { below?: Record<string, number>; above?: Record<string, number> } };

function breaksOf(font: CatalogFont): Record<string, Sides> {
  const own = font.axes.filter((a) => !a.synthetic), drawnAxes = font.axes.filter((a) => a.synthetic === "drawn" && !HEIGHT_AXES.some((h) => h.tag === a.tag));
  const tags = drawnAxes.map((a) => a.tag);
  const defaults = Object.fromEntries([...own, ...drawnAxes].map((a) => [a.tag, a.default]));
  const contexts = [{}, ...own.flatMap((a) => {
    const r = reach(a);
    return [a.min, a.max, r.min, r.max].filter((v) => v !== a.default && breakPast(a, v) === null).map((v) => ({ [a.tag]: v }));
  })];
  const out: Record<string, Sides> = {};
  // One slider moves both styles, so it marks where the first of the two breaks.
  for (const file of Object.values(font.files)) {
    const shipped = catalogFiles.find(([name]) => file.path.endsWith(`/${name}`))![1];
    const preview = stretchFont(drawAxes(shipped, tags, font.category), STRETCH, tags).bytes;
    const cmap = glyphMap(readTables(preview).get("cmap")!);
    const named = [...NAMED_LETTERS].flatMap((c) => { const gid = cmap.get(c.codePointAt(0)!); return gid === undefined ? [] : [[c, gid] as const]; });
    for (const context of contexts) {
      const at = (moved: Record<string, number>) => letters(hb.instance(preview, { ...defaults, ...context, ...moved }));
      const base = at({});
      for (const axis of drawnAxes) {
        for (const end of [axis.min, axis.max].filter((v) => v !== axis.default)) {
          const ks = flips(base, at({ [axis.tag]: end }));
          const value = (k: number) => Math.round((axis.default + k * (end - axis.default)) * 100) / 100;
          // A break only at the end is no break past a value the slider reaches.
          const first = ks.size ? value(Math.min(...ks.values())) : end;
          if (first === end) continue;
          const side = end < axis.default ? "breaksBelow" : "breaksAbove", nearer = end < axis.default ? Math.max : Math.min;
          const sides = (out[axis.tag] ??= {});
          sides[side] = nearer(sides[side] ?? first, first);
          const byLetter = ((sides.letters ??= {})[end < axis.default ? "below" : "above"] ??= {});
          for (const [c, gid] of named) {
            const k = ks.get(gid);
            if (k === undefined || value(k) === end) continue;
            byLetter[c] = nearer(byLetter[c] ?? value(k), value(k));
          }
        }
      }
    }
  }
  return out;
}

/** Named letters in their NAMED_LETTERS order, and no letter map for a side where none of them breaks. */
function tidy(sides: Sides): Sides {
  const order = (m: Record<string, number> = {}) => Object.fromEntries([...NAMED_LETTERS].filter((c) => c in m).map((c) => [c, m[c]!]));
  const below = order(sides.letters?.below), above = order(sides.letters?.above);
  const { letters: _, ...rest } = sides;
  const kept = { ...(Object.keys(below).length ? { below } : {}), ...(Object.keys(above).length ? { above } : {}) };
  return Object.keys(kept).length ? { ...rest, letters: kept } : rest;
}

it("keeps where Serifs and Softness break each catalog font's letters", async () => {
  const breaks = Object.fromEntries(parseCatalog(data).fonts
    .map((f) => [f.id, Object.fromEntries(Object.entries(breaksOf(f)).map(([tag, sides]) => [tag, tidy(sides)]))] as const)
    .filter(([, b]) => Object.keys(b).length > 0));
  await expect(`${JSON.stringify(breaks, null, 2)}\n`).toMatchFileSnapshot("../drawnBreaks.json");
}, 900_000);
