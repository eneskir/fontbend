import { describe, expect, it } from "vitest";
import { KITS, kitLetters } from "../core/kit";
import { readShape, writeShape } from "./shapeText";

const fails = (text: string) => { try { readShape(text); } catch (e) { return (e as Error).message; } return ""; };

describe("a shape's corners", () => {
  it("are its points, and a radius makes a curve that ends as far from the corner on both sides", () => {
    expect(readShape("50,0 50,700 168,700 168,0")).toEqual({ ink: "add", nodes: [{ x: 50, y: 0 }, { x: 50, y: 700 }, { x: 168, y: 700 }, { x: 168, y: 0 }] });
    const { ink, nodes } = readShape("cut 0,0 0,700 400,700/100 400,0");
    expect(ink).toBe("cut");
    expect(nodes.slice(2, 4)).toEqual([{ x: 300, y: 700, out: { x: 355, y: 700 } }, { x: 400, y: 600, in: { x: 400, y: 655 } }]);
  });

  it("take a radius of their own for each side, and how square the curve is", () => {
    expect(readShape("0,0 0,700 400,700/200,100~60 400,0").nodes.slice(2, 4)).toEqual([{ x: 200, y: 700, out: { x: 320, y: 700 } }, { x: 400, y: 600, in: { x: 400, y: 660 } }]);
    expect(readShape("0,0 0,700 400,700/200,100~60,70 400,0").nodes[3]!.in).toEqual({ x: 400, y: 670 });
  });

  it("share an edge too short for both curves, where one point then joins them", () => {
    const round = readShape("0,0/300 0,200/300 400,200/300 400,0/300").nodes;
    expect(round.length).toBe(6);
    expect(round.find((p) => p.x === 0)).toEqual({ x: 0, y: 100, in: { x: 0, y: 45 }, out: { x: 0, y: 155 }, smooth: true });
  });

  it("have a curve of any form between them, written with its two handles", () => {
    const { nodes } = readShape("0,0 0,700 (0,900 300,500) 300,700 300,0/100");
    expect(nodes.slice(1, 3)).toEqual([{ x: 0, y: 700, out: { x: 0, y: 900 } }, { x: 300, y: 700, in: { x: 300, y: 500 } }]);
    expect(readShape("0,0 100,200 300,0 (200,-50 50,-50)").nodes[0]).toEqual({ x: 0, y: 0, in: { x: 50, y: -50 } });
    expect(fails("0,0 0,700/20 (0,900 300,500) 300,700")).toContain("the free curve from 0,700 to 300,700 meets a rounded corner at its start");
    expect(fails("0,0 0,700 (0,900) 300,700")).toContain("write its two handles");
    expect(fails("(0,900 1,1) 0,0 0,700 300,700")).toContain("between two corners");
  });

  it("say what is wrong with them", () => {
    expect(fails("0,0 0,700 400;700")).toContain('"400;700" is no corner');
    expect(fails("0,0 0,700")).toContain("three points");
    expect(fails("cut ")).toContain("empty");
    expect(fails("0,0 0,700 400,700/20~140")).toContain("from 0 to 100");
  });
});

describe("a shape's path", () => {
  it("is read with lines, curves and commands from the point before", () => {
    const whole = readShape("M50 0L50 700C50 755 95 800 150 800L150 0Z").nodes;
    expect(readShape("m50 0v700c0 55 45 100 100 100V0z").nodes).toEqual(whole);
    expect(whole[1]).toEqual({ x: 50, y: 700, out: { x: 50, y: 755 } });
    expect(readShape("M0 0Q0 300 300 300L300 0Z").nodes[0]).toEqual({ x: 0, y: 0, out: { x: 0, y: 200 } });
  });

  it("says what is wrong with it", () => {
    expect(fails("M0 0L0 700L400Z")).toContain('a number is missing in the "L"');
    expect(fails("M0 0L0 9L9 9ZM1 1L1 2L2 2Z")).toContain('a hole as "cut …"');
    expect(fails("M0 0A5 5 0 0 0 9 9Z")).toContain('"A" is not read');
    expect(fails("M0 0L0 7;L9 9Z")).toContain('";" does not belong');
  });
});

describe("a shape written as text", () => {
  it("is its corners, with a curve that is none of theirs written out, and reads back as it was", () => {
    for (const text of ["50,0 50,700 400,700/120 400,0", "cut 0,0/300 0,200/300 400,200/300 400,0/300", "M0 0C0 300 100 400 300 300L300 0Z", "0,0 0,700 400,700/200,100~60 400,0"]) {
      const shape = readShape(text), again = writeShape(shape);
      expect(again.includes("("), text).toBe(text.includes("M"));
      expect(readShape(again), text).toEqual(shape);
    }
  });

  it("gives every letter of the ready alphabets again, most of their curves as rounded corners once a unit or two may be off", () => {
    let corners = 0, all = 0;
    for (const kit of Object.values(KITS)) for (const [c, { shapes }] of kitLetters(kit)) for (const shape of shapes) {
      const plain = shape.nodes.map(({ smooth: _, ...p }) => p), text = writeShape(shape);
      const back = readShape(text).nodes.map(({ smooth: _, ...p }) => p), at = back.findIndex((p) => p.x === plain[0]!.x && p.y === plain[0]!.y);
      expect([...back.slice(at), ...back.slice(0, at)], `${c} ${text}`).toEqual(plain);
      const curves = shape.nodes.filter((p) => p.out).length;
      all += curves;
      corners += curves - (writeShape(shape, true).match(/[(]/g)?.length ?? 0);
    }
    expect(corners / all).toBeGreaterThan(0.8);
  });
});
