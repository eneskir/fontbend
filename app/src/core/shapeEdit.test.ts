import { describe, expect, it } from "vitest";
import { addNode, boxOf, flipped, moveHandle, moveNodes, nearestEdge, oval, rectangle, removeNodes, reordered, resized, roomOf, setRoom, setTurn, turnOf, tweaked } from "./shapeEdit";
import { pointAt } from "./planar";
import { drawnOutline, edgeOf, type Node, type Shape } from "./shapes";

const box = rectangle("add", { x: 50, y: 0 }, { x: 170, y: 700 }), round = oval("add", { x: 0, y: 0 }, { x: 400, y: 500 });
const turned = (n: Node) => { const a = Math.atan2(n.y - n.in!.y, n.x - n.in!.x), b = Math.atan2(n.out!.y - n.y, n.out!.x - n.x); return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))); };

describe("points", () => {
  it("move with their handles and leave the rest", () => {
    const [moved] = moveNodes([round], [{ shape: 0, node: 0 }], 10, -5);
    expect(moved!.nodes[0]).toEqual({ x: 410, y: 245, in: { x: 410, y: 107 }, out: { x: 410, y: 383 }, smooth: true });
    expect(moved!.nodes[1]).toEqual(round.nodes[1]);
    expect(moveNodes([round, box], [{ shape: 1, node: 0 }], 1, 1)[0]).toBe(round);
  });

  it("turn both handles of a smooth point, and only one of a free one", () => {
    const [smooth] = moveHandle([round], { shape: 0, node: 0 }, "out", { x: 500, y: 350 });
    expect(turned(smooth!.nodes[0]!)).toBeLessThan(0.02);
    expect(Math.hypot(smooth!.nodes[0]!.in!.x - 400, smooth!.nodes[0]!.in!.y - 250)).toBeCloseTo(138, -1);
    const free = setTurn([round], { shape: 0, node: 0 }, "free"), [own] = moveHandle(free, { shape: 0, node: 0 }, "out", { x: 500, y: 350 });
    expect(own!.nodes[0]!.in).toEqual(round.nodes[0]!.in);
  });

  it("keep a smooth point's one handle on the line it meets", () => {
    const shape: Shape = { ink: "add", nodes: [{ x: 0, y: 0 }, { x: 0, y: 300, out: { x: 0, y: 400 }, smooth: true }, { x: 200, y: 500, in: { x: 100, y: 500 } }] };
    expect(moveHandle([shape], { shape: 0, node: 1 }, "out", { x: 80, y: 420 })[0]!.nodes[1]!.out).toEqual({ x: 0, y: 420 });
  });

  it("become sharp, free or smooth", () => {
    const at = { shape: 0, node: 1 };
    for (const turn of ["free", "smooth", "sharp"] as const) expect(turnOf(setTurn([box], at, turn)[0]!.nodes[1]!)).toBe(turn);
    expect(turned(setTurn([box], at, "smooth")[0]!.nodes[1]!)).toBeLessThan(0.02);
  });

  it("are added on an edge without changing its form", () => {
    const before = boxOf([round])!, more = addNode([round], { shape: 0, node: 0 }, 0.4);
    expect(more[0]!.nodes).toHaveLength(5);
    expect(boxOf(more)).toEqual(before);
    const flat = (s: readonly Shape[]) => nearestEdge(s, { x: 341, y: 427 })!.far;
    expect(Math.abs(flat(more) - flat([round]))).toBeLessThan(1);
    expect(addNode([box], { shape: 0, node: 3 }, 0.5)[0]!.nodes[4]).toEqual({ x: 50, y: 350 });
  });

  it("are removed with the edge kept as near to where it was as it gets", () => {
    // A point put on a round and taken away again leaves the round.
    for (const at of [0.15, 0.4, 0.8]) {
      const back = removeNodes(addNode([round], { shape: 0, node: 0 }, at), [{ shape: 0, node: 1 }]), off = edgeOf(back[0]!).flatMap((s) => [0, 0.5].map((t) => nearestEdge([round], pointAt(s, t))!.far));
      expect(back[0]!.nodes).toHaveLength(4);
      expect(Math.max(...off), `put at ${at}`).toBeLessThan(2);
    }
    // A straight side stays straight, and a smooth point's handle keeps its line.
    expect(removeNodes(addNode([box], { shape: 0, node: 1 }, 0.5), [{ shape: 0, node: 2 }])).toEqual([box]);
    const open = removeNodes([round], [{ shape: 0, node: 1 }]), at = open[0]!.nodes[0]!;
    expect(at.out?.x).toBe(at.x);
    expect(boxOf(open)?.t).toBeGreaterThan(330);
  });

  it("are removed, and an empty shape with them", () => {
    expect(removeNodes([box], [{ shape: 0, node: 0 }])[0]!.nodes).toHaveLength(3);
    expect(removeNodes([box, round], [{ shape: 0, node: 0 }, { shape: 0, node: 1 }])).toEqual([round]);
    expect(removeNodes([round], [0, 1].map((node) => ({ shape: 0, node })))[0]!.nodes).toHaveLength(2);
  });
});

describe("shapes", () => {
  it("are found by their nearest edge", () => {
    expect(nearestEdge([box], { x: 175, y: 350 })).toMatchObject({ shape: 0, node: 1, far: 5 });
    expect(nearestEdge([box, box], { x: 175, y: 350 })!.shape).toBe(1);
    expect(nearestEdge([], { x: 0, y: 0 })).toBeNull();
  });

  it("know how far their curves reach, not their handles", () => {
    expect(boxOf([round])).toEqual({ l: 0, b: 0, r: 400, t: 500 });
    expect(boxOf([])).toBeNull();
  });

  it("stretch into a box and turn over", () => {
    const wide = resized(round, boxOf([round])!, { l: 100, b: 0, r: 200, t: 1000 });
    expect(boxOf([wide])).toEqual({ l: 100, b: 0, r: 200, t: 1000 });
    const pair = [box, rectangle("add", { x: 50, y: 0 }, { x: 400, y: 100 })], over = flipped(pair, "across");
    expect(boxOf(over)).toEqual(boxOf(pair));
    expect(boxOf([over[0]!])).toEqual({ l: 280, b: 0, r: 400, t: 700 });
    expect(boxOf([flipped(pair, "down")[1]!])).toEqual({ l: 50, b: 600, r: 400, t: 700 });
  });

  it("change places in their order", () => {
    expect(reordered([box, round, box], 1, 0)).toEqual([round, box, box]);
  });
});

describe("room beside a letter", () => {
  const drawn = { shapes: [box, rectangle("cut", { x: 0, y: 0 }, { x: 60, y: 700 })], advance: 220 };

  it("is measured from the ink that is left, not from the shapes", () => {
    expect(roomOf(drawn)).toEqual({ left: 60, right: 50 });
    expect(roomOf({ shapes: [], advance: 200 })).toBeNull();
  });

  it("changes on one side only", () => {
    const left = setRoom(drawn, "left", 20), right = setRoom(drawn, "right", 0);
    expect(roomOf(left)).toEqual({ left: 20, right: 50 });
    expect(left.advance).toBe(180);
    expect(roomOf(right)).toEqual({ left: 60, right: 0 });
    expect(drawnOutline(right)!.d).toBe(drawnOutline(drawn)!.d);
  });
});

describe("a letter with a change from Adjust", () => {
  it("has it drawn into its shapes and its room", () => {
    const { shapes, advance } = tweaked({ shapes: [box], advance: 220 }, { size: 50, width: 200, up: -10, left: 20, right: 5 });
    expect(boxOf(shapes)).toEqual({ l: 70, r: 190, b: -10, t: 340 });
    expect(advance).toBe(245);
  });

  it("measures the room to where a curve reaches, not to its ends", () => {
    const bowed: Shape = { ink: "add", nodes: [{ x: 0, y: 0, out: { x: -500, y: 0 } }, { x: 0, y: 600, in: { x: -500, y: 600 } }, { x: 500, y: 600 }, { x: 500, y: 0 }] };
    const drawn = { shapes: [bowed], advance: 600 };
    expect(roomOf(drawn)!.left).toBe(-375);
    expect(boxOf(setRoom(drawn, "left", 0).shapes)!.l).toBeCloseTo(0, 0);
  });

  it("puts a new point where a straight edge was clicked", () => {
    const line: Shape = { ink: "add", nodes: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 250, y: 400 }] }, at = nearestEdge([line], { x: 100, y: 0 })!;
    expect(at.far).toBeLessThan(0.1);
    expect(addNode([line], at, at.t)[0]!.nodes[1]).toMatchObject({ x: 100, y: 0 });
  });

  it("leaves a smooth point's other handle alone when one is drawn back into the point", () => {
    const node = { x: 500, y: 250, in: { x: 500, y: 112 }, out: { x: 500, y: 388 }, smooth: true };
    expect(moveHandle([{ ink: "add", nodes: [node, { x: 0, y: 0 }] }], { shape: 0, node: 0 }, "out", { x: 500, y: 250 })[0]!.nodes[0]!.in).toEqual({ x: 500, y: 112 });
  });
});
