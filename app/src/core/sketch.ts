/**
 * A line the user draws over a letter to show an AI where an edge should go: what the hand did, as few smooth curves,
 * written as an AI writes a shape's corners and free curves (cli/shapeText), so that it can take them over.
 *
 *   786,303 (822,330 838,412) 918,422     a point, the two handles of a curve, the next point; without handles a straight line
 */
import { calm } from "./brush";
import { along, turn } from "./fit";
import type { Pt } from "./svg";

const PLACE = "-?[0-9]{1,5},-?[0-9]{1,5}";
/** One line, to be built into a longer expression. */
export const LINE = `${PLACE}(?: (?:[(]${PLACE} ${PLACE}[)] )?${PLACE})+`;
const WHOLE = new RegExp(`^${LINE}$`);
/** The most characters of one line, and lines of one note. */
export const LINE_MAX = 2000, LINES_MAX = 20;
export const isLine = (v: unknown): v is string => typeof v === "string" && v.length <= LINE_MAX && WHOLE.test(v);

/** Between two places the hand is followed, and how far a curve may stray from it, in thousandths of an em. */
const STEP = 6, LOOSE = 5;
/** Within so many places the hand turns by so much, in radians, where a corner is meant. */
const NEAR = 4, SHARP = 0.9;

const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y), way = (a: Pt, b: Pt): Pt => { const d = far(a, b) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }; };
const said = (p: Pt) => `${Math.round(p.x)},${Math.round(p.y)}`;

/** Places one step apart, shakes and all. */
function stepped(places: readonly Pt[]): Pt[] {
  const out = [places[0]!];
  for (const p of places) for (let a = out.at(-1)!; far(a, p) >= STEP; a = out.at(-1)!) { const u = way(a, p); out.push({ x: a.x + u.x * STEP, y: a.y + u.y * STEP }); }
  if (far(out.at(-1)!, places.at(-1)!) > 1) out.push(places.at(-1)!);
  return out;
}

/** The places from one corner to the next. */
function runs(places: readonly Pt[]): Pt[][] {
  const turns = places.map((p, i) => { const a = places[i - NEAR], b = places[i + NEAR]; return a && b ? turn(way(a, p), way(p, b)) : 0; }), out: Pt[][] = [];
  let from = 0;
  turns.forEach((v, i) => {
    if (v < SHARP || turns.slice(Math.max(0, i - NEAR), i).some((o) => o >= v) || turns.slice(i + 1, i + 1 + NEAR).some((o) => o > v)) return;
    out.push(places.slice(from, i + 1));
    from = i;
  });
  return [...out, places.slice(from)];
}

/** What follows the first of the places: the rest of the line's text. */
function curves(p: readonly Pt[], leaves: Pt, arrives: Pt): string[] {
  const a = p[0]!, d = p.at(-1)!, u = way(a, d);
  if (p.every((q) => Math.abs((q.x - a.x) * u.y - (q.y - a.y) * u.x) < LOOSE / 2)) return [said(d)];
  const { curve, off } = along(p.slice(1, -1), a, leaves, d, arrives);
  if (curve?.out && curve.in && (off <= LOOSE || p.length < 8)) return [`(${said(curve.out)} ${said(curve.in)}) ${said(d)}`];
  if (p.length < 8) return [said(d)];
  const m = p.length >> 1, on = way(p[m - 2]!, p[m + 2]!);
  return [...curves(p.slice(0, m + 1), leaves, on), ...curves(p.slice(m), on, arrives)];
}

/** The way a hand went, in thousandths of an em, as a line's text; null for a mere dot. */
export function lineOf(places: readonly Pt[]): string | null {
  if (!places.length) return null;
  const all = stepped(places);
  if (all.length < 3) return null;
  const text = [said(all[0]!), ...runs(all).flatMap((run) => {
    const p = calm(run.map((q) => ({ ...q, wide: 1 })), STEP), n = Math.min(2, p.length - 1);
    return p.length < 2 ? [] : curves(p, way(p[0]!, p[n]!), way(p.at(-1 - n)!, p.at(-1)!));
  })].join(" ");
  return isLine(text) ? text : null;
}

/** The line's places and handles in turn. */
export const placesOf = (line: string): Pt[] => (line.match(new RegExp(PLACE, "g")) ?? []).map((p) => { const [x, y] = p.split(",").map(Number); return { x: x!, y: y! }; });

/** The line as an SVG path; `at` puts a place on the screen. */
export const pathOf = (line: string, at: (p: Pt) => string): string =>
  (line.match(new RegExp(`[(]${PLACE} ${PLACE}[)] ${PLACE}|${PLACE}`, "g")) ?? []).map((part, i) => (part[0] === "(" ? "C" : i ? "L" : "M") + placesOf(part).map(at).join(" ")).join("");
