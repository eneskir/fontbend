import { describe, expect, it } from "vitest";
import { strokeShape } from "./brush";
import { fewer } from "./fewest";
import { along, turn } from "./fit";
import { fraunces, inter, recursive } from "./fixtures";
import { lettersOf } from "./letters";
import type { Node, Shape } from "./shapes";
import type { Segment } from "./glyf";
import type { Pt } from "./svg";

const minus = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const unit = (p: Pt): Pt => { const n = Math.hypot(p.x, p.y) || 1; return { x: p.x / n, y: p.y / n }; };
const curve = (a: Node, d: Node, n: number): Pt[] => {
  const b = a.out ?? a, c = d.in ?? d, at = (k: "x" | "y", t: number) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k];
  return Array.from({ length: n - 1 }, (_, i) => ({ x: at("x", (i + 1) / n), y: at("y", (i + 1) / n) }));
};
const around = ({ nodes }: Shape) => nodes.map((p, i) => ({ a: nodes.at(i - 1)!, p, b: nodes[(i + 1) % nodes.length]! }));

/** A letter's contour as the points it needs, before they are put on whole units. */
const shape = (contour: readonly Segment[]): Shape => ({ ink: "add", nodes: fewer(contour).map(({ from, out }, i, all) => { const back = all.at(i - 1)!.in; return { ...from, ...(back && { in: back }), ...(out && { out }) }; }) });

/** The points of a shape that show nowhere: no corner, no furthest place, and the edge moves by `loose` or less without them. */
const spare = (shape: Shape, loose: number) => around(shape).filter(({ a, p, b }) => {
  const into = p.in ?? a.out ?? a, on = p.out ?? b.in ?? b;
  if (shape.nodes.length < 4 || turn(minus(p, into), minus(on, p)) > 0.2) return false;
  if ((["x", "y"] as const).some((k) => (p[k] - a[k]) * (p[k] - b[k]) > 0)) return false;
  const places = [...curve(a, p, 24), p, ...curve(p, b, 24)], way = unit(minus(b, a));
  const flat = Math.max(...places.map((q) => Math.abs((q.x - a.x) * way.y - (q.y - a.y) * way.x)));
  return Math.min(flat, along(places, a, unit(minus(a.out ?? into, a)), b, unit(minus(b, b.in ?? on))).off) <= loose;
});
/** The curves that reach further than both their ends without a point there. */
const lacking = (shape: Shape, by: number) => around(shape).filter(({ p, b }) => (["x", "y"] as const).some((k) => curve(p, b, 40).some((q) => q[k] > Math.max(p[k], b[k]) + by || q[k] < Math.min(p[k], b[k]) - by)));

/** The points of a round that stand where its edge runs neither level nor upright. */
const between = (shape: Shape) => shape.nodes.filter((p) => {
  if (!p.in || !p.out || turn(minus(p, p.in), minus(p.out, p)) > 0.2) return false;
  const way = unit(minus(p.out, p));
  return Math.min(Math.abs(way.x), Math.abs(way.y)) > 0.03;
}).length;

/** How far the edge of `shape` goes from the contour it came from, at most: every place of the one to the nearest stretch of the other. */
const strays = (contour: readonly Segment[], { nodes }: Shape) => {
  const old = contour.flatMap(({ x0, y0, cx, cy, x1, y1 }) => Array.from({ length: cx === null ? 1 : 16 }, (_, i): Pt => {
    const u = i / 16, mid = (a: number, c: number | null, d: number) => (1 - u) ** 2 * a + 2 * (1 - u) * u * (c ?? a) + u * u * d;
    return { x: mid(x0, cx, x1), y: mid(y0, cy, y1) };
  }));
  const to = (q: Pt, a: Pt, b: Pt) => { const way = minus(b, a), long = way.x ** 2 + way.y ** 2, k = long ? Math.max(0, Math.min(1, ((q.x - a.x) * way.x + (q.y - a.y) * way.y) / long)) : 0; return Math.hypot(q.x - a.x - k * way.x, q.y - a.y - k * way.y); };
  return Math.max(...nodes.flatMap((a, i) => [a, ...curve(a, nodes[(i + 1) % nodes.length]!, 12)]).map((q) => Math.min(...old.map((a, i) => to(q, a, old[(i + 1) % old.length]!)))));
};

describe("the points of an edge", () => {
  it("are as many as a font's letter needs, none spare and none lacking", () => {
    // How many the letters took when this was written; a rise is a loss for whoever moves them by hand.
    for (const [name, font, most, askew] of [["inter", inter, 850, 50], ["fraunces", fraunces, 1450, 330], ["recursive", recursive, 1090, 100]] as const) {
      const at = lettersOf(font), shapes = [..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&?"].flatMap((c) => at(c, {})!.ink.map((contour) => ({ c, contour, s: shape(contour) })));
      expect(shapes.flatMap(({ s }) => s.nodes).length, name).toBeLessThanOrEqual(most);
      expect(shapes.reduce((n, { s }) => n + between(s), 0), `${name}: between the furthest places`).toBeLessThanOrEqual(askew);
      expect(shapes.filter(({ s }) => spare(s, 0.4).length).map(({ c }) => c), `${name}: spare`).toEqual([]);
      expect(shapes.filter(({ s }) => lacking(s, 4).length).map(({ c }) => c), `${name}: lacking`).toEqual([]);
      expect(shapes.filter(({ contour, s }) => strays(contour, s) > 2).map(({ c }) => c), `${name}: off its old edge`).toEqual([]);
    }
  });

  it("are one where two would look like one, and two where a corner is round", () => {
    const at = lettersOf(recursive), line = (p: readonly (readonly [number, number])[]): Segment[] => p.map(([x0, y0], i) => { const [x1, y1] = p[(i + 1) % p.length]!; return { x0, y0, cx: null, cy: null, x1, y1 }; });
    expect(at("a", { wght: 800 })!.ink.map((c) => fewer(c).length)).toEqual([16, 5]);
    // A corner cut by 2 lies 1.4 from its point, one cut by 3 lies 2.1 from it.
    for (const [cut, points] of [[2, 4], [3, 5], [12, 5]] as const) expect(fewer(line([[cut, 0], [300, 0], [300, 500], [0, 500], [0, cut]])), `cut by ${cut}`).toHaveLength(points);
  });

  it("are as many as a brush's stroke needs, whatever the hand shakes", () => {
    const way = (at: (t: number) => readonly [number, number]) => Array.from({ length: 90 }, (_, i) => { const [x, y] = at(i / 89); return { x: x + 1.3 * Math.sin(i * 1.7), y: y + 1.3 * Math.cos(i * 2.3), wide: 0.9 + 0.15 * Math.sin(i / 9) }; });
    const ways = { line: way((t) => [100, 100 + 600 * t]), ess: way((t) => [300 + 170 * Math.sin(6.2 * t), 700 - 650 * t]), wave: way((t) => [80 + 640 * t, 300 + 120 * Math.sin(12 * t)]) };
    for (const [name, touches] of Object.entries(ways)) for (const width of [40, 90]) {
      const shape = strokeShape(touches, width, "add")!;
      expect(shape.nodes.length, name).toBeLessThanOrEqual(18);
      expect(lacking(shape, 4), name).toEqual([]);
    }
  });
});
