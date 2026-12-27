import { describe, expect, it } from "vitest";
import { BLANK_CHARS } from "./blank";
import type { Drawing, Drawings } from "./draw";
import { guideKit, guideLetters, nearLetters, withAccented } from "./fromBlank";
import { KIT, kitLetters } from "./kit";
import { boxOf, oval, rectangle } from "./shapeEdit";
import { drawnOutline, type Shape } from "./shapes";

const letter = (shapes: readonly Shape[], advance: number): Drawing => ({ ...drawnOutline({ shapes, advance })!, shapes });
const stem = (x: number, wide: number, high: number) => rectangle("add", { x, y: 0 }, { x: x + wide, y: high });
const o = letter([oval("add", { x: 50, y: -10 }, { x: 550, y: 510 }), oval("cut", { x: 180, y: 60 }, { x: 420, y: 440 })], 600);

describe("a font drawn from nothing", () => {
  it("gives letters to draw over in strokes as wide as the drawn ones", () => {
    expect(guideKit({})).toEqual(KIT);
    expect(guideKit({ l: letter([stem(60, 160, 750)], 280) })).toMatchObject({ stem: 160, bar: 139 });
    const round = guideKit({ o });
    expect(Math.abs(round.stem - 130)).toBeLessThan(3);
    expect(Math.abs(round.bar - 70)).toBeLessThan(3);
    expect([...guideLetters(KIT).keys()].length).toBe([...BLANK_CHARS].length);
  });

  it("puts the accents on every letter that is drawn, and leaves the user's own accented ones", () => {
    const mine = letter([stem(0, 90, 500)], 200), all = withAccented({ o, ö: mine });
    expect(all.ö).toBe(mine);
    expect(Object.keys(all)).toEqual(expect.arrayContaining(["ó", "õ", "ø", "ő"]));
    expect(all.ó!.advance).toBe(600);
    expect(all.é).toBeUndefined();
    expect(all["ı"]).toBeUndefined();
  });

  it("stands the letters with a dot on the user's i without it", () => {
    const i = letter([stem(60, 90, 500), stem(60, 90, 90)].map((s, k) => (k ? { ...s, nodes: s.nodes.map((p) => ({ ...p, y: p.y + 600 })) } : s)), 210), all = withAccented({ i });
    expect(boxOf(all["ı"]!.shapes!)!.t).toBe(500);
    expect(all.í!.shapes!.length).toBeGreaterThan(1);
    expect(all.i).toBe(i);
  });

  it("offers the drawn letters one can start from, turned where that is what makes it", () => {
    const n = letter([stem(60, 90, 500), stem(300, 60, 400)], 420), b = letter([stem(60, 90, 750), stem(150, 200, 500)], 420), own: Drawings = { n, b };
    expect(nearLetters(own, "h", 3).map((l) => l.char)).toEqual(["n", "b"]);
    const [u] = nearLetters(own, "u", 1), [d] = nearLetters(own, "d", 1), [p] = nearLetters(own, "p", 1);
    // The tall stem of n stands at the right of u, and the short one hangs from the top.
    expect(boxOf([u!.drawn.shapes[0]!])).toEqual({ l: 270, r: 360, b: 0, t: 500 });
    expect(boxOf([u!.drawn.shapes[1]!])).toEqual({ l: 60, r: 120, b: 100, t: 500 });
    expect(boxOf([d!.drawn.shapes[0]!])).toEqual({ l: 270, r: 360, b: 0, t: 750 });
    expect(boxOf([p!.drawn.shapes[0]!])).toEqual({ l: 60, r: 150, b: -250, t: 500 });
    expect(nearLetters(own, "x", 3)).toEqual([]);
  });

  it("keeps the ready alphabet's own letters as they are", () => expect(kitLetters(KIT, {}, "a").get("a")).toEqual(guideLetters(KIT).get("a")));
});
