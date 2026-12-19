import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { setAxis, startEditing } from "./editor";
import { surprise } from "./surprise";

const fonts = parseCatalog(catalog).fonts;

/** A seeded random (mulberry32), so each run picks the same values. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("surprise", () => {
  it("moves at least one slider of every font, never past where a letter breaks or an axis ends", () => {
    for (const font of fonts) {
      for (let seed = 1; seed <= 20; seed++) {
        const s = surprise(startEditing(font), seeded(seed));
        const moved = Object.entries(s.settings.axes);
        expect(moved.length, `${font.id} ${seed}`).toBeGreaterThan(0);
        for (const [tag, v] of moved) {
          const a = font.axes.find((x) => x.tag === tag)!;
          expect(typeof v, tag).toBe("number");
          expect(v as number, `${font.id} ${tag}`).toBeGreaterThanOrEqual(Math.max(a.min, a.breaksBelow ?? -Infinity));
          expect(v as number, `${font.id} ${tag}`).toBeLessThanOrEqual(Math.min(a.max, a.breaksAbove ?? Infinity));
        }
      }
    }
  });

  it("leaves the dots and their switch, and replaces the earlier values of the axes it may move", () => {
    const inter = fonts.find((f) => f.id === "inter")!;
    const before = setAxis(setAxis(startEditing(inter), "DOTZ", 150), "wght", 9999);
    const s = surprise(before, seeded(3));
    expect(s.settings.axes.DOTZ).toBe(150);
    expect(s.settings.axes.wght === undefined || (s.settings.axes.wght as number) <= 900).toBe(true);
  });
});
