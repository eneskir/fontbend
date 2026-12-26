import { describe, expect, it } from "vitest";
import { inkOf, shapesFrom, type Node, type Shape } from "../core/shapes";
import type { Pt } from "../core/svg";
import { readShapes } from "./shapeText";

const cubic = (a: Node, b: Node, t: number): Pt => { const u = 1 - t, p = a.out ?? a, q = b.in ?? b, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const; return { x: k[0] * a.x + k[1] * p.x + k[2] * q.x + k[3] * b.x, y: k[0] * a.y + k[1] * p.y + k[2] * q.y + k[3] * b.y }; };
const along = ({ nodes }: Shape): Pt[] => nodes.flatMap((a, i) => Array.from({ length: 200 }, (_, k) => cubic(a, nodes[(i + 1) % nodes.length]!, k / 200)));
/** How thick the ink is where a line through `p` runs across the way (x, y) long 1. */
const across = (shape: Shape, p: Pt, way: Pt) => {
  const near = along(shape).filter((q) => Math.abs((q.x - p.x) * way.x + (q.y - p.y) * way.y) < 1.2).map((q) => (q.x - p.x) * -way.y + (q.y - p.y) * way.x).filter((d) => Math.abs(d) < 120);
  return Math.max(...near) - Math.min(...near);
};
/** The sharpest turn of the edge, in degrees, at the points between its two ends. */
const turns = ({ nodes }: Shape) => nodes.map((p, i) => {
  const a = p.in ?? nodes.at(i - 1)!, b = p.out ?? nodes[(i + 1) % nodes.length]!, u = { x: p.x - a.x, y: p.y - a.y }, v = { x: b.x - p.x, y: b.y - p.y };
  return Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * 180 / Math.PI;
});

describe("a stroke that gets thinner", () => {
  it("is as thick as it says at its ends and half-way between them in the middle", () => {
    const [line] = readShapes("stroke 90 to 30 200,0 200,700") as [Shape];
    expect(line.nodes).toHaveLength(4);
    for (const [y, wide] of [[2, 90], [350, 60], [698, 30]] as const) expect(across(line, { x: 200, y }, { x: 0, y: 1 })).toBeCloseTo(wide, -0.5);
    // A level stroke takes the second number, and one side may stay where it is written.
    const [bar] = readShapes("stroke 90,60 left to 40,20 0,0 600,0") as [Shape];
    expect(bar.nodes.map((p) => `${p.x},${p.y}`)).toEqual(["0,60", "600,20", "600,0", "0,0"]);
  });

  it("runs on without a corner around a curve and through a spine, with few points", () => {
    for (const [line, most] of [["stroke 90,70 to 30,24 0,0 (0,300 200,500) 500,500", 8], ["stroke 90,70 to 20,20 across 300,650 (150,760 0,600) 150,400 (300,200 200,-20) 0,60", 14]] as const) {
      const [shape] = readShapes(line) as [Shape], sharp = turns(shape).filter((t) => t > 4);
      expect(sharp, line).toHaveLength(4);
      expect(shape.nodes.length, line).toBeLessThanOrEqual(most);
    }
    const [arc] = readShapes("stroke 90,70 to 30,24 0,0 (0,300 200,500) 500,500") as [Shape];
    expect(across(arc, { x: 0, y: 4 }, { x: 0, y: 1 })).toBeCloseTo(90, -0.7);
    expect(across(arc, { x: 496, y: 500 }, { x: 1, y: 0 })).toBeCloseTo(24, -0.7);
  });

  it("ends as the words beside it say", () => {
    const [round] = readShapes("stroke 120 round to 60 100,0 100,700") as [Shape], ys = along(round).map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(0, -0.5);
    expect(Math.max(...ys)).toBeCloseTo(700, -0.5);
    expect(Math.max(...turns(round))).toBeLessThan(6);
    expect(readShapes("stroke 120 to 60 round 100,0 100,700")).toEqual([round]);
    const [slope] = readShapes("stroke 80 to 40 upright 0,0 400,420") as [Shape];
    expect([...new Set(slope.nodes.map((p) => p.x))].sort((a, b) => a - b)).toEqual([0, 400]);
  });

  it("says what is wrong with it", () => {
    expect(() => readShapes("stroke 90 to 30 0,0 0,300 300,300")).toThrow("at 0,300 the way has a corner");
    expect(() => readShapes("stroke 90 to x 0,0 0,300")).toThrow('write how thick it is where it ends after "to"');
    expect(() => readShapes("stroke 90 outside to 30 0,0 (0,200 100,300) 300,300")).toThrow("is written by its middle");
    expect(() => readShapes("stroke 90 to 30 0,0 (0,200 100,300) 300,300 0,0")).toThrow("only a stroke with two ends gets thinner");
    expect(() => readShapes("stroke 200 to 160 0,0 (0,60 40,100) 100,100")).toThrow(/tighter than the stroke is thick|no room|room for/);
  });

  it("keeps the points of both sides once its ink is joined", () => {
    // An even dash that rises in its middle has a point there above and below.
    const ink = inkOf(readShapes("0,200 (100,240 150,240) 250,240 (350,240 400,240) 500,200 500,270 (400,310 350,310) 250,310 (150,310 100,310) 0,270"))!;
    expect(shapesFrom({ ink, advance: 0 }).shapes[0]!.nodes.filter((p) => p.x === 250).map((p) => p.y).sort()).toEqual([240, 310]);
  });
});
