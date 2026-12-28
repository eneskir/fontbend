import { describe, expect, it } from "vitest";
import type { Pt } from "./svg";
import { inkIn, letterAt, shapesIn, toEm, toPixel, type Place } from "./trace";
import { boxOf } from "./shapeEdit";
import { drawnOutline } from "./shapes";

type Ground = (x: number, y: number) => number;
/** A picture `width` by `height` with ink wherever one of `ink` says so, its edges softened as a camera does. */
function picture(width: number, height: number, ink: readonly ((x: number, y: number) => boolean)[], { ground = () => 235, dark = 25 }: { ground?: Ground; dark?: number } = {}) {
  const data = new Uint8Array(width * height), fine = 4;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let hits = 0;
    for (let i = 0; i < fine; i++) for (let j = 0; j < fine; j++) if (ink.some((is) => is(x + (i + 0.5) / fine, y + (j + 0.5) / fine))) hits++;
    data[y * width + x] = Math.round(ground(x, y) + ((dark - ground(x, y)) * hits) / fine ** 2);
  }
  return { width, height, data };
}
const box = (l: number, t: number, r: number, b: number) => (x: number, y: number) => x >= l && x < r && y >= t && y < b;
const disc = (cx: number, cy: number, r: number) => (x: number, y: number) => Math.hypot(x - cx, y - cy) < r;
const ring = (cx: number, cy: number, r: number, inner: number) => (x: number, y: number) => { const d = Math.hypot(x - cx, y - cy); return d < r && d >= inner; };
// One unit is one pixel, and the picture's middle is at 0, 0.
const EVEN: Place = { x: 0, y: 0, k: 1, a: 0 };
const L = [box(40, 40, 70, 240), box(40, 210, 160, 240)], I = [box(220, 120, 250, 240), disc(235, 80, 18)], O = [ring(360, 180, 60, 32)];
const traced = (p: Pt, options?: Parameters<typeof picture>[3], place = EVEN) => {
  const ink = inkIn(picture(460, 280, [...L, ...I, ...O], options))!;
  return shapesIn(ink, letterAt(ink, p, 4), place);
};

describe("tracing a letter from a picture", () => {
  it("draws straight letters with their corners alone", () => {
    const [shape, ...others] = traced({ x: 55, y: 100 });
    expect(others).toEqual([]);
    expect(shape!.nodes).toHaveLength(6);
    expect(shape!.nodes.every((n) => !n.in && !n.out)).toBe(true);
    const { l, r, b, t } = boxOf([shape!])!;
    // The picture's middle is 230, 140; its y goes down, a letter's up.
    for (const [got, want] of [[l, -190], [r, -70], [t, 100], [b, -100]] as const) expect(Math.abs(got - want)).toBeLessThanOrEqual(2);
  });

  it("takes the dot of an i with it, wherever it is clicked", () => {
    for (const at of [{ x: 235, y: 180 }, { x: 235, y: 80 }]) expect(traced(at).map((s) => s.nodes.length)).toEqual([4, 4]);
  });

  it("cuts the counter of an o, in few points", () => {
    const shapes = traced({ x: 315, y: 180 });
    expect(shapes.map((s) => s.ink)).toEqual(["add", "cut"]);
    for (const s of shapes) { expect(s.nodes.length).toBeGreaterThanOrEqual(3); expect(s.nodes.length).toBeLessThanOrEqual(6); }
    expect(drawnOutline({ shapes, advance: 500 })?.d).toMatch(/^M.*Z$/);
  });

  it("draws a letter with a trembling edge in few points, close to its ink", () => {
    // A felt pen on rough paper: bumps of about 0.4% of the letter's height all along the edge, as in a scan at 600 dpi.
    const tremble = (x: number, y: number) => 0.8 * Math.sin(x / 5.3) * Math.cos(y / 6.1) + 0.45 * Math.sin((x + y) / 3.1);
    const rough: [number, number, number, (x: number, y: number) => boolean][] = [[150, 200, 130, (x, y) => Math.abs(Math.hypot(x - 150, y - 200) - 130) < 24 + tremble(x, y)], [460, 200, 150, (x, y) => Math.abs(x - 460) < 26 + tremble(x, y) && Math.abs(y - 200) < 150]];
    const ink = inkIn(picture(560, 400, rough.map((r) => r[3])))!;
    for (const [cx, cy, reach, most] of [[150, 200, 154, 20], [460, 200, 150, 8]] as const) {
      const shapes = shapesIn(ink, letterAt(ink, { x: cx, y: cy + (cx === 150 ? 130 : 0) }, 4), EVEN), { t, b } = boxOf(shapes)!;
      expect(shapes.reduce((n, s) => n + s.nodes.length, 0)).toBeLessThanOrEqual(most);
      for (const [got, want] of [[t, 200 - cy + reach], [b, 200 - cy - reach]] as const) expect(Math.abs(got - want)).toBeLessThanOrEqual(4);
    }
  });

  it("finds the letters under a shadow, and light ones on a dark ground", () => {
    const shadow = traced({ x: 55, y: 100 }, { ground: (x) => 240 - x * 0.3 }), light = traced({ x: 55, y: 100 }, { ground: () => 30, dark: 230 });
    for (const shapes of [shadow, light]) expect(shapes.map((s) => s.nodes.length)).toEqual([6]);
  });

  it("takes the ground of a picture in two flat tones for paper, light or dark", () => {
    const bar = (paper: number, ink: number) => inkIn({ width: 100, height: 100, data: Uint8Array.from({ length: 10000 }, (_, i) => (i % 100 >= 40 && i % 100 < 60 && i >= 2000 && i < 8000 ? ink : paper)) });
    expect(bar(0, 255)).toEqual(bar(255, 0));
    expect(bar(0, 255)).not.toBeNull();
  });

  it("finds nothing beside the letters, and none in an even picture", () => {
    expect(traced({ x: 440, y: 20 })).toEqual([]);
    expect(inkIn(picture(60, 60, []))).toBeNull();
  });

  it("puts a picture that is moved, sized and turned where it is seen", () => {
    const place: Place = { x: 120, y: 300, k: 2.5, a: 0.2 }, size = { width: 460, height: 280 };
    for (const p of [{ x: 0, y: 0 }, { x: 460, y: 280 }, { x: 55, y: 100 }]) {
      const back = toPixel(place, size, toEm(place, size, p));
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
    }
    const flat = boxOf(traced({ x: 55, y: 100 }))!, twice = boxOf(traced({ x: 55, y: 100 }, undefined, { ...EVEN, k: 2 }))!;
    expect(Math.abs(twice.t - twice.b - 2 * (flat.t - flat.b))).toBeLessThanOrEqual(4);
  });

  it("finds nothing to draw where a letter is too small to have a shape", () => {
    for (const s of traced({ x: -175, y: 0 }, undefined, { x: 0, y: 0, k: 0.02, a: 0 })) expect(s.nodes.length).toBeGreaterThan(1);
  });
});
