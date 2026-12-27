import { describe, expect, it } from "vitest";
import { STRETCH } from "./axis";
import { catalogFiles, crossings, weights } from "./fixtures";
import { glyphData, parseGlyph, segments, type Glyph, type Point } from "./glyf";
import { readTables, view } from "./sfnt";
import { drawAxes } from "./previewFont";
import { softness } from "./softness";
import { stretchFont } from "./stretch";
import { outlineAt, readTuples, variableGlyph, type Tuple } from "./variation";

const ONE = 16384; // an axis's end, normalized
const SHARE = 0.5; // of an edge, the most a corner's curve may take
const file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];

/** The font as the preview opens it: Softness drawn on the font's own masters, then every other axis stretched. */
const soft = (id: string) => stretchFont(softness(file(id)), STRETCH, ["SOFT"]).bytes;

const contours = (g: Glyph) => g.ends.map((last, k) => g.points.slice(k ? g.ends[k - 1]! + 1 : 0, last + 1));
const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) <= 0.75;

/** Whether the outline covers (x, y), by the nonzero rule; a hair above y, where a line through a vertex meets one edge of it. */
const filled = (g: Glyph, x: number, y: number) => crossings(g, y + 0.01).reduce((w, [cx, dir]) => (cx > x ? w + dir : w), 0) !== 0;

/** The outline without its contour `c`. */
function without(g: Glyph, c: number): Glyph {
  const rest = contours(g).filter((_, k) => k !== c);
  return { points: rest.flat(), ends: rest.map((_, k) => rest.slice(0, k + 1).reduce((n, r) => n + r.length, 0) - 1) };
}

/** How far `p` lies from the outline, its curves in eight pieces. */
function distance(g: Glyph, p: Point): number {
  return Math.min(Infinity, ...segments(g).flat().flatMap((s) => Array.from({ length: 8 }, (_, k) => {
    const at = (t: number) => (s.cx === null || s.cy === null ? [s.x0 + t * (s.x1 - s.x0), s.y0 + t * (s.y1 - s.y0)] : [(1 - t) ** 2 * s.x0 + 2 * (1 - t) * t * s.cx + t * t * s.x1, (1 - t) ** 2 * s.y0 + 2 * (1 - t) * t * s.cy + t * t * s.y1]);
    const [ax, ay] = at(k / 8), [bx, by] = at((k + 1) / 8), dx = bx! - ax!, dy = by! - ay!, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - ax!) * dx + (p.y - ay!) * dy) / len)) : 0;
    return Math.hypot(p.x - ax! - t * dx, p.y - ay! - t * dy);
  })));
}

/** The on-curve points of an outline where `keep` holds, each place once. */
function places(g: Glyph, keep: (p: Point) => boolean): Point[] {
  return [...new Map(g.points.filter((p) => p.on && keep(p)).map((p) => [`${p.x},${p.y}`, p])).values()];
}

/** The on-curve point at `p`'s place and its neighbors on either side elsewhere, as unit directions in and out; null when `p` is no point of a contour of three places. */
function turn(g: Glyph, p: Point): { into: { x: number; y: number }; out: { x: number; y: number } } | null {
  for (const ring of contours(g)) {
    const at = ring.findIndex((q) => q.on && near(q, p));
    if (at < 0) continue;
    const step = (dir: number) => {
      for (let k = 1; k < ring.length; k++) {
        const q = ring[(at + dir * k + ring.length * k) % ring.length]!;
        if (!near(q, p)) return q;
      }
      return null;
    };
    const a = step(-1), b = step(1);
    if (!a || !b) return null;
    const unit = (x: number, y: number) => ({ x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) });
    return { into: unit(p.x - a.x, p.y - a.y), out: unit(b.x - p.x, b.y - p.y) };
  }
  return null;
}

/** Each master of a glyph, the default and every tuple's peak, normalized. */
function masters(tuples: readonly Tuple[], axes: number): number[][] {
  return [...new Map([Array<number>(axes).fill(0), ...tuples.map((t) => t.peak)].map((p) => [p.join(), p])).values()];
}

/** Whether `q` lies on the edge from corner `c` toward `n`, at most SHARE of the way (to a unit, for rounding); at the corner when the edge has no length. */
function along(q: Point, c: Point, n: Point): boolean {
  if (near(q, c)) return true;
  const ex = n.x - c.x, ey = n.y - c.y, len = Math.hypot(ex, ey), qx = q.x - c.x, qy = q.y - c.y;
  return Math.abs(ex * qy - ey * qx) / len <= 1 && (ex * qx + ey * qy) / len >= -1 && (ex * qx + ey * qy) / len <= SHARE * len + 1;
}

/** Three points of a contour from `from` on, on, off and on, that lie at one place. */
const three = (ring: Point[], from: number) => [0, 1, 2].every((k) => !!ring[from + k] && near(ring[from + k]!, ring[from]!) && ring[from + k]!.on === (k !== 1));

/**
 * Which points of a contour were split, from the contour at every master, as it was and at Softness 0: a split point's three
 * lie together at all of them, while those of a curve that has no length at one master part at another.
 */
function splits(was: Point[][], flat: Point[][]): boolean[] {
  let j = 0;
  return was[0]!.map((_, i) => {
    const split = flat[0]!.length - j - (was[0]!.length - i) >= 2 && flat.every((ring, m) => three(ring, j) && near(ring[j]!, was[m]![i]!)) && !was.every((ring) => three(ring, i));
    j += split ? 3 : 1;
    return split;
  });
}

/**
 * A contour as it was (`was`) against the same contour with Softness, at 0 (`flat`) and at 100
 * (`round`). A corner is split into three points, on, off and on, that lie on it at 0; at 100 the
 * off-curve point stays and the two on-curve points lie on its edges. Every other point stays.
 * Each place where this does not hold goes into `bad`; returns how many corners there were.
 */
function compare(was: Point[], flat: Point[], round: Point[], split: readonly boolean[], where: string, bad: string[]): number {
  let j = 0, corners = 0;
  was.forEach((p, i) => {
    if (!split[i]) {
      if (!near(flat[j]!, p) || flat[j]!.on !== p.on) bad.push(`${where}: point ${j} moves at Softness 0`);
      else if (!near(round[j]!, p)) bad.push(`${where}: point ${j}, no corner, moves at Softness 100`);
      j++;
      return;
    }
    const before = was[(i + was.length - 1) % was.length]!, after = was[(i + 1) % was.length]!;
    if (!along(round[j]!, p, before) || !near(round[j + 1]!, p) || !along(round[j + 2]!, p, after)) bad.push(`${where}: corner at ${p.x},${p.y} leaves its edges`);
    corners++;
    j += 3;
  });
  if (j !== flat.length) bad.push(`${where}: ${flat.length - j} points too many`);
  return corners;
}

/** How many times the outline's contours, each curve in eight pieces, cross themselves; points closer than half a unit count as one. */
function selfCrossings(g: Glyph): number {
  const side = (o: number[], a: number[], b: number[]) => Math.sign((a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!));
  return segments(g).reduce((sum, contour) => {
    const pts = contour.flatMap((s) => (s.cx === null || s.cy === null ? [[s.x1, s.y1]] : Array.from({ length: 8 }, (_, k) => {
      const t = (k + 1) / 8, u = 1 - t;
      return [u * u * s.x0 + 2 * u * t * s.cx! + t * t * s.x1, u * u * s.y0 + 2 * u * t * s.cy! + t * t * s.y1];
    }))).filter((p, k, all) => k === 0 || Math.hypot(p[0]! - all[k - 1]![0]!, p[1]! - all[k - 1]![1]!) >= 0.5);
    const edges = pts.map((b, k) => [pts[(k + pts.length - 1) % pts.length]!, b] as const).filter(([a, b]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) >= 0.5);
    let n = 0;
    for (let i = 0; i < edges.length; i++) {
      for (let k = i + 2; k < edges.length; k++) {
        if (i === 0 && k === edges.length - 1) continue;
        const [a, b] = edges[i]!, [c, d] = edges[k]!;
        if (side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0) n++;
      }
    }
    return sum + n;
  }, 0);
}

describe("softness", () => {
  it("leaves a font with a Softness axis of its own as it is (Fraunces)", () => {
    for (const id of ["fraunces", "fraunces-italic"]) expect(softness(file(id)), id).toBe(file(id));
  });

  for (const [name, bytes] of catalogFiles.filter(([n]) => !n.startsWith("fraunces"))) {
    const id = name.slice(0, name.indexOf("."));
    it(`draws ${id} as it was at Softness 0 and rounds its corners along their edges at 100, at every master`, () => {
      const source = readTables(bytes), drawn = readTables(softness(bytes)), bad: string[] = [];
      const axes = view(source.get("fvar")!).getUint16(8);
      let corners = 0;
      for (let gid = 0; gid < view(source.get("maxp")!).getUint16(4); gid++) {
        const data = glyphData(source, gid), g = data && parseGlyph(data);
        if (!g?.ends.length) continue;
        const h = parseGlyph(glyphData(drawn, gid)!)!;
        const old = readTuples(source.get("gvar")!, gid, g.points.length + 4), now = readTuples(drawn.get("gvar")!, gid, h.points.length + 4);
        const all = masters(old, axes).map((at) => ({ at, was: contours(outlineAt(g, old, at)), flat: contours(outlineAt(h, now, [...at, 0])), round: contours(outlineAt(h, now, [...at, ONE])) }));
        const split = all[0]!.was.map((_, c) => splits(all.map((m) => m.was[c]!), all.map((m) => m.flat[c]!)));
        for (const { at, was, flat, round } of all) was.forEach((ring, c) => (corners += compare(ring, flat[c]!, round[c]!, split[c]!, `glyph ${gid} at ${at.join(" ")}`, bad)));
      }
      expect(bad.slice(0, 5)).toEqual([]);
      expect(corners).toBeGreaterThan(0);
    }, 60_000);
  }

  // Each stem of Inter's H ends in two corners at the baseline and two at the cap height.
  it("rounds a stem's ends at every weight (Inter H)", () => {
    const H = variableGlyph(soft("inter"), 0x48)!;
    for (const wght of weights(file("inter"))) {
      const sharp = H({ wght, SOFT: 0 }), round = H({ wght, SOFT: 100 }), ys = sharp.points.map((p) => p.y);
      const ends = places(sharp, (p) => p.y === Math.min(...ys) || p.y === Math.max(...ys));
      expect(ends).toHaveLength(8);
      for (const p of ends) {
        const dy = p.y === Math.min(...ys) ? 2 : -2, dx = filled(sharp, p.x + 2, p.y + dy) ? 2 : -2;
        expect(filled(sharp, p.x + dx, p.y + dy), `${p.x},${p.y} at wght ${wght}, Softness 0`).toBe(true);
        expect(filled(round, p.x + dx, p.y + dy), `${p.x},${p.y} at wght ${wght}, Softness 100`).toBe(false);
      }
    }
  });

  // At 100 a stem's end is round in full: each corner takes half the end, so the two curves meet at its middle, a unit or two apart.
  it("rounds a stem's end in full, its two corners meeting halfway (Inter H)", () => {
    const H = variableGlyph(soft("inter"), 0x48)!;
    for (const wght of weights(file("inter"))) {
      const sharp = H({ wght, SOFT: 0 }), round = H({ wght, SOFT: 100 }), ys = sharp.points.map((p) => p.y);
      for (const y of [Math.min(...ys), Math.max(...ys)]) {
        const xs = places(sharp, (p) => p.y === y).map((p) => p.x).sort((p, q) => p - q);
        const middles = [(xs[0]! + xs[1]!) / 2, (xs[2]! + xs[3]!) / 2];
        const level = places(round, (p) => Math.abs(p.y - y) <= 0.75).map((p) => p.x);
        expect(level.length, `y ${y} at wght ${wght}`).toBeGreaterThan(0);
        for (const m of middles) expect(level.some((x) => Math.abs(x - m) <= 2), `middle ${m}, y ${y} at wght ${wght}`).toBe(true);
        for (const x of level) expect(Math.min(...middles.map((m) => Math.abs(x - m))), `${x}, y ${y} at wght ${wght}`).toBeLessThanOrEqual(2);
      }
    }
  });

  // The preview draws Serifs first: its slab lies flat on each stem's end until Serifs moves, and
  // must not keep those corners from rounding.
  it("rounds as much with Serifs drawn, before Serifs moves (Inter H as the preview draws it)", () => {
    const alone = variableGlyph(soft("inter"), 0x48)!;
    const both = variableGlyph(stretchFont(drawAxes(file("inter"), ["SERF", "SOFT"], "sans"), STRETCH, ["SERF", "SOFT"]).bytes, 0x48)!;
    for (const wght of weights(file("inter"))) {
      const [a] = contours(alone({ wght, SOFT: 100 })), [b] = contours(both({ wght, SOFT: 100 }));
      expect(b!.length, `wght ${wght}`).toBe(a!.length);
      a!.forEach((p, i) => expect(Math.hypot(p.x - b![i]!.x, p.y - b![i]!.y), `point ${i} at wght ${wght}`).toBeLessThanOrEqual(1));
    }
  });

  // A's and 7's feet meet the baseline, V's arms the cap height, each on a slanted edge.
  it("rounds a corner on a slanted edge at every weight (Inter A, 7, V)", () => {
    const font = soft("inter");
    for (const [c, top] of [["A", false], ["7", false], ["V", true]] as const) {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      for (const wght of weights(file("inter"))) {
        const sharp = at({ wght, SOFT: 0 }), round = at({ wght, SOFT: 100 }), ys = sharp.points.map((p) => p.y), y = top ? Math.max(...ys) : Math.min(...ys);
        const level = places(sharp, (p) => p.y === y), xs = level.map((p) => p.x);
        for (const p of level.filter((q) => q.x === Math.min(...xs) || q.x === Math.max(...xs))) {
          const { into, out } = turn(sharp, p)!, bx = out.x - into.x, by = out.y - into.y, len = Math.hypot(bx, by);
          const x = p.x + (2 * bx) / len, y2 = p.y + (2 * by) / len, where = `${c} ${p.x},${p.y} at wght ${wght}`;
          expect(filled(sharp, x, y2), `${where}, Softness 0`).toBe(true);
          expect(filled(round, x, y2), `${where}, Softness 100`).toBe(false);
        }
      }
    }
  });

  // The four corners where H's bar meets its stems turn away from the ink: at 100 their curves fill the angle.
  it("fills inner corners (Inter H's bar)", () => {
    const H = variableGlyph(soft("inter"), 0x48)!;
    for (const wght of weights(file("inter"))) {
      const sharp = H({ wght, SOFT: 0 }), round = H({ wght, SOFT: 100 }), ys = sharp.points.map((p) => p.y);
      const inner = places(sharp, (p) => p.y > Math.min(...ys) && p.y < Math.max(...ys));
      expect(inner).toHaveLength(4);
      for (const p of inner) {
        const { into, out } = turn(sharp, p)!, bx = out.x - into.x, by = out.y - into.y, len = Math.hypot(bx, by);
        const x = p.x + (2 * bx) / len, y = p.y + (2 * by) / len, where = `${p.x},${p.y} at wght ${wght}`;
        expect(filled(sharp, x, y), `${where}, Softness 0`).toBe(false);
        expect(filled(round, x, y), `${where}, Softness 100`).toBe(true);
      }
    }
  });

  it("leaves smooth curves as they are (Inter O, o, 0)", () => {
    const font = soft("inter"), [lightest, , heaviest] = weights(file("inter"));
    for (const c of "Oo0") {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      for (const weight of [{ wght: lightest! }, {}, { wght: heaviest! }]) expect(at({ ...weight, SOFT: 100 }).points, `${c} at ${JSON.stringify(weight)}`).toEqual(at({ ...weight, SOFT: 0 }).points);
    }
  });

  // Inter's S, s and y bend gently at on-curve points along their curves; those are no corners.
  it("leaves a point where the outline bends less than 18 degrees as it is (Inter S, s, y)", () => {
    const font = soft("inter"), [lightest, , heaviest] = weights(file("inter"));
    let gentle = 0;
    for (const c of "Ssy") {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      for (const weight of [{ wght: lightest! }, {}, { wght: heaviest! }]) {
        const sharp = at({ ...weight, SOFT: 0 }), round = at({ ...weight, SOFT: 100 });
        sharp.points.forEach((p, i) => {
          const t = p.on && turn(sharp, p), cos = t ? t.into.x * t.out.x + t.into.y * t.out.y : 1;
          if (cos > 0.95 && cos < 1 - 1e-9) {
            gentle++;
            expect(round.points[i]!.on && near(round.points[i]!, p), `${c} ${p.x},${p.y} at ${JSON.stringify(weight)}`).toBe(true);
          }
        });
      }
    }
    expect(gentle).toBeGreaterThan(0);
  });

  // Inter's ■ is a square 0.73 em wide: its edges and thickness would allow more.
  it("rounds a large shape's corners by a quarter of the em (Inter ■)", () => {
    const font = soft("inter"), em = view(readTables(font).get("head")!).getUint16(18), square = variableGlyph(font, 0x25a0)!;
    const sharp = square({ SOFT: 0 }), round = square({ SOFT: 100 }), corners = places(sharp, () => true);
    expect(corners).toHaveLength(4);
    for (const c of corners) {
      const nearest = round.points.filter((p) => p.on).map((p) => Math.round(Math.hypot(p.x - c.x, p.y - c.y))).sort((a, b) => a - b);
      expect(nearest.slice(0, 2), `${c.x},${c.y}`).toEqual([em / 4, em / 4]);
    }
  });

  // Rounded as far as the em and its edges allow, a thin stroke's corner would cut across it.
  it("keeps a thin stroke's outline from crossing itself (Inter E, K, 4)", () => {
    const font = soft("inter");
    for (const c of "EK4") {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      for (const wght of weights(file("inter"))) expect(selfCrossings(at({ wght, SOFT: 100 })), `${c} at wght ${wght}`).toBeLessThanOrEqual(selfCrossings(at({ wght, SOFT: 0 })));
    }
  });

  // Literata draws + and ± as one contour crossing itself: two of its turns lie in its own ink, and
  // filled, at the thinnest stroke they would reach across it. Unstretched, so the master is drawn
  // exactly: its strokes meet end to end, and a fraction of a unit would count as a crossing.
  it("fills no corner whose angle is ink (Literata +, ± at its thinnest)", () => {
    const font = softness(file("literata"));
    for (const c of ["+", "±"]) {
      const at = variableGlyph(font, c.codePointAt(0)!)!;
      expect(selfCrossings(at({ opsz: 72, wght: 200, SOFT: 100 })), c).toBeLessThanOrEqual(selfCrossings(at({ opsz: 72, wght: 200, SOFT: 0 })));
    }
  });

  // Playfair's tabular ₦ (glyphs 1627 and 2241, reached through the tnum feature) ends a bar on its
  // own stem's edge at its largest and heaviest: the corner below slid past that point and the stem
  // crossed itself there.
  it("stops a corner's end short of a point lying on its edge (Playfair's tabular ₦)", () => {
    const drawn = readTables(softness(file("playfair")));
    for (const gid of [1627, 2241]) {
      const glyph = parseGlyph(glyphData(drawn, gid)!)!, tuples = readTuples(drawn.get("gvar")!, gid, glyph.points.length + 4);
      const at = (soft: number) => selfCrossings(outlineAt(glyph, tuples, [ONE, 0, ONE, soft]));
      expect(at(ONE), `glyph ${gid}`).toBeLessThanOrEqual(at(0));
    }
  });

  // Inter draws A's bar, K's leg, D's bowl and 4's bar as contours of their own, with corners
  // inside or on the stroke they meet: rounded, those would cut a notch where the strokes meet.
  // Montagu Slab's E and B meet their stem within a unit of it.
  it("leaves a corner inside or on another stroke where it is (Inter A, K, D, 4; Montagu Slab E, B)", { timeout: 60_000 }, () => {
    let overlapping = 0;
    for (const [id, chars] of [["inter", "AKD4"], ["montagu-slab", "EB"]] as const) {
      const font = soft(id), [lightest, , heaviest] = weights(file(id));
      for (const c of chars) {
        const at = variableGlyph(font, c.codePointAt(0)!)!;
        for (const weight of [{ wght: lightest! }, {}, { wght: heaviest! }]) {
          const sharp = at({ ...weight, SOFT: 0 }), round = at({ ...weight, SOFT: 100 });
          let i = 0;
          contours(sharp).forEach((ring, k) => {
            const rest = without(sharp, k);
            for (const p of ring) {
              if (p.on && (filled(rest, p.x, p.y) || distance(rest, p) <= 1)) {
                overlapping++;
                expect(near(round.points[i]!, p), `${id} ${c} ${p.x},${p.y} at ${JSON.stringify(weight)}`).toBe(true);
              }
              i++;
            }
          });
        }
      }
    }
    expect(overlapping).toBeGreaterThan(0);
  });
});
