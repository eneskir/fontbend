import { describe, expect, it } from "vitest";
import { drawnOutline, type Node, type Shape } from "../core/shapes";
import { readOutline, type Pt } from "../core/svg";
import { readShapes, writeShape } from "./shapeText";

const text = (line: string) => readShapes(line).map((s) => writeShape(s));
const cubic = (a: Node, b: Node, t: number): Pt => { const u = 1 - t, p = a.out ?? a, q = b.in ?? b, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const; return { x: k[0] * a.x + k[1] * p.x + k[2] * q.x + k[3] * b.x, y: k[0] * a.y + k[1] * p.y + k[2] * q.y + k[3] * b.y }; };
/** Places along an edge. */
const along = ({ nodes }: Shape, steps = 40): Pt[] => nodes.flatMap((a, i) => Array.from({ length: steps }, (_, k) => cubic(a, nodes[(i + 1) % nodes.length]!, k / steps)));
/** How many points of a shape are corners: its edge turns there by more than 3 degrees. */
const cornersIn = ({ nodes }: Shape) => nodes.filter((p, i) => {
  const a = p.in ?? nodes.at(i - 1)!, b = p.out ?? nodes[(i + 1) % nodes.length]!, u = { x: p.x - a.x, y: p.y - a.y }, v = { x: b.x - p.x, y: b.y - p.y };
  return Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) > 0.052;
}).length;
/** The thinnest and the thickest a ring is: from each place on its inner edge the shortest way out. */
function thickness([outer, inner]: Shape[]): { readonly least: number; readonly most: number } {
  const edge = along(outer!, 300), ways = along(inner!).map((p) => Math.min(...edge.map((q) => Math.hypot(q.x - p.x, q.y - p.y))));
  return { least: Math.min(...ways), most: Math.max(...ways) };
}

describe("a stroke", () => {
  it("leaves no empty contour where round ends lie on each other", () => {
    const l = drawnOutline({ shapes: ["stroke 160,130 round 80,0 80,700", "stroke 160,130 round 15,65 440,65"].flatMap((line) => readShapes(line)), advance: 500 })!, glyph = readOutline(l.d, 1000)!;
    expect(glyph.ends).toHaveLength(1);
    expect(glyph.points.filter((p, i, all) => { const q = all[(i + 1) % all.length]!; return p.x === q.x && p.y === q.y; })).toEqual([]);
  });

  it("stands upright and lies level with ends cut straight", () => {
    expect(text("stroke 100,80 50,0 50,700")).toEqual(["0,0 0,700 100,700 100,0"]);
    expect(text("stroke 100,80 0,40 300,40")).toEqual(["0,80 300,80 300,0 0,0"]);
    expect(text("stroke 100,80 right 0,0 0,700")).toEqual(["0,0 0,700 100,700 100,0"]);
    expect(text("stroke 100,80 left 100,0 100,700")).toEqual(["0,0 0,700 100,700 100,0"]);
    expect(text("cut stroke 20 50,0 50,700")).toEqual(["cut 40,0 40,700 60,700 60,0"]);
  });

  it("ends level on a slope, as thick across as upright and level strokes are between them", () => {
    const [{ nodes }] = readShapes("stroke 100,80 100,700 300,0") as [Shape];
    expect(nodes.map((p) => p.y).sort((a, b) => a - b)).toEqual([0, 0, 700, 700]);
    const wide = Math.abs(nodes[0]!.x - nodes.at(-1)!.x), across = wide * Math.cos(Math.atan2(200, 700));
    expect(across).toBeGreaterThan(97);
    expect(across).toBeLessThan(100);
  });

  it("is cut the way it is told to, on a slope of any kind", () => {
    const ends = (line: string, k: "x" | "y") => [...new Set(readShapes(line)[0]!.nodes.map((p) => p[k]))].sort((a, b) => a - b);
    // A little under and a little over 45 degrees, where its own choice would turn over.
    for (const to of ["400,380", "400,420"]) {
      expect(ends(`stroke 80 level 0,0 ${to}`, "y")).toEqual([0, Number(to.split(",")[1])]);
      expect(ends(`stroke 80 upright 0,0 ${to}`, "x")).toEqual([0, 400]);
    }
    const { nodes } = readShapes("stroke 80 across 0,0 300,400")[0]!, [a, b] = [nodes[0]!, nodes.at(-1)!];
    expect(Math.abs((b.x - a.x) * 300 + (b.y - a.y) * 400) / 500).toBeLessThan(1);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(80, -0.3);
    expect(() => readShapes("stroke 60 level 0,0 300,10")).toThrow("it can't be cut level there");
  });

  it("ends in half circles as far as its way goes, after the word round", () => {
    const [stem] = readShapes("stroke 100,80 round 50,0 50,700") as [Shape], [bar] = readShapes("stroke 100,80 round 0,40 300,40") as [Shape];
    expect(stem.nodes.map((p) => `${p.x},${p.y}`)).toEqual(["0,50", "0,650", "50,700", "100,650", "100,50", "50,0"]);
    expect(cornersIn(stem)).toBe(0);
    expect(bar.nodes.map((p) => `${p.x},${p.y}`)).toEqual(["40,80", "260,80", "300,40", "260,0", "40,0", "0,40"]);
    // Every place of a round end is as far from its middle as half the stroke is thick.
    for (const p of along(stem).filter((q) => q.y > 650)) expect(Math.hypot(p.x - 50, p.y - 650)).toBeCloseTo(50, -0.3);
    expect(text("stroke 100,80 left round 100,0 100,700")).toEqual(text("stroke 100,80 round 50,0 50,700"));
    expect(readShapes("cut stroke 40 round 0,0 0,200")[0]!.ink).toBe("cut");
    // Around a curve, past a corner and on a slope too.
    for (const line of ["stroke 100,80 outside round 300,60 (250,0 200,0) 150,0 (60,0 0,60) 0,150 0,400", "stroke 100,80 round 0,0 300,600", "stroke 100,80 round 0,300 200,0 400,300"]) {
      const corners = cornersIn(readShapes(line)[0]!);
      if (line.includes("400,300")) expect(corners).toBeGreaterThan(0); else expect(corners).toBe(0);
    }
    // On a slope its points stand where it reaches furthest, not a few units beside such a place.
    const slope = readShapes("stroke 120 round 100,100 400,500")[0]!.nodes, box = { l: Math.min(...along({ ink: "add", nodes: slope }).map((p) => p.x)), t: Math.max(...along({ ink: "add", nodes: slope }).map((p) => p.y)) };
    expect(slope).toHaveLength(8);
    expect(Math.min(...slope.map((p) => p.x))).toBeCloseTo(box.l, -0.3);
    expect(Math.max(...slope.map((p) => p.y))).toBeCloseTo(box.t, -0.3);
    expect(() => readShapes("stroke 100,80 round 0,0 0,60")).toThrow("between 0,0 and 0,60 the stroke is too short for two round ends");
    expect(() => readShapes("stroke 100,80 0,0/20 0,600")).toThrow("write 'round' after the thickness");
    const foot = readShapes("arch 100,80 round 0,0 380,510")[0]!.nodes;
    expect(foot.some((p) => p.x === 330 && p.y === 0)).toBe(true);
    expect(foot.some((p) => p.x === 380 && p.y === 0)).toBe(false);
  });

  it("grows an arch and a bowl out of a stem, the same on either side of it", () => {
    const at = (line: string, x: number) => readShapes(line).map(({ ink, nodes }) => ({ ink, nodes: nodes.map((p) => (x ? x - p.x : p.x) + "," + p.y).sort() }));
    const arch = readShapes("arch 100,80 0,0 380,510")[0]!, tops = arch.nodes.filter((p) => p.y === 510), inside = arch.nodes.filter((p) => p.y === 430);
    // It leaves the stem's edge below its top, and the space under it is highest near the middle.
    expect(Math.min(...tops.map((p) => p.x))).toBeGreaterThan(130);
    expect((Math.min(...inside.map((p) => p.x)) + Math.max(...inside.map((p) => p.x))) / 2).toBeCloseTo(190, -1.3);
    expect(at("bowl 100,80 430,-10 0,510", 430)).toEqual(at("bowl 100,80 0,-10 430,510", 0));
    expect(readShapes("bowl 100,80 0,-10 430,510").map((s) => s.ink)).toEqual(["add", "cut"]);
    // The radius is that of the far corner: along the top, then down the side.
    expect(readShapes("arch 100,80 0,0 380,510/150,240")[0]!.nodes).toEqual(expect.arrayContaining([expect.objectContaining({ x: 230, y: 510 }), expect.objectContaining({ x: 380, y: 270 })]));
    const less: object[] = [];
    readShapes("arch 100,80 0,0 380,510/250,200", (corner) => less.push(corner));
    expect(less).toEqual([{ x: 380, y: 510, asked: 250, got: 190 }]);
    expect(() => readShapes("arch 100,80 0,0 0,510 380,510")).toThrow("arch takes two corners");
    expect(() => readShapes("arch 100,80 0,0 190,510")).toThrow("the arch is 190 wide, which leaves no space between two strokes of 100");
    expect(() => readShapes("bowl 100,80 0,0 400,150")).toThrow("the bowl is 150 high");
    expect(() => readShapes("arch 100,80 0,0/90 380,510")).toThrow("only the second corner of arch takes a radius");
    expect(() => readShapes("cut arch 100,80 0,0 380,510")).toThrow("an arch can't be cut out");
  });

  it("rises over a heavy stem in a curve and not in a bump, and closes a bowl without a flat piece", () => {
    for (const [line, stem, wide] of [["arch 160,120 0,0 380,510", 160, 380], ["arch 190,150 0,0 420,510", 190, 420], ["bowl 190,150 0,-10 430,510", 190, 430]] as const) {
      const top = readShapes(line)[0]!.nodes.filter((p) => p.y === 510);
      expect(Math.min(...top.map((p) => p.x)) - stem, line).toBeGreaterThanOrEqual(wide * 0.19);
    }
    const [outside, space] = readShapes("bowl 90,78 0,-10 430,510") as [Shape, Shape];
    expect(outside.nodes).toHaveLength(4);
    expect(space.nodes.filter((p) => p.x === 340)).toHaveLength(1);
    // A side that is meant to be straight stays so.
    expect(readShapes("bowl 90,78 0,-10 430,510/200,170")[0]!.nodes.filter((p) => p.x === 430)).toHaveLength(2);
  });

  it("turns a corner and a curve", () => {
    expect(text("stroke 100,80 right 0,0 0,500 300,500 300,0")).toEqual(["0,0 0,500 300,500 300,0 200,0 200,420 100,420 100,0"]);
    // An arch: the inside follows at 100 beside and 80 below.
    expect(text("stroke 100,80 right 0,0 0,500/200 300,500/200 300,0")).toEqual([expect.stringMatching(/^0,0 0,500\/150 300,500\/150 300,0 200,0 200,420\/70,50(~5[0-9])? 100,420\/50,70(~5[0-9])? 100,0$/)]);
  });

  it("runs along its outside whichever way round it is written", () => {
    expect(text("stroke 100,80 outside 0,0 0,500/200 300,500/200 300,0")).toEqual(text("stroke 100,80 right 0,0 0,500/200 300,500/200 300,0"));
    expect(text("stroke 100,80 outside 300,0 300,500/200 0,500/200 0,0")).toEqual(text("stroke 100,80 left 300,0 300,500/200 0,500/200 0,0"));
    expect(() => readShapes("stroke 100,80 outside 300,500 0,500/99 0,250/99 300,250/99 300,0/99 0,0")).toThrow("it turns both ways");
    expect(() => readShapes("stroke 100,80 outside 0,0 0,500")).toThrow("a straight stroke has no outside");
  });

  it("ends in its corners at the height they are written at, sharp where they are its outside", () => {
    expect(text("stroke 90,78 0,0 200,700 400,0")).toEqual(["-46,0 154,700 246,700 446,0 354,0 200,538 46,0"]);
    const [{ nodes }] = readShapes("stroke 90,78 outside 0,0 200,700 400,0") as [Shape];
    expect(nodes.filter((p) => p.y > 690)).toEqual([{ x: 200, y: 700 }]);
  });

  it("is as thick at the turns of a C as it says, with a point at each and no more", () => {
    for (const [line, turns] of [
      ["stroke 90,78 outside 400,150 (400,-20 0,-20) 0,350 (0,720 400,720) 400,550", [[0, 350], [90, 350]]],
      ["stroke 90,78 outside 400,450 (380,520 0,520) 0,250 (0,-20 380,-20) 400,50", [[0, 250], [90, 250], [285, 11], [285, 89], [285, 411], [285, 489]]],
      ["stroke 90,78 outside 460,700 460,200 (460,-80 60,-80) 60,200 60,700", [[460, 200], [370, 200], [150, 200], [60, 200], [260, -10], [260, 68]]],
      // Far thinner where level than where upright.
      ["stroke 120,30 outside 350,140 (315,-10 0,-15) 0,350 (0,710 315,725) 350,560", [[0, 350], [120, 350]]],
    ] as const) {
      const [{ nodes }] = readShapes(line) as [Shape];
      expect(nodes.length, line).toBeLessThanOrEqual(12);
      for (const [x, y] of turns) expect(nodes.some((p) => Math.hypot(p.x - x, p.y - y) <= 1), `${line}: ${x},${y}`).toBe(true);
    }
  });

  it("goes no further than its ends, however near a turn they lie", () => {
    const [{ nodes }] = readShapes("stroke 160,130 outside 390,200 (370,-10 0,-10) 0,350 (0,710 370,710) 390,500") as [Shape], xs = along({ ink: "add", nodes }).map((p) => p.x);
    expect(Math.max(...xs)).toBeLessThanOrEqual(391);
  });

  it("is a ring where it comes back to where it starts", () => {
    const [outer, inner] = readShapes("stroke 40 200,0 400,0 400,400 0,400 0,0 200,0");
    expect(outer!.ink + inner!.ink).toBe("addcut");
    expect(outer!.nodes.length).toBe(5);
  });

  it("keeps a spine that bends one way and then the other as thick on its slope", () => {
    const [{ nodes }] = readShapes("stroke 100,90 60,520 (60,380 420,330) 420,180") as [Shape], half = nodes.length / 2, shape = (all: Node[]): Shape => ({ ink: "add", nodes: all });
    // The two edges without the ends that close them.
    const left = along(shape(nodes.slice(0, half)), 400).slice(0, -400), right = along(shape(nodes.slice(half)), 40).slice(0, -40);
    const ways = right.slice(4, -4).map((p) => Math.min(...left.map((q) => Math.hypot(q.x - p.x, q.y - p.y))));
    expect(Math.min(...ways)).toBeGreaterThan(88);
    expect(Math.max(...ways)).toBeLessThan(102);
  });
});

describe("a ring", () => {
  it("is as round inside as outside however much thicker its sides are than its top", () => {
    for (const pen of ["130,62", "150,34", "60,150"]) {
      const [, inner] = readShapes(`ring ${pen} 0,-10/300 0,710/300 600,710/300 600,-10/300`) as [Shape, Shape];
      // A point at each turn and at the ends of straight pieces, none in the curves between.
      expect(inner.nodes.length, pen).toBeLessThan(9);
      for (const p of inner.nodes) for (const q of [p.in, p.out]) if (q) expect(Math.min(Math.abs(q.x - p.x), Math.abs(q.y - p.y)), pen).toBe(0);
    }
  });

  it.each([
    ["a round letter", "ring 108,90 0,-12/255,176 352,-12/176,255 352,712/255,176 0,712/176,255"],
    ["a squarer one", "ring 120,102 0,-10/198,222~62 396,-10/222,198~62 396,710/198,222~62 0,710/222,198~62"],
    ["a hull, sharper above than below", "ring 108,90 0,700/230,170 352,700/170,230 352,-12/292,176 0,-12/176,292"],
    ["a thin one", "ring 24,20 0,0/200 400,0/200 400,400/200 0,400/200"],
  ])("keeps %s even all round", (_, line) => {
    const [, s, b] = /ring ([0-9]+),([0-9]+)/.exec(line)!;
    const { least, most } = thickness(readShapes(line));
    expect(least).toBeGreaterThan(Number(b) - 2);
    expect(most).toBeLessThan(Number(s) + 2);
  });

  it("has a corner inside where the curve is tighter than the stroke is thick, or a small curve where one is asked for", () => {
    const inside = (line: string) => text(line)[1];
    expect(inside("ring 108,90 0,0 0,700/68 352,700/68 352,0")).toBe("cut 108,90 108,610 244,610 244,90");
    expect(inside("ring 108,90,12 0,0 0,700/68 352,700/68 352,0")).toMatch(/^cut 108,90 108,610\/12(~5[0-9])? 244,610\/12(~5[0-9])? 244,90$/);
  });

  it.each([
    ["one round all over", "ring 90,78 0,-10/215,255 0,510/255,215 430,510/215,255 430,-10/255,215", 8],
    ["one of free curves, thin where level", "ring 120,30 180,-10 (275,-10 360,151) 360,322 (360,512 281,645) 180,645 (92,645 0,499) 0,322 (0,135 92,-10)", 8],
    ["one with straight sides", "ring 90,78 0,-10/125,280 0,630/135,160 410,630/140,210 410,-10/120,115", 17],
    ["a triangle", "ring 90,78 0,0 215,700 430,0", 6],
  ])("has no point too many in %s", (_, line, most) => {
    const shapes = readShapes(line);
    expect(shapes.reduce((n, s) => n + s.nodes.length, 0)).toBeLessThanOrEqual(most);
  });

  it("tells of radii that had no room", () => {
    const less: unknown[] = [];
    readShapes("ring 40 0,0/200 300,0/200 300,600/90 0,600/90", (corner) => less.push(corner));
    expect(less).toEqual([{ x: 0, y: 0, asked: 200, got: 150 }, { x: 300, y: 0, asked: 200, got: 150 }]);
  });

  it("says what is wrong with it", () => {
    expect(() => readShapes("ring 180,90 0,0 0,700 352,700 352,0")).toThrow(/thick/);
    expect(() => readShapes("ring 0,0 0,700 352,700 352,0")).toThrow(/thicker than 0/);
    expect(() => readShapes("stroke x 0,0 0,700")).toThrow('write how thick it is after "stroke"');
    expect(() => readShapes("cut ring 40 0,0 0,700 352,700 352,0")).toThrow("a ring has its hole already");
    expect(() => readShapes("ring 40,40,-3 0,0 0,700 352,700 352,0")).toThrow("the radius of the corners inside is 0 or more");
    expect(() => readShapes("stroke 90,78 outside 300,0 300,500/250 0,500/250 0,0/250 400,0/250")).toThrow("the ends of a stroke take no radius (what follows a / is one; half of x is x*.5)");
    // It names the points as they are written.
    expect(() => readShapes("stroke 120,24 0,350 (100,600 300,100) 400,350")).toThrow("between 0,350 and 400,350 the curve is tighter than the stroke is thick");
    expect(() => readShapes("ring 160,130 0,-10/110,245 0,550/230,110 320,550/135,110 320,-10/200,160")).toThrow("nothing is open inside");
  });
});
