import { describe, expect, it } from "vitest";
import { catalogFiles } from "./fixtures";
import { heightsOf } from "./metrics";
import { mixLetters } from "./mix";
import { readTables, view } from "./sfnt";
import { stemAt } from "./stem";
import { readTweaks, tweakLetters, tweakText } from "./tweak";
import { variableGlyph } from "./variation";
import { glyphMap } from "./cmap";
import { advanceOffset } from "./newaxes";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];

function box(bytes: Uint8Array, c: string, at: Record<string, number> = {}) {
  const p = variableGlyph(bytes, c.codePointAt(0)!)!(at).points;
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

function advance(bytes: Uint8Array, c: string): number {
  const t = readTables(bytes), g = glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!;
  return view(t.get("hmtx")!).getUint16(advanceOffset(t.get("hhea")!, g));
}

describe("changes to single letters", () => {
  it("writes each letter with its five numbers and reads them back, refusing anything else", () => {
    const tweaks = { R: { size: 100, width: 90, up: 0, left: 0, right: 0 }, a: { size: 110, width: 100, up: -20, left: 10, right: 5 } };
    expect(tweakText(tweaks)).toBe("R.100.90.0.0.0,a.110.100.-20.10.5");
    expect(readTweaks(tweakText(tweaks))).toEqual(tweaks);
    expect(readTweaks("")).toEqual({});
    const sign = { "&": tweaks.a! };
    expect([tweakText(sign), readTweaks(tweakText(sign))]).toEqual(["0x26.110.100.-20.10.5", sign]);
    for (const bad of ["a.100.100.0.0.0", "a.300.100.0.0.0", "a.110.100.0.0", "a.110.100.0.0.x", "!.110.100.0.0.0", "a.110.100.0.0.0,a.120.100.0.0.0"]) expect(readTweaks(bad)).toBeNull();
  });

  it("scales, widens and moves the letter at every axis value, its advance with it, and leaves the others", () => {
    const font = file("roboto-flex"), em = 2048;
    const made = tweakLetters(font, { a: { size: 150, width: 80, up: 100, left: 50, right: 0 } });
    for (const at of [{}, { wght: 900 }, { wdth: 25 }]) {
      const was = box(font, "a", at), now = box(made, "a", at);
      expect(now.top - now.bottom).toBeCloseTo((was.top - was.bottom) * 1.5, -1);
      expect(now.right - now.left).toBeCloseTo((was.right - was.left) * 1.2, -1);
      expect(now.bottom).toBeCloseTo(was.bottom * 1.5 + (100 * em) / 1000, -1);
    }
    expect(advance(made, "a")).toBe(Math.round(advance(font, "a") * 1.2 + (50 * em) / 1000));
    expect(box(made, "b")).toEqual(box(font, "b"));
    expect(advance(made, "b")).toBe(advance(font, "b"));
    expect(tweakLetters(font, {})).toBe(font);
  });

  it("draws a borrowed l with strokes as thick as the font's own", () => {
    const host = file("inter"), donor = file("fraunces");
    const x = heightsOf(host)!({}).xHeight!;
    const own = stemAt(variableGlyph(host, 0x6c)!({}), x / 2)!;
    const mixed = mixLetters(host, [{ bytes: donor, chars: "l" }]);
    const borrowed = stemAt(variableGlyph(mixed, 0x6c)!({}), x / 2)!;
    expect(Math.abs(borrowed - own) / own).toBeLessThan(0.08);
    // It still follows the weight axis.
    const heavy = stemAt(variableGlyph(mixed, 0x6c)!({ wght: 800 }), x / 2)!;
    expect(heavy).toBeGreaterThan(borrowed * 1.3);
  });
});
