import { describe, expect, it } from "vitest";
import { accentOf, followAccents } from "./accents";
import { drawLetters } from "./draw";
import { lettersOf } from "./letters";
import { catalogFiles, checksumOk, inter } from "./fixtures";
import type { Glyph } from "./glyf";
import { readTables, view } from "./sfnt";
import { fitOutline } from "./svg";
import { tweakLetters } from "./tweak";
import { variableGlyph } from "./variation";

const file = (id: string) => catalogFiles.find(([f]) => f.startsWith(`${id}.`))![1];
const RING = fitOutline(`<svg viewBox="0 0 10 10"><path fill-rule="evenodd" d="M5 0A5 5 0 1 1 5 10A5 5 0 1 1 5 0ZM5 3A2 2 0 1 1 5 7A2 2 0 1 1 5 3Z"/></svg>`, 500)!.outline;
const at = (font: Uint8Array, c: string, values: Record<string, number> = {}): Glyph => variableGlyph(font, c.codePointAt(0)!)!(values);
const mid = (pts: Glyph["points"]) => (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2;
const top = (pts: Glyph["points"]) => Math.max(...pts.map((p) => p.y));
const wghtMax = (font: Uint8Array) => {
  const fvar = readTables(font).get("fvar")!, v = view(fvar);
  for (let i = 0; i < v.getUint16(8); i++) {
    const r = v.getUint16(4) + i * v.getUint16(10);
    if (String.fromCharCode(...fvar.subarray(r, r + 4)) === "wght") return v.getInt32(r + 12) / 65536;
  }
  return null;
};

describe("Accented letters", () => {
  it("widens ấ with a but leaves my ầ alone", () => {
    const font = drawLetters(inter, { a: { ...RING, advance: 1200 }, "ầ": RING });
    const made = followAccents(font, new Set(["a", "ầ"]), undefined, inter);
    const letter = lettersOf(made);
    expect(letter("ấ", {})!.advance).toBeCloseTo(1200, 0);
    expect(top(at(made, "ấ").points)).toBeGreaterThan(top(at(made, "â").points));
    expect(at(made, "ầ")).toEqual(at(font, "ầ"));
  });

  it("decompose into a letter and one accent, an accent above i on the dotless i", () => {
    expect(accentOf("ç")).toEqual({ base: "c", mark: 0x327 });
    expect(accentOf("İ")).toEqual({ base: "I", mark: 0x307 });
    expect(accentOf("í")).toEqual({ base: "ı", mark: 0x301 });
    expect(accentOf("ı")).toBeNull();
    expect(accentOf("ǘ")).toBeNull();
  });

  it("in a font that draws ç whole, ç is the drawn c with the font's cedilla under it, at every weight", () => {
    const font = drawLetters(file("montagu-slab"), { c: RING }), followed = followAccents(font, new Set(["c"]));
    expect(checksumOk(followed)).toBe(true);
    const c = at(followed, "c"), cedilla = at(followed, "ç");
    expect(cedilla.points.slice(0, c.points.length)).toEqual(c.points);
    const accent = cedilla.points.slice(c.points.length);
    expect(accent.length).toBeGreaterThan(0);
    expect(Math.min(...accent.map((p) => p.y))).toBeLessThan(0);
    expect(Math.abs(mid(accent) - mid(c.points))).toBeLessThan(40);
    // Without following, ç keeps the font's own c.
    expect(at(font, "ç").points.length).not.toBe(cedilla.points.length);
  });

  it("ď ľ Ľ ť wear a tick beside them and ņ a comma, not the caron and the cedilla of other letters", () => {
    const own = file("montagu-slab"), BAR = fitOutline('<svg viewBox="0 0 2 10"><path d="M0 0H2V10H0Z"/></svg>', 700)!.outline;
    const followed = followAccents(drawLetters(own, { l: BAR, n: BAR }), new Set(["l", "n"])), extra = (c: string, base: string) => at(followed, c).points.slice(at(followed, base).points.length);
    const tick = extra("ľ", "l"), l = at(followed, "l").points;
    expect(Math.min(...tick.map((p) => p.x))).toBeGreaterThan(Math.max(...l.map((p) => p.x)));
    expect(top(tick)).toBe(top(l));
    expect(top(extra("ņ", "n"))).toBeLessThan(0);
    expect(extra("ņ", "n").length).toBe(at(own, String.fromCodePoint(0x326)).points.length);
  });

  it("an accent above rides on a changed capital's top and centre as the weight moves", () => {
    const font = tweakLetters(file("science-gothic"), { O: { size: 130, width: 100, up: 0, left: 0, right: 0 } });
    const followed = followAccents(font, new Set(["O"])), max = wghtMax(followed)!;
    for (const values of [{}, { wght: max }]) {
      const o = at(followed, "O", values), umlaut = at(followed, "Ö", values), accent = umlaut.points.slice(o.points.length);
      expect(Math.abs(mid(accent) - mid(o.points))).toBeLessThan(30);
      expect(Math.min(...accent.map((p) => p.y))).toBeGreaterThan(top(o.points));
    }
  });

  it("leaves composites, which follow by themselves", () => {
    // Compared as a yes or no: a failing toBe would print the whole file.
    expect(followAccents(inter, new Set(["u", "c", "S"])) === inter).toBe(true);
    expect(accentOf("ư")).toBeNull();
  });

  it("has room in its lines for the accent on a letter drawn taller", () => {
    const TALL = fitOutline('<svg viewBox="0 0 2 10"><path d="M0 0H2V10H0Z"/></svg>', 1000)!.outline;
    const followed = followAccents(drawLetters(file("montagu-slab"), { h: TALL }), new Set(["h"])), tables = readTables(followed), high = top(at(followed, "ĥ").points);
    expect(high).toBeGreaterThan(top(at(followed, "h").points));
    expect(view(tables.get("OS/2")!).getUint16(74)).toBeGreaterThanOrEqual(high);
  });

  it("grows out of its letter as one shape when both were drawn", () => {
    const bar = (path: string, high: number, up: number) => { const o = fitOutline(`<svg viewBox="0 0 10 10"><path d="${path}"/></svg>`, high)!.outline; return { ...o, d: o.d.replace(/(-?[0-9.]+)( )(-?[0-9.]+)/g, (_, x: string, gap: string, y: string) => `${x}${gap}${Number(y) + up}`) }; };
    const font = drawLetters(file("montagu-slab"), { c: RING, "¸": bar("M0 0H10V10H0Z", 200, -160), "´": bar("M0 0H10V10H0Z", 100, 600) }), followed = followAccents(font, new Set(["c", "¸", "´"]));
    expect(at(followed, "c").ends).toHaveLength(2);
    expect(at(followed, "ç").ends).toHaveLength(2);
    expect(at(followed, "ć").ends).toHaveLength(3);
    expect(Math.min(...at(followed, "ç").points.map((p) => p.y))).toBe(-160);
  });

  it("leaves letters changed on their own", () => {
    const font = drawLetters(file("montagu-slab"), { c: RING, "ç": RING });
    expect(at(followAccents(font, new Set(["c", "ç"])), "ç")).toEqual(at(font, "ç"));
  });
});
