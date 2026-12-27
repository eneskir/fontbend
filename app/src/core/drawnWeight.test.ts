import { describe, expect, it } from "vitest";
import { drawnFont, type Drawing } from "./draw";
import { followWeight, heavier, homesText, readHomes, stopped, weighs } from "./drawnWeight";
import { followAccents } from "./accents";
import { catalogFiles, checksumOk } from "./fixtures";
import { lettersOf } from "./letters";
import { outlineOf } from "./shapes";
import { inkAt } from "./stem";
import { readOutline } from "./svg";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
/** A letter as the font draws it at a weight, as if the user had drawn it. */
const taken = (font: Uint8Array, c: string, values: Readonly<Record<string, number>>): Drawing => { const l = lettersOf(font)(c, values)!; return { d: outlineOf(l.ink), advance: Math.round(l.advance) }; };
/** How thick the first stroke of a letter is halfway up its small letters. */
const stroke = (font: Uint8Array, c: string, values: Readonly<Record<string, number>>) => { const g = readOutline(taken(font, c, values).d, 1000)!, [a, b] = inkAt(g, 240)[0]!; return b - a; };

describe("letters drawn by hand at the font's other weights", () => {
  it.each([["inter", 400], ["inter", 700], ["literata", 300], ["big-shoulders", 500]] as const)("%s: a letter drawn at %i keeps its look there and grows like the font's own", (id, home) => {
    const plain = file(id), l = taken(plain, "l", { wght: home }), n = taken(plain, "n", { wght: home });
    const { font, gids } = drawnFont(plain, { n, l }), made = followWeight(font, plain, { n: home, l: home }, gids);
    expect(checksumOk(made)).toBe(true);
    const at = lettersOf(made)("n", { wght: home })!;
    expect(Math.abs(at.advance - n.advance)).toBeLessThan(1.5);
    expect(Math.abs(stroke(made, "n", { wght: home }) - stroke(plain, "n", { wght: home }))).toBeLessThan(2);
    for (const wght of [100, 400, 650, 900]) {
      const own = stroke(plain, "l", { wght }), drawn = stroke(made, "l", { wght });
      expect(Math.abs(drawn - own), `${wght}: ${drawn} beside ${own}`).toBeLessThan(Math.max(3, own * 0.06));
    }
  });

  it("leaves a letter without a home as drawn, and takes the accents along with one that has it", () => {
    const plain = file("inter"), n = taken(plain, "n", {}), o = taken(plain, "o", {}), { font, gids } = drawnFont(plain, { n, o });
    const made = followAccents(followWeight(font, plain, { n: 400 }, gids), new Set(["n", "o"]));
    expect(stroke(made, "o", { wght: 900 })).toBe(stroke(made, "o", { wght: 400 }));
    expect(stroke(made, "n", { wght: 900 })).toBeGreaterThan(1.5 * stroke(made, "n", { wght: 400 }));
    expect(stroke(made, "ñ", { wght: 900 })).toBeCloseTo(stroke(made, "n", { wght: 900 }), 0);
  });

  it("draws a letter with the same points at every weight", () => {
    const n = taken(file("nunito"), "n", { wght: 400 }), made = { xHeight: 484, capital: 705, stem: 80, level: 0.9, fixed: false, lean: 0 };
    const steps = (d: Drawing) => d.d.replace(/[-0-9 ]/g, "");
    for (const by of [-35, -10, 0, 20, 60]) expect(steps(heavier(n, made, by))).toBe(steps(heavier(n, made, 0)));
  });

  it("never lets a letter fall apart or close up at the ends", () => {
    // A hairline ring on a heavy stem, and a ring whose white is narrow.
    const made = { xHeight: 500, capital: 700, stem: 120, level: 0.3, fixed: false, lean: 0 };
    const hair: Drawing = { d: "M100 0L100 500L300 500Q520 500 520 250Q520 0 300 0ZM220 20Q500 20 500 250Q500 480 220 480Z", advance: 600 };
    const ring: Drawing = { d: "M60 250Q60 500 300 500Q540 500 540 250Q540 0 300 0Q60 0 60 250ZM250 250Q250 120 300 120Q350 120 350 250Q350 380 300 380Q250 380 250 250Z", advance: 600 };
    const holes = (d: Drawing) => { let n = 0; for (let y = 5; y < 500; y += 10) n = Math.max(n, inkAt(readOutline(d.d, 1000)!, y).length); return n; };
    for (const by of [-100, -50, 50, 100]) {
      expect(holes(heavier(ring, made, by)), `ring ${by}`).toBe(2);
      expect(holes(heavier(hair, made, by)), `hair ${by}`).toBe(2);
    }
  });

  it("writes the weights into a link and reads them back", () => {
    const n = taken(file("nunito"), "n", {}), homes = { n: 700, fi: 400 };
    expect(homesText(homes, { n, fi: n })).toBe("66-69.400,6e.700");
    expect(readHomes("66-69.400,6e.700")).toEqual(homes);
    expect(homesText({ a: 400 }, { n })).toBe("");
    for (const bad of ["6e", "6e.0", "6e.1001", "6e.400,6e.500", "zz.400"]) expect(readHomes(bad), bad).toBeNull();
    expect([weighs("a"), weighs("fi"), weighs("\u{E000}")]).toEqual([true, true, false]);
  });

  it("lets a letter grow though the dots over it soon meet", () => {
    const ring = "M50 0L50 500L450 500L450 0ZM150 100L350 100L350 400L150 400Z", dots = "M120 600L120 700L240 700L240 600ZM260 600L260 700L380 700L380 600Z", made = { xHeight: 500, capital: 700, stem: 100, level: 1, fixed: false, lean: 0 };
    const side = (d: string) => { const [a, b] = inkAt(readOutline(heavier({ d, advance: 500 }, made, 60).d, 1000)!, 240)[0]!; return b - a; };
    expect(side(ring)).toBeGreaterThan(140);
    expect(Math.abs(side(ring + dots) - side(ring))).toBeLessThan(2);
  });

  it("keeps the bars of a sign as long as each other", () => {
    const made = { xHeight: 500, capital: 700, stem: 100, level: 1, fixed: false, lean: 0 };
    const bars = (ys: readonly number[]) => ys.map((y) => `M50 ${y}L50 ${y + 80}L450 ${y + 80}L450 ${y}Z`).join("");
    for (const [c, ys] of [["=", [160, 380]], ["\u2261", [100, 270, 440]]] as const) for (const by of [-25, 30]) {
      const g = readOutline(heavier({ d: bars(ys), advance: 500 }, made, by, c).d, 1000)!;
      const long = g.ends.map((end, k) => { const xs = g.points.slice(k ? g.ends[k - 1]! + 1 : 0, end + 1).map((p) => p.x); return [Math.min(...xs), Math.max(...xs)]; });
      for (const l of long) for (const side of [0, 1]) expect(Math.abs(l[side]! - long[0]![side]!), `${c} ${by}`).toBeLessThanOrEqual(1);
    }
  });

  it("thickens a letter cut into bands as one that is whole, and none of its bands as a dash", () => {
    const made = { xHeight: 500, capital: 700, stem: 100, level: 1, fixed: false, lean: 0 };
    const box = (l: number, b: number, r: number, t: number) => `M${l} ${b}L${l} ${t}L${r} ${t}L${r} ${b}Z`;
    const banded = ([[0, 130], [160, 290], [320, 700]] as const).map(([b, t]) => box(50, b, 150, t)).join(""), foot = box(40, 0, 400, 100) + box(170, 140, 270, 700);
    const wide = (d: string, y: number, c: string) => { const [a, b] = inkAt(readOutline(heavier({ d, advance: 440 }, made, 40, c).d, 1000)!, y)[0]!; return b - a; };
    for (const y of [60, 220, 500]) expect(Math.abs(wide(banded, y, "l") - 180), `band at ${y}`).toBeLessThanOrEqual(3);
    expect(wide(foot, 50, "Z")).toBeGreaterThan(425);
  });

  it("keeps a dot round and a dash as long, and says when a letter stops on the way", () => {
    const made = { xHeight: 500, capital: 700, stem: 100, level: 1, fixed: false, lean: 0 };
    const box = (l: number, b: number, r: number, t: number) => `M${l} ${b}L${l} ${t}L${r} ${t}L${r} ${b}Z`;
    const size = (d: string, by: number) => { const p = readOutline(heavier({ d, advance: 300 }, made, by).d, 1000)!.points, xs = p.map((q) => q.x), ys = p.map((q) => q.y); return { wide: Math.max(...xs) - Math.min(...xs), high: Math.max(...ys) - Math.min(...ys), foot: Math.min(...ys) }; };
    for (const by of [-50, 60]) {
      const dot = size(box(50, 0, 160, 110), by), dash = size(box(40, 220, 300, 300), by);
      expect(Math.abs(dot.wide - dot.high), `dot ${by}`).toBeLessThanOrEqual(2);
      expect(Math.sign(dot.wide - 110), `dot ${by}`).toBe(Math.sign(by));
      expect(Math.abs(dot.foot), `dot ${by}`).toBeLessThanOrEqual(1);
      expect(Math.abs(dash.wide - 260), `dash ${by}`).toBeLessThanOrEqual(6);
      expect(Math.sign(dash.high - 80), `dash ${by}`).toBe(Math.sign(by));
    }
    const slit = { d: `${box(0, 0, 400, 700)}M100 335L300 335L300 365L100 365Z`, advance: 420 };
    expect([stopped(heavier(slit, made, 60)), stopped(heavier({ d: box(50, 0, 150, 700), advance: 200 }, made, -20))]).toEqual([true, false]);
  });
});
