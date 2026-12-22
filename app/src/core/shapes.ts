/**
 * A letter as the shapes it is built from: each adds ink or cuts it away, in order, over the ones before it. The
 * shapes stay as the user draws them, with cubic curves; the letter they make is one clean Outline (core/svg), which
 * goes on like any other drawing (core/draw).
 */
import { segments, type Segment } from "./glyf";
import { region, reversed, united, type Contours } from "./planar";
import { cubicToQuads, readOutline, type Outline, type Pt } from "./svg";

/** A point of a shape, in thousandths of an em, y up. A side without a handle runs straight. */
export type Node = {
  readonly x: number;
  readonly y: number;
  /** The handle of the curve that arrives here. */
  readonly in?: Pt;
  /** The handle of the curve that leaves from here. */
  readonly out?: Pt;
  /** Its two handles stay on one line. */
  readonly smooth?: boolean;
};

/** A closed contour that adds ink or cuts it away. */
export type Shape = { readonly ink: "add" | "cut"; readonly nodes: readonly Node[] };

/** A letter's shapes and its advance, in thousandths of an em, room on the left included. */
export type Drawn = { readonly shapes: readonly Shape[]; readonly advance: number };

/** How far the letter's curves may lie from the drawn ones, in thousandths of an em. */
const TOLERANCE = 0.3;
/** Handles that turn less than this, in radians, count as one line. */
const STRAIGHT = 0.03;

const line = (a: Pt, b: Pt): Segment => ({ x0: a.x, y0: a.y, cx: null, cy: null, x1: b.x, y1: b.y });

/** The shape's edge as the lines and curves a font draws. */
function edge({ nodes }: Shape): Segment[] {
  return nodes.flatMap((a, i) => {
    const b = nodes[(i + 1) % nodes.length]!;
    if (!a.out && !b.in) return [line(a, b)];
    const quads: Parameters<typeof cubicToQuads>[5] = [];
    cubicToQuads(a, a.out ?? a, b.in ?? b, b, TOLERANCE, quads);
    let from: Pt = a;
    return quads.map((s) => {
      const segment = s.kind === "L" ? line(from, s.to) : { x0: from.x, y0: from.y, cx: s.c.x, cy: s.c.y, x1: s.to.x, y1: s.to.y };
      from = s.to;
      return segment;
    });
  });
}

/** The clean edge of the ink the shapes leave, the ink on its left; null when the pieces do not close. */
export function inkOf(shapes: readonly Shape[]): Contours | null {
  let ink: Contours | null = [];
  for (const shape of shapes) {
    const adds = shape.ink === "add";
    if (!ink || shape.nodes.length < 2 || (!adds && !ink.length)) continue;
    ink = region([ink, [edge(shape)]], ([before, here]) => (adds ? before !== 0 || here !== 0 : before !== 0 && here === 0));
  }
  return ink;
}

/** The letter the shapes make; null when they leave no ink or do not close. */
export function drawnOutline({ shapes, advance }: Drawn): Outline | null {
  const ink = inkOf(shapes);
  if (!ink) return null;
  const n = Math.round, d = reversed(ink).map((contour) => `M${n(contour[0]!.x0)} ${n(contour[0]!.y0)}`
    + contour.map((s) => (s.cx === null ? `L${n(s.x1)} ${n(s.y1)}` : `Q${n(s.cx)} ${n(s.cy!)} ${n(s.x1)} ${n(s.y1)}`)).join("") + "Z").join("");
  return d && readOutline(d, 1000) ? { d, advance: n(advance) } : null;
}

/** Twice the area inside the contour, its curves as their control polygon: ink counts up, a hole down. */
const area = (contour: readonly Segment[]) => contour.reduce((n, s) => {
  const cx = s.cx ?? s.x1, cy = s.cy ?? s.y1;
  return n + s.x0 * cy - cx * s.y0 + cx * s.y1 - s.x1 * cy;
}, 0);

/** A finished letter taken apart to be edited: its ink as shapes that add, its holes as shapes that cut. */
export function shapesOf(outline: Outline): Drawn | null {
  const glyph = readOutline(outline.d, 1000), clean = glyph && united(segments(glyph));
  if (!clean?.length) return null;
  // An outer edge holds more than what lies in it, so the larger comes first.
  const shapes = [...clean].sort((a, b) => Math.abs(area(b)) - Math.abs(area(a))).map((contour): Shape => ({
    ink: area(contour) > 0 ? "add" : "cut",
    nodes: contour.map((s, i): Node => {
      const before = contour.at(i - 1)!, at = { x: s.x0, y: s.y0 };
      // A quadratic curve is the cubic one with its handles two thirds of the way to its control point.
      const handle = (c: Segment): Pt | undefined => (c.cx === null ? undefined : { x: at.x + (2 / 3) * (c.cx - at.x), y: at.y + (2 / 3) * (c.cy! - at.y) });
      const arrives = handle(before), leaves = handle(s);
      const a = { x: at.x - (before.cx ?? before.x0), y: at.y - (before.cy ?? before.y0) }, b = { x: (s.cx ?? s.x1) - at.x, y: (s.cy ?? s.y1) - at.y };
      const turn = Math.abs(Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y));
      return { ...at, ...(arrives && { in: arrives }), ...(leaves && { out: leaves }), ...((arrives || leaves) && turn < STRAIGHT && { smooth: true }) };
    }),
  }));
  return { shapes, advance: outline.advance };
}
