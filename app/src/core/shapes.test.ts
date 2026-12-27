import { describe, expect, it } from "vitest";
import { blankFont } from "./blank";
import { drawLetters } from "./draw";
import { segments, type Segment } from "./glyf";
import { pointAt } from "./planar";
import { drawnOutline, inkOf, readShapes, shapesOf, shapesText, type Node, type Shape } from "./shapes";
import { readOutline, type Outline } from "./svg";

const box = (ink: Shape["ink"], l: number, b: number, r: number, t: number): Shape => ({ ink, nodes: [{ x: l, y: b }, { x: r, y: b }, { x: r, y: t }, { x: l, y: t }] });
/** The handle length, as a share of the radius, that makes four cubic curves a circle. */
const ROUND = 0.5523;
const oval = (ink: Shape["ink"], x: number, y: number, rx: number, ry: number): Shape => ({
  ink,
  nodes: ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const).map(([i, j]): Node => {
    const at = { x: x + i * rx, y: y + j * ry }, h = { x: -j * rx * ROUND, y: i * ry * ROUND };
    return { ...at, in: { x: at.x - h.x, y: at.y - h.y }, out: { x: at.x + h.x, y: at.y + h.y }, smooth: true };
  }),
});
const contours = (o: Outline | null) => segments(readOutline(o!.d, 1000)!);
/** Ink less holes, from points along each edge; the format's ink runs clockwise. */
const inkArea = (o: Outline | null) => contours(o).flat().reduce((n, s: Segment) => {
  for (let i = 0; i < 32; i++) { const p = pointAt(s, i / 32), q = pointAt(s, (i + 1) / 32); n -= (p.x * q.y - q.x * p.y) / 2; }
  return n;
}, 0);

const bowl = [oval("add", 300, 260, 250, 270), box("add", 50, 0, 170, 740), oval("cut", 300, 260, 130, 170)];

describe("a letter from shapes", () => {
  it("joins shapes that add into one outline", () => {
    const l = drawnOutline({ shapes: [box("add", 50, 0, 170, 700), box("add", 50, 0, 400, 100)], advance: 430 });
    expect(contours(l)).toHaveLength(1);
    expect(inkArea(l)).toBeCloseTo(120 * 700 + 230 * 100, -1);
    expect(l!.advance).toBe(430);
  });

  it("cuts only what lies under it, so a shape added later covers the cut", () => {
    const stem = box("add", 0, 0, 100, 700), hole = box("cut", 0, 300, 100, 400), patch = box("add", 40, 300, 60, 400);
    expect(inkArea(drawnOutline({ shapes: [stem, hole], advance: 100 }))).toBeCloseTo(100 * 600, -1);
    expect(inkArea(drawnOutline({ shapes: [stem, hole, patch], advance: 100 }))).toBeCloseTo(100 * 600 + 20 * 100, -1);
    expect(inkArea(drawnOutline({ shapes: [hole, stem], advance: 100 }))).toBeCloseTo(100 * 700, -1);
  });

  it("keeps drawn curves within two units of where they were drawn", () => {
    const o = drawnOutline({ shapes: [oval("add", 300, 260, 250, 270), oval("cut", 300, 260, 130, 170)], advance: 600 });
    expect(contours(o)).toHaveLength(2);
    const off = contours(o).flat().flatMap((s) => [0, 0.25, 0.5, 0.75].map((t) => {
      const p = pointAt(s, t), from = (rx: number, ry: number) => Math.abs(Math.hypot((p.x - 300) / rx, (p.y - 260) / ry) - 1) * Math.max(rx, ry);
      return Math.min(from(250, 270), from(130, 170));
    }));
    expect(Math.max(...off)).toBeLessThan(2);
  });

  it("takes a shape drawn either way round", () => {
    const back = (s: Shape): Shape => ({ ...s, nodes: [...s.nodes].reverse().map(({ in: arrives, out, ...n }) => ({ ...n, ...(out && { in: out }), ...(arrives && { out: arrives }) })) });
    const one = inkArea(drawnOutline({ shapes: bowl, advance: 600 }));
    expect(one).toBeGreaterThan(0);
    expect(inkArea(drawnOutline({ shapes: bowl.map(back), advance: 600 })) / one).toBeCloseTo(1, 2);
  });

  it("has no letter for no ink", () => {
    expect(drawnOutline({ shapes: [], advance: 300 })).toBeNull();
    expect(drawnOutline({ shapes: [box("add", 0, 0, 50, 50), box("cut", -10, -10, 60, 60)], advance: 300 })).toBeNull();
    expect(drawnOutline({ shapes: [{ ink: "add", nodes: [{ x: 0, y: 0 }] }], advance: 300 })).toBeNull();
  });

  it("goes into a font as a letter", () => {
    const b = drawnOutline({ shapes: bowl, advance: 600 })!;
    expect(drawLetters(blankFont(), { b }).length).toBeGreaterThan(blankFont().length);
  });
});

describe("shapes as text", () => {
  const whole = (s: Shape): Shape => ({ ...s, nodes: s.nodes.map((n) => ({ ...n, ...(n.in && { in: { x: Math.round(n.in.x), y: Math.round(n.in.y) } }), ...(n.out && { out: { x: Math.round(n.out.x), y: Math.round(n.out.y) } }) })) });
  const shapes = bowl.map(whole);

  it("reads back what it wrote", () => {
    const text = shapesText({ b: { shapes }, "ğ": { shapes: [box("add", -20, -236, 80, 0)] }, c: {} });
    expect(readShapes(text)).toEqual(new Map([["b", shapes], ["ğ", [box("add", -20, -236, 80, 0)]]]));
    expect(shapesText({ c: {} })).toBe("");
    expect(readShapes("").size).toBe(0);
  });

  it("leaves out only the letter it can't read", () => {
    expect([...readShapes("61.a0,0;1x,2|62.a0,0;50,0;50,50|zz|110000.a0,0|63.b0,0").keys()]).toEqual(["b"]);
  });
});

describe("a letter taken apart", () => {
  const b = drawnOutline({ shapes: bowl, advance: 600 })!;

  it("gives its ink and holes as shapes, and the same letter back", () => {
    const apart = shapesOf(b)!;
    expect(apart.shapes.map((s) => s.ink)).toEqual(["add", "cut"]);
    expect(apart.advance).toBe(600);
    expect(inkArea(drawnOutline(apart)) / inkArea(b)).toBeCloseTo(1, 2);
  });

  it("keeps an island inside a hole", () => {
    const ring = drawnOutline({ shapes: [box("add", 0, 0, 500, 500), box("cut", 100, 100, 400, 400), box("add", 200, 200, 300, 300)], advance: 500 })!;
    expect(shapesOf(ring)!.shapes.map((s) => s.ink)).toEqual(["add", "cut", "add"]);
    expect(inkArea(drawnOutline(shapesOf(ring)!))).toBeCloseTo(500 * 500 - 300 * 300 + 100 * 100, -1);
  });

  it("joins contours that overlap, as a variable font's do", () => {
    const cross: Outline = { d: "M0 200L0 300L500 300L500 200ZM200 0L200 500L300 500L300 0Z", advance: 500 };
    expect(shapesOf(cross)!.shapes).toHaveLength(1);
  });

  it("knows a round point from a corner", () => {
    const [ink] = shapesOf(b)!.shapes, at = (x: number, y: number) => ink!.nodes.find((n) => Math.hypot(n.x - x, n.y - y) < 2);
    expect(at(550, 260)!.smooth).toBe(true);
    expect(at(50, 740)!.smooth).toBeUndefined();
  });

  it("keeps the ink where a straight edge has a handle past its other end", () => {
    // The top edge runs from 144 to 192 with a handle at 42: a line that goes back over itself, on the box's own height.
    const bowl: Shape = { ink: "add", nodes: [{ x: 144, y: 500 }, { x: 192, y: 500, in: { x: 42, y: 500 }, out: { x: 232, y: 500 } }, { x: 204, y: 425 }, { x: 192, y: 350, in: { x: 232, y: 350 }, out: { x: 42, y: 350 } }, { x: 144, y: 350 }] };
    const ink = inkOf([box("add", 200, 200, 260, 676), bowl]);
    expect(ink).not.toBeNull();
    const xs = ink!.flat().flatMap((s) => [s.x0, s.x1]);
    expect(Math.max(...xs)).toBeCloseTo(260, 0);
    expect(Math.min(...xs)).toBeLessThan(145);
  });

  const of = (text: string): Shape[] => text.split(" | ").map((t) => ({ ink: t.startsWith("cut") ? "cut" : "add", nodes: t.replace(/^cut /, "").split(" ").map((p) => { const [x, y] = p.split(",").map(Number); return { x: x!, y: y! }; }) }));

  it("keeps a letter whose edge doubles back within a hair of itself", () => {
    // The points 156,369 187,376 178,374 lie on one line but for a thirtieth of a unit.
    const ink = inkOf(of("0,466 0,506 156,696 217,710 374,588 374,485 217,295 187,288 196,290 92,163 92,26 0,6 0,179 156,369 187,376 178,374 282,501 282,532 178,613 196,617 92,490"));
    expect(ink).not.toBeNull();
    expect(ink!.flat().length).toBeGreaterThan(12);
  });

  it("leaves nothing of a sliver thinner than it can keep", () => {
    expect(inkOf(of("156,369 187,376 178,374"))).toEqual([]);
  });
});
