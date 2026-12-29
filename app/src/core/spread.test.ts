import { describe, expect, it } from "vitest";
import { inter } from "./fixtures";
import { lettersOf } from "./letters";
import { moveNodes, oval, rectangle, setRoom } from "./shapeEdit";
import { shapesFrom, type Drawn, type Node, type Shape } from "./shapes";
import { changesOf, spread } from "./spread";

const letters = lettersOf(inter), letter = (c: string): Drawn => shapesFrom(letters(c, {})!);
/** A letter's left stem with its foot cut to a point: both corners on the baseline at the far left give way to one below. */
const pointed = (d: Drawn): { was: readonly Shape[]; now: Shape[] } => {
  const s = d.shapes[0]!, feet = s.nodes.filter((p) => p.y === 0).sort((a, b) => a.x - b.x).slice(0, 2), x = Math.round((feet[0]!.x + feet[1]!.x) / 2);
  const first = s.nodes.findIndex((p) => feet.includes(p)), tip: Node = { x, y: -40 };
  return { was: d.shapes, now: [{ ...s, nodes: s.nodes.flatMap((p, i) => (feet.includes(p) ? (i === first ? [tip] : []) : [p])) }, ...d.shapes.slice(1)] };
};
const tips = (shapes: readonly Shape[] | null) => (shapes ?? []).flatMap((s) => s.nodes).filter((p) => p.y === -40).length;

describe("a change on other letters", () => {
  it("finds nothing where nothing changed, nor in a letter with more room on its left", () => {
    const n = letter("n");
    expect(changesOf(n.shapes, n.shapes).list).toEqual([]);
    expect(changesOf(n.shapes, setRoom(n, "left", 120).shapes).list).toEqual([]);
  });

  it("takes a foot drawn on n to every stem that ends as n's did, and to no other letter", () => {
    const { was, now } = pointed(letter("n")), changes = changesOf(was, now);
    expect(changes.list).toHaveLength(1);
    for (const [c, feet] of [["h", 2], ["m", 3], ["i", 1], ["r", 1], ["l", 1], ["k", 1], ["H", 2]] as const) expect([c, tips(spread(changes, letter(c).shapes))]).toEqual([c, feet]);
    for (const c of "ocesx") expect([c, spread(changes, letter(c).shapes)]).toEqual([c, null]);
    // The letter's own other stem, and not the one that was drawn.
    expect(tips(spread(changes, now, changes.kept))).toBe(2);
  });

  it("stands in the middle of a wider stem", () => {
    const { was, now } = pointed(letter("n")), H = letter("H"), feet = H.shapes[0]!.nodes.filter((p) => p.y === 0).sort((a, b) => a.x - b.x);
    const tip = spread(changesOf(was, now), H.shapes)![0]!.nodes.filter((p) => p.y === -40).sort((a, b) => a.x - b.x)[0]!;
    expect(Math.abs(tip.x - (feet[0]!.x + feet[1]!.x) / 2)).toBeLessThanOrEqual(1);
  });

  it("offers nothing from a letter that was drawn anew", () => {
    const at = (x: number, y: number): Node => ({ x, y }), old = letter("R").shapes;
    // Another R on the same stem, its bowl and leg of other shapes: some of its points stand where the old ones did.
    const { nodes } = old[0]!, xs = nodes.map((p) => p.x), ys = nodes.map((p) => p.y), l = Math.min(...xs), top = Math.max(...ys), foot = nodes.filter((p) => p.y === 0).sort((a, b) => a.x - b.x)[1]!.x;
    const now: Shape[] = [{ ink: "add", nodes: [at(l, 0), at(l, top), at(l + 420, top), at(l + 520, top - 160), at(l + 420, 260), at(foot, 260), at(foot, 0)] }, { ink: "add", nodes: [at(l + 230, 330), at(l + 380, 330), at(l + 480, 120), at(l + 640, 120), at(l + 640, 0), at(l + 440, 0)] }];
    const changes = changesOf(old, now);
    expect([..."abdhnmprDEFHPBKLTI"].filter((c) => spread(changes, letter(c).shapes))).toEqual([]);
    expect(spread(changes, now, changes.kept)).toBeNull();
  });

  it("still takes three rounded corners of a stem to another", () => {
    const at = (x: number, y: number): Node => ({ x, y }), box = (h: number): Shape[] => [{ ink: "add", nodes: [at(60, 0), at(60, h), at(160, h), at(160, 0)] }];
    const now: Shape[] = [{ ink: "add", nodes: [at(60, 0), at(60, 500), at(80, 520), at(140, 520), at(160, 500), at(160, 20), at(140, 0)] }];
    expect(spread(changesOf(box(520), now), box(520))![0]!.nodes).toHaveLength(7);
  });

  it("reads a letter drawn the other way round as the same letter", () => {
    const { was, now } = pointed(letter("n")), back = now.map((s): Shape => ({ ...s, nodes: [...s.nodes].reverse().map(({ in: i, out: o, ...p }) => ({ ...p, ...(o && { in: o }), ...(i && { out: i }) })) }));
    const changes = changesOf(was, back);
    expect(spread(changes, letter("h").shapes)).toEqual(spread(changesOf(was, now), letter("h").shapes));
    expect(tips(spread(changes, back, changes.kept))).toBe(2);
  });

  it("does not come a second time", () => {
    const { was, now } = pointed(letter("n")), changes = changesOf(was, now), h = spread(changes, letter("h").shapes)!;
    expect(spread(changes, h)).toBeNull();
  });

  it("moves a dot that was moved whole", () => {
    const stem = rectangle("add", { x: 60, y: 0 }, { x: 140, y: 520 }), dot = oval("add", { x: 50, y: 600 }, { x: 150, y: 700 }), all = dot.nodes.map((_, node) => ({ shape: 1, node }));
    const changes = changesOf([stem, dot], moveNodes([stem, dot], all, 0, 30)), j = spread(changes, [rectangle("add", { x: 60, y: -200 }, { x: 140, y: 520 }), dot])!;
    expect(Math.max(...j[1]!.nodes.map((p) => p.y))).toBe(730);
    expect(j[0]!.nodes.map((p) => p.y).sort((a, b) => a - b)).toEqual([-200, -200, 520, 520]);
    // Not again, and not a full stop.
    expect(spread(changes, j)).toBeNull();
    expect(spread(changes, [oval("add", { x: 50, y: 0 }, { x: 150, y: 100 })])).toBeNull();
  });

  it("sets new points into the same edge", () => {
    const at = (x: number): Shape => rectangle("add", { x, y: 0 }, { x: x + 80, y: 500 }), old = at(60), i = old.nodes.findIndex((p, k) => p.x === 60 && old.nodes[(k + 1) % 4]!.x === 60);
    const up = old.nodes[(i + 1) % 4]!.y > old.nodes[i]!.y, notch: Node[] = [{ x: 60, y: 240 }, { x: 80, y: 250 }, { x: 60, y: 260 }], now = { ...old, nodes: [...old.nodes.slice(0, i + 1), ...(up ? notch : notch.reverse()), ...old.nodes.slice(i + 1)] };
    const next = spread(changesOf([old], [now]), [at(300)])!;
    expect(next[0]!.nodes).toHaveLength(7);
    expect(next[0]!.nodes).toContainEqual({ x: 320, y: 250 });
  });
});
