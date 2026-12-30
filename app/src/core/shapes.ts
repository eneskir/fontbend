/**
 * A letter as the shapes it is built from: each adds ink or cuts it away, in order, over the ones before it. The
 * shapes stay as the user draws them, with cubic curves; the letter they make is one clean Outline (core/svg), which
 * goes on like any other drawing (core/draw).
 */
import { keyText, readKey } from "./ligatures";
import { fewer, nodesOn } from "./fewest";
import { CORNER } from "./fit";
import { segments, type Segment } from "./glyf";
import { region, reversed, united, type Contours } from "./planar";
import { cubicToQuads, readOutline, type Outline, type Pt } from "./svg";

/** A point of a shape, in whole thousandths of an em, y up. A side without a handle runs straight. */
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

const point = (p: Pt) => `${p.x},${p.y}`;

/** "a50,0;170,0;170,740o200,740s…c…": each shape a letter for what it does, then its points, each with its handles. */
const shapeText = ({ ink, nodes }: Shape): string => (ink === "add" ? "a" : "c")
  + nodes.map((n) => point(n) + (n.in ? `i${point(n.in)}` : "") + (n.out ? `o${point(n.out)}` : "") + (n.smooth ? "s" : "")).join(";");

/** "62.a…c…|6f.a…": the shapes of each letter that keeps them, under its code point (hex); "" for none. */
export const shapesText = (drawings: Readonly<Record<string, { readonly shapes?: readonly Shape[] }>>): string =>
  Object.entries(drawings).flatMap(([c, { shapes }]) => (shapes?.length ? [`${keyText(c)}.${shapes.map(shapeText).join("")}`] : [])).join("|");

const NODE = /^(-?[0-9]{1,5}),(-?[0-9]{1,5})(?:i(-?[0-9]{1,5}),(-?[0-9]{1,5}))?(?:o(-?[0-9]{1,5}),(-?[0-9]{1,5}))?(s?)$/;

function readNode(text: string): Node | null {
  const m = NODE.exec(text);
  if (!m) return null;
  const at = (i: number): Pt => ({ x: Number(m[i]), y: Number(m[i + 1]) });
  return { ...at(1), ...(m[3] !== undefined && { in: at(3) }), ...(m[5] !== undefined && { out: at(5) }), ...(m[7] && { smooth: true }) };
}

/** Each letter's shapes in `text`; a letter that can't be read is left out, and stays the outline it was saved as. */
export function readShapes(text: string): ReadonlyMap<string, readonly Shape[]> {
  const letters = new Map<string, readonly Shape[]>();
  for (const letter of text.split("|")) {
    const m = /^([0-9a-f-]+)[.]([ac].+)$/.exec(letter), key = m ? readKey(m[1]!) : "";
    if (!m || !key) continue;
    const shapes = m[2]!.split(/(?=[ac])/).flatMap((s): Shape[] => {
      const read = s.slice(1).split(";").map(readNode), nodes = read.filter((n) => n !== null);
      return nodes.length === read.length ? [{ ink: s[0] === "a" ? "add" : "cut", nodes }] : [];
    });
    if (shapes.length === m[2]!.match(/[ac]/g)!.length && shapes.some((s) => s.ink === "add" && s.nodes.length > 1)) letters.set(key, shapes);
  }
  return letters;
}

/** How far the letter's curves may lie from the drawn ones, in thousandths of an em. */
const TOLERANCE = 0.3;

const line = (a: Pt, b: Pt): Segment => ({ x0: a.x, y0: a.y, cx: null, cy: null, x1: b.x, y1: b.y });

/** The shape's edge as the lines and curves a font draws. */
export function edgeOf({ nodes }: Shape): Segment[] {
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
  const whole = shapes.filter((s) => s.nodes.length > 1);
  if (!whole.length) return [];
  // In one pass over all of them: at each point the last shape that covers it says whether there is ink.
  const ink = region(whole.map((s) => [edgeOf(s)]), (turns) => turns.reduce((on, n, i) => (n === 0 ? on : whole[i]!.ink === "add"), false));
  // Edges that nearly run into one line can leave a gap when all meet at once; two at a time they close.
  return ink ?? whole.reduce<Contours | null>((before, s) => before && region([before, [edgeOf(s)]], ([was, here]) => (here === 0 ? was !== 0 : s.ink === "add")), []);
}

/** A clean edge as an Outline's path, in whole units, clockwise around the ink. */
export const outlineOf = (ink: Contours): string => {
  const n = Math.round, whole = (s: Segment): Segment => ({ x0: n(s.x0), y0: n(s.y0), cx: s.cx === null ? null : n(s.cx), cy: s.cy === null ? null : n(s.cy), x1: n(s.x1), y1: n(s.y1) });
  // On whole units a short piece can end where it starts, and a sliver between two edges can lose all it holds.
  return reversed(ink).map((contour) => contour.map(whole).filter((s) => s.x0 !== s.x1 || s.y0 !== s.y1)).filter((contour) => contour.length && !sliver(contour)).map((contour) => `M${contour[0]!.x0} ${contour[0]!.y0}`
    + contour.map((s) => (s.cx === null ? `L${s.x1} ${s.y1}` : `Q${s.cx} ${s.cy} ${s.x1} ${s.y1}`)).join("") + "Z").join("");
};

/** The letter the shapes make; null when they leave no ink or do not close. */
export function drawnOutline({ shapes, advance }: Drawn): Outline | null {
  const ink = inkOf(shapes);
  if (!ink) return null;
  const d = outlineOf(ink);
  return d && readOutline(d, 1000) ? { d, advance: Math.round(advance) } : null;
}

/** Twice the area inside the contour: ink counts up, a hole down. */
const area = (contour: readonly Segment[]) => contour.reduce((n, s) => {
  const cx = s.cx ?? s.x1, cy = s.cy ?? s.y1;
  // A curve takes in two thirds of what lies between its chord and its control point.
  return n + (s.x0 * s.y1 - s.x1 * s.y0 + 2 * (s.x0 * cy - cx * s.y0 + cx * s.y1 - s.x1 * cy)) / 3;
}, 0);

/** Whether a closed contour is less than a unit wide, all along. */
const sliver = (contour: readonly Segment[]) => Math.abs(area(contour)) < contour.reduce((n, s) => n + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0);

/** A clean edge, its ink on the left, taken apart to be edited: its ink as shapes that add, its holes as shapes that cut. */
export function shapesFrom({ ink, advance }: { readonly ink: Contours; readonly advance: number }): Drawn {
  // Parts of a font that overlap can leave slivers no wider than a unit, which are no shapes to edit.
  const wide = (c: readonly Segment[]) => Math.abs(area(c)) > 2 * c.reduce((n, s) => n + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0);
  // An outer edge holds more than what lies in it, so the larger comes first.
  const shapes = ink.filter(wide).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a))).map((contour): Shape =>
    ({ ink: area(contour) > 0 ? "add" : "cut", nodes: nodesOn(fewer(contour), CORNER) }));
  return { shapes, advance: Math.round(advance) };
}

/** A finished letter taken apart to be edited; null when it has no ink. */
export function shapesOf(outline: Outline): Drawn | null {
  const glyph = readOutline(outline.d, 1000), ink = glyph && united(segments(glyph));
  return ink?.length ? shapesFrom({ ink, advance: outline.advance }) : null;
}
