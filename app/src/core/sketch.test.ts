import { describe, expect, it } from "vitest";
import { isLine, LINE_MAX, lineOf, pathOf, placesOf } from "./sketch";

const shake = (i: number) => 1.5 * Math.sin(i * 2.3);

describe("a line drawn over a letter", () => {
  it("is few smooth curves near the way of the hand", () => {
    const round = Array.from({ length: 90 }, (_, i) => { const a = (i / 89) * Math.PI; return { x: 300 + (200 + shake(i)) * Math.cos(a), y: 100 + (200 + shake(i)) * Math.sin(a) }; });
    const line = lineOf(round)!;
    expect(isLine(line)).toBe(true);
    expect(line.match(/[(]/g)!.length).toBeLessThanOrEqual(4);
    const ends = line.replace(/[(][^)]*[)] /g, "");
    for (const p of placesOf(ends)) expect(Math.abs(Math.hypot(p.x - 300, p.y - 100) - 200)).toBeLessThan(8);
    expect([placesOf(ends)[0]!.x > 490, placesOf(ends).at(-1)!.x < 110]).toEqual([true, true]);
  });

  it("keeps a straight pull straight and a corner sharp", () => {
    expect(lineOf([{ x: 0, y: 0 }, { x: 300, y: 0 }])).toBe("0,0 300,0");
    const corner = placesOf(lineOf([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }])!);
    expect(corner).toHaveLength(3);
    expect(Math.hypot(corner[1]!.x - 300, corner[1]!.y)).toBeLessThan(8);
  });

  it("is nothing for a dot, and only reads its own notation", () => {
    expect([lineOf([]), lineOf([{ x: 5, y: 5 }]), lineOf([{ x: 5, y: 5 }, { x: 9, y: 5 }])]).toEqual([null, null, null]);
    expect(["0,0 10,10", "0,0 (1,2 3,4) -5,6 7,8"].every(isLine)).toBe(true);
    expect(["0,0", "0,0 (1,2) 3,4", "0,0 1,1<b>", "0,0" + " 1,1".repeat(LINE_MAX), 5].some(isLine)).toBe(false);
  });

  it("is drawn as a path", () => {
    expect(pathOf("0,0 (1,2 3,4) 5,6 7,8", (p) => `${p.x} ${-p.y}`)).toBe("M0 0C1 -2 3 -4 5 -6L7 -8");
  });
});
