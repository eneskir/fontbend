import { expect, it } from "vitest";
import { blankFont } from "./blank";
import { drawnFont } from "./draw";
import { outline, type Glyph } from "./glyf";
import { glyphMap } from "./cmap";
import { KIT, kitDrawings } from "./kit";
import { middle, smooth, withoutKinks, type Cubic } from "./quads";
import { readTables } from "./sfnt";
import { cubicToQuads, type Contour, type Pt } from "./svg";

const cubicAt = ([a, b, c, d]: Cubic, t: number): Pt => { const u = 1 - t, q = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const; return { x: q[0] * a.x + q[1] * b.x + q[2] * c.x + q[3] * d.x, y: q[0] * a.y + q[1] * b.y + q[2] * c.y + q[3] * d.y }; };
const p = (x: number, y: number): Pt => ({ x, y });
const drawn = (c: Cubic, tolerance: number) => { const out: Contour["segs"] = []; cubicToQuads(...c, tolerance, out); return out as { kind: "Q"; c: Pt; to: Pt }[]; };

it.each<[string, number, Cubic]>([
  ["a quarter of a round letter", 4, [p(0, 250), p(0, 388), p(112, 500), p(250, 500)]],
  ["the spine of an S", 9, [p(60, 520), p(60, 380), p(420, 330), p(420, 180)]],
  ["one that is a quadratic already", 1, [p(0, 0), p(200, 6), p(400, 6), p(600, 0)]],
  ["one with a handle at one end only", 7, [p(0, 0), p(0, 0), p(90, 160), p(300, 160)]],
])("draws %s within the tolerance, each piece running over into the next", (_, count, cubic) => {
  const quads = drawn(cubic, 0.3);
  let from = cubic[0], far = 0;
  quads.forEach((q, i) => {
    for (let k = 0; k <= 10; k++) {
      const t = k / 10, at = middle(middle(from, q.c), middle(q.c, q.to)), on = k === 5 ? at : { x: (1 - t) ** 2 * from.x + 2 * t * (1 - t) * q.c.x + t * t * q.to.x, y: (1 - t) ** 2 * from.y + 2 * t * (1 - t) * q.c.y + t * t * q.to.y };
      far = Math.max(far, Math.min(...Array.from({ length: 2001 }, (_, j) => { const c = cubicAt(cubic, j / 2000); return Math.hypot(c.x - on.x, c.y - on.y); })));
    }
    if (i < quads.length - 1) expect(q.to).toEqual(middle(q.c, quads[i + 1]!.c));
    from = q.to;
  });
  expect(quads.at(-1)!.to).toEqual(cubic[3]);
  expect(far).toBeLessThan(0.31);
  expect(quads).toHaveLength(count);
});

const on = (x: number, y: number) => ({ x, y, on: true }), off = (x: number, y: number) => ({ x, y, on: false });

it("leaves out a point that rounding moved off the line between its handles, and no other", () => {
  // (26, 71): the middle of its handles is (25.5, 71.5).
  const round = [on(0, 0), off(0, 45), on(26, 71), off(51, 98), on(100, 100), on(100, 0)];
  expect(smooth(round, [5]).points).toEqual([on(0, 0), off(0, 45), off(51, 98), on(100, 100), on(100, 0)]);
  // A corner stays where it is.
  const corner = round.map((q, i) => (i === 2 ? on(20, 80) : q));
  expect(smooth(corner, [5]).points).toEqual(corner);
  // One nearer to a handle than to the other goes to the unit next to the line between them: (17, 62) is half a unit beside it, (17, 63) a quarter.
  expect(smooth(round.map((q, i) => (i === 2 ? on(17, 62) : q)), [5]).points[2]).toEqual(on(17, 63));
  const level = [on(0, 0), off(30, 50), on(50, 50), off(70, 50), on(100, 0)];
  expect(smooth(level, [4]).points).toEqual(level);
});

it("starts a contour at a point it keeps", () => {
  const ring = [on(26, 71), off(51, 98), on(100, 100), on(0, 0), off(0, 45)];
  const { points, ends } = smooth([...ring, on(0, 0), on(9, 0), on(9, 9)], [4, 7]);
  expect(points.slice(0, 4)).toEqual([on(100, 100), on(0, 0), off(0, 45), off(51, 98)]);
  expect(ends).toEqual([3, 6]);
});

it("keeps a point that is off the middle of its handles at another weight", () => {
  const edge = { on: [true, false, true, false, true], ends: [4] }, light = [p(0, 0), p(0, 45), p(26, 71), p(51, 98), p(100, 100)], bold = [p(0, 0), p(0, 60), p(20, 85), p(60, 110), p(120, 110)];
  expect(withoutKinks({ ...edge, at: [light, light] }).at.map((ps) => ps.length)).toEqual([4, 4]);
  expect(withoutKinks({ ...edge, at: [light, bold] }).at.map((ps) => ps.length)).toEqual([5, 5]);
});

/** The sharpest turn, in degrees, at a point between two curves of the glyph. */
function kink({ points, ends }: Glyph): number {
  let most = 0;
  ends.forEach((end, k) => {
    const ring = points.slice(k ? ends[k - 1]! + 1 : 0, end + 1);
    ring.forEach((q, i) => {
      const a = ring.at(i - 1)!, b = ring[(i + 1) % ring.length]!;
      if (!q.on || a.on || b.on) return;
      const u = p(q.x - a.x, q.y - a.y), v = p(b.x - q.x, b.y - q.y);
      most = Math.max(most, Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * (180 / Math.PI));
    });
  });
  return most;
}

it("leaves out points on a straight edge, a step of one unit too, and keeps a corner and a curve's ends", () => {
  const ps = [[0, 0], [0, 78], [0, 318], [0, 700], [90, 700], [90, 699], [91, 699], [300, 20], [300, 0], [150, 0]] as const, on = ps.map(() => true);
  const { at } = withoutKinks({ on, ends: [ps.length - 1], at: [ps.map(([x, y]) => p(x, y))] });
  expect(at[0]!.map(({ x, y }) => `${x},${y}`).join(" ")).toMatch(/^0,0 0,700 9[01],(700|699) 300,20 300,0$/);
  // The same places with a handle in the middle: both ends of its curve stay, though they lie on straight lines.
  const bent = withoutKinks({ on: [true, true, false, true, true, true], ends: [5], at: [[p(0, 0), p(0, 100), p(0, 200), p(100, 200), p(200, 200), p(200, 0)]] });
  expect(bent.at[0]).toEqual([p(0, 0), p(0, 100), p(0, 200), p(100, 200), p(200, 200), p(200, 0)]);
});

it("keeps a point that leaves the straight edge at another weight", () => {
  const thin = [p(0, 0), p(0, 300), p(0, 700), p(100, 700), p(100, 0)], heavy = thin.map((q, i) => (i === 1 ? p(12, 300) : q));
  const count = (...at: Pt[][]) => withoutKinks({ on: thin.map(() => true), ends: [4], at }).at[0]!.length;
  expect([count(thin), count(thin, thin), count(thin, heavy)]).toEqual([4, 4, 5]);
});

it("draws the round letters of an alphabet without a kink the eye would find", () => {
  const { font } = drawnFont(blankFont(), kitDrawings(KIT)), tables = readTables(font), map = glyphMap(tables.get("cmap")!);
  const kinked = [..."OCGQSoce069"].map((c) => [c, kink(outline(tables, map.get(c.charCodeAt(0))!)!)] as const).filter(([, turn]) => turn > 1.5);
  expect(kinked).toEqual([]);
});
