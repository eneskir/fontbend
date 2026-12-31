/**
 * A shape as a line of text that a person or an AI writes and reads (cli/source): its corners, each with how far a
 * curve cuts it off. "cut " in front takes ink away instead of adding it.
 *
 *   50,0 50,700 400,700/120 400,0        a stem with its upper right corner rounded by 120
 *   400,700/180,90                       the curve starts 180 before the corner and ends 90 after it
 *   400,700/180,90~62                    its handles reach 62% of the way to the corner; 55 is a circle's; ~62,70 for each side
 *   30,494 (30,279 286,361) 286,146      a curve of any form between two corners, with its two handles
 *   M50 0L50 700C…Z                      an SVG path, y up; read, never written
 *
 * A word in front makes strokes (cli/stroke, and cli/arch for arch and bowl) of the corners; they are read, never written:
 *
 *   stroke 108,90 0,700 188,0            ink along this way, 108 thick where it runs upright, 90 where level
 *   stroke 108,90 outside 0,0 0,500/90 300,500/90 300,0      the way is the outer edge of a stroke that turns
 *   stroke 108,90 left 0,700 188,0       the way is one edge of it, its ink lies to the left
 *   stroke 108,90 round 108,90 188,600   its ends are half circles; after outside, left or right too, and in arch
 *   stroke 108,90 level 0,700 700,0      its ends are cut level; or upright, or across: straight across its way
 *   stroke 108,90 to 40,34 0,700 188,0   it gets thinner evenly, 40 and 34 where it ends; its way has no corners
 *   ring 108,90 0,0 0,700/300 400,700/300 400,0      the outside of a stroke that runs all round
 *   ring 108,90,12 …                     12: the radius of corners inside, where a curve is tighter than the stroke is thick
 *   arch 108,90 0,0 380,510              n's arch, from the foot of its stem to the far corner; bowl is that of b
 */
import type { Node, Shape } from "../core/shapes";
import type { Pt } from "../core/svg";
import { grown, short } from "./arch";
import { ENDS, ringOf, SIDES, strokeOf, type Ends, type Pen, type Side } from "./stroke";
import { taperedOf } from "./taper";

/** How far a curve's handles reach to its corner, in percent, where the text gives nothing else: as in a circle. */
const ROUND = 55;
type Corner = Pt & { readonly before: number; readonly after: number; readonly leaves: number; readonly arrives: number };
/** The two handles of a curve written out between two corners. */
type Bend = readonly [Pt, Pt];
type Open = { -readonly [K in keyof Node]: Node[K] };
/** Told of a corner whose radius was more than its sides have room for. */
export type Less = (corner: Pt & { readonly asked: number; readonly got: number }) => void;

const NUMBER = "-?[0-9]*[.]?[0-9]+", CORNER = new RegExp(`^(${NUMBER}),(${NUMBER})(?:/(${NUMBER})(?:,(${NUMBER}))?(?:~(${NUMBER})(?:,(${NUMBER}))?)?)?$`), BEND = new RegExp(`^[(] *(${NUMBER}),(${NUMBER}) +(${NUMBER}),(${NUMBER}) *[)]$`);
const PEN = new RegExp(`^(${NUMBER})(?:,(${NUMBER})(?:,(${NUMBER}))?)?$`);
const n = Math.round, whole = (x: number, y: number): Pt => ({ x: n(x), y: n(y) }), same = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
const apart = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y), between = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A line of text as the shapes it draws; an error says what is wrong with it. `less`: told of each corner that had no room for its radius. */
export function readShapes(text: string, less?: Less): Shape[] {
  const m = /^(cut +)?(stroke|ring|arch|bowl)( .*)?$/.exec(text.trim().replace(/\s+/g, " "));
  if (!m) return [readShape(text, less)];
  const [, cut, word, rest = ""] = m, [thick = "", ...others] = rest.trim().split(" "), size = PEN.exec(thick);
  if (!size) throw new Error(`write how thick it is after "${word}": ${word} 108,90 for upright and level`);
  const upright = Number(size[1]), pen = { upright, level: Number(size[2] ?? upright), inside: Math.max(0, Number(size[3] ?? 0)) };
  let side: Side = "middle", ends: Ends = "nearer", last: Pen | null = null;
  for (;;) {
    const next = others[0];
    if (word === "stroke" && SIDES.some((s) => s === next)) side = others.shift() as Side;
    else if ((word === "stroke" && ENDS.some((s) => s === next)) || (word === "arch" && next === "round")) ends = others.shift() as Ends;
    else if (word === "stroke" && next === "to") {
      const to = PEN.exec(others[1] ?? "");
      if (!to || Number(to[1]) <= 0 || Number(to[2] ?? to[1]) <= 0) throw new Error('write how thick it is where it ends after "to": stroke 90,78 to 40,34');
      last = { upright: Number(to[1]), level: Number(to[2] ?? to[1]), inside: 0 };
      others.splice(0, 2);
    } else break;
  }
  const round = ends === "round";
  if (Math.min(upright, pen.level) <= 0) throw new Error("a stroke is thicker than 0");
  if (Number(size[3] ?? 0) < 0) throw new Error("the radius of the corners inside is 0 or more");
  const [corners, bends] = readCorners(others.join(" ")), first = corners[0], end = corners.at(-1);
  if (!first || !end) throw new Error("it is empty");
  if (word === "arch" || word === "bowl") {
    if (cut) throw new Error(`${/^[aeiou]/.test(word) ? "an" : "a"} ${word} can't be cut out; write its outline as "cut …"`);
    if (corners.length !== 2 || bends.some((b) => b)) throw new Error(`${word} takes two corners: the foot of its stem, then the far side at the top, as in ${word} 90,78 0,0 380,510`);
    if (first.before || first.after) throw new Error(`only the second corner of ${word} takes a radius`);
    return grown(word, pen, first, end, less, round).map((contour, i) => ({ ink: i ? "cut" : "add", nodes: finished(cornerNodes(contour.map((c) => ({ ...c, leaves: end.leaves, arrives: end.arrives })), contour.map(() => null))) }));
  }
  if (word === "ring") {
    if (cut) throw new Error('a ring has its hole already; to cut one out write its outside as "cut …"');
    return ringOf(cornerNodes(corners, bends, false, less, exact), pen, corners).map((s) => ({ ...s, nodes: finished(s.nodes) }));
  }
  const closed = corners.length > 2 && same(first, end);
  if (bends.at(-1)) throw new Error("a stroke needs a point after its last curve");
  if (closed && last) throw new Error('only a stroke with two ends gets thinner: leave "to" out');
  if (cut && closed) throw new Error("only a stroke with two ends can be cut out");
  if (first.before || first.after || end.before || end.after) throw new Error("the ends of a stroke take no radius (what follows a / is one; half of x is x*.5); for round ends write 'round' after the thickness");
  const nodes = closed ? cornerNodes(corners.slice(0, -1), bends.slice(0, -1), false, less, exact) : cornerNodes(corners, bends, true, less, exact);
  return (last ? taperedOf(nodes, pen, last, side, ends, corners) : strokeOf(nodes, pen, side, closed, corners, ends)).map((s) => ({ ink: cut ? "cut" : s.ink, nodes: finished(s.nodes) }));
}

/** A shape's text as its points; an error says what is wrong with it. */
export function readShape(text: string, less?: Less): Shape {
  const all = text.trim().replace(/\s+/g, " "), cut = /^cut\b/.test(all), body = cut ? all.slice(3).trim() : all;
  if (!body) throw new Error("it is empty");
  const nodes = /^m/i.test(body) ? pathNodes(body) : cornerNodes(...readCorners(body), false, less);
  if (nodes.length < 2 || (nodes.length < 3 && !nodes.some((p) => p.in || p.out))) throw new Error("it needs at least three points");
  return { ink: cut ? "cut" : "add", nodes: finished(nodes) };
}

/** The corners, and the curve written out after each, if there is one. */
function readCorners(text: string): [Corner[], (Bend | null)[]] {
  const corners: Corner[] = [], bends: (Bend | null)[] = [];
  for (const word of text.match(/[(][^)]*[)]?|[^ (]+/g) ?? []) {
    if (word[0] !== "(") { corners.push(readCorner(word)); bends.push(null); continue; }
    const m = BEND.exec(word);
    if (!m) throw new Error(`"${word}" is no curve: write its two handles as (x,y x,y), between the corners it runs between`);
    if (!corners.length || bends.at(-1)) throw new Error(`"${word}" has to stand between two corners`);
    bends[bends.length - 1] = [{ x: Number(m[1]), y: Number(m[2]) }, { x: Number(m[3]), y: Number(m[4]) }];
  }
  return [corners, bends];
}

function readCorner(text: string): Corner {
  const m = CORNER.exec(text);
  if (!m) throw new Error(/^(mirror|flip|[0-9.,%]+%|-?[0-9.]+deg)$/.test(text) ? `"${text}" changes a part: write the outline in "parts" and use it here as "@its-name ${text}"` : `"${text}" is no corner: write x,y or x,y/radius`);
  const before = Number(m[3] ?? 0), after = Number(m[4] ?? before), leaves = Number(m[5] ?? ROUND), arrives = Number(m[6] ?? leaves);
  if (Math.min(before, after, leaves, arrives) < 0 || Math.max(leaves, arrives) > 100) throw new Error(`"${text}": a radius is over 0, and a number after ~ from 0 to 100`);
  return { x: Number(m[1]), y: Number(m[2]), before, after, leaves: leaves / 100, arrives: arrives / 100 };
}

const exact = (x: number, y: number): Pt => ({ x, y });

/** The corners as points, each rounded one as the two its curve runs between. Curves that would meet on an edge share it. A stroke's way stays `exact`: on whole units its slopes would turn a little. */
function cornerNodes(corners: readonly Corner[], bends: readonly (Bend | null)[], open = false, less?: Less, on = whole): Node[] {
  const N = corners.length, at = (i: number) => corners[(i + N) % N]!;
  bends.forEach((b, i) => { if (b && (at(i).after || at(i + 1).before)) throw new Error(`the free curve from ${at(i).x},${at(i).y} to ${at(i + 1).x},${at(i + 1).y} meets a rounded corner at ${at(i).after ? "its start" : "its end"}: leave that radius out, or round the corner on its other side only, as in ${at(i).after ? "/60,0" : "/0,60"}`); });
  // How much the edge after corner `i` has of what the two curves on it ask for.
  const share = (i: number) => { const asked = at(i).after + at(i + 1).before; return asked ? Math.min(1, apart(at(i), at(i + 1)) / asked) : 1; };
  const fit = (i: number) => Math.min(share(i - 1), share(i));
  const meets = (i: number) => { const long = apart(at(i), at(i + 1)), asked = at(i).after + at(i + 1).before; return at(i).after && at(i + 1).before && asked < long && short(long - asked, long) && fit(i) === 1 && fit(i + 1) === 1 ? long / asked : 1; };
  const out: Open[] = [];
  const add = (at: Pt, into?: Pt, leaves?: Pt) => {
    const p = on(at.x, at.y), last = out.at(-1), handles = { ...(into && { in: on(into.x, into.y) }), ...(leaves && { out: on(leaves.x, leaves.y) }) };
    if (last && apart(last, p) < 0.01) Object.assign(last, handles); else out.push({ ...p, ...handles });
  };
  corners.forEach((c, i) => {
    const fits = fit(i), before = c.before * fits * meets(i - 1), after = c.after * fits * meets(i), arrives = bends[(i - 1 + N) % N]?.[1], leaves = bends[i]?.[0];
    if (fits < 0.97) less?.({ x: c.x, y: c.y, asked: Math.max(c.before, c.after), got: Math.max(before, after) });
    if (before <= 0 && after <= 0) return add(c, arrives, leaves);
    const start = between(c, at(i - 1), before / (apart(c, at(i - 1)) || 1)), end = between(c, at(i + 1), after / (apart(c, at(i + 1)) || 1));
    const from = between(start, c, c.leaves), to = between(end, c, c.arrives);
    add(start, arrives, from);
    add(end, to, leaves);
  });
  return open ? out : closed(out);
}

/** The points without the last where it is the first again, which keeps the curve that arrives there. */
function closed(nodes: Open[]): Node[] {
  const first = nodes[0], last = nodes.at(-1);
  if (!first || !last || first === last || apart(first, last) >= 0.01) return nodes;
  if (last.in) first.in = last.in;
  return nodes.slice(0, -1);
}

const ONE_EACH = 'write each closed contour as a shape of its own, a hole as "cut …"';

/** One closed contour of an SVG path: M, then L, H, V, C or Q, with small letters from the point before. */
function pathNodes(d: string): Node[] {
  const words = d.match(new RegExp(`[a-zA-Z]|${NUMBER}`, "g")) ?? [], odd = d.replace(new RegExp(`[a-zA-Z]|${NUMBER}|[ ,]`, "g"), "");
  if (odd) throw new Error(`"${odd[0]}" does not belong in a path`);
  const nodes: Open[] = [];
  let i = 0, command = "", x = 0, y = 0;
  const number = () => {
    const w = words[i++];
    if (w === undefined || /[a-zA-Z]/.test(w)) throw new Error(`a number is missing in the "${command}" after ${x},${y}`);
    return Number(w);
  };
  while (i < words.length) {
    if (/[a-zA-Z]/.test(words[i]!)) command = words[i++]!;
    const up = command.toUpperCase(), ox = command === up ? 0 : x, oy = command === up ? 0 : y, pt = (): Pt => ({ x: ox + number(), y: oy + number() });
    if (up === "Z") { if (i < words.length) throw new Error(ONE_EACH); break; }
    if (up === "M") {
      if (nodes.length) throw new Error(ONE_EACH);
      ({ x, y } = pt());
      nodes.push(whole(x, y));
      command = command === "M" ? "L" : "l";
    } else if (up === "L" || up === "H" || up === "V") {
      if (up === "L") ({ x, y } = pt()); else if (up === "H") x = ox + number(); else y = oy + number();
      nodes.push(whole(x, y));
    } else if (up === "C" || up === "Q") {
      const from = { x, y }, a = pt(), b = up === "C" ? pt() : a, to = pt(), [one, two] = up === "C" ? [a, b] : [between(from, a, 2 / 3), between(to, a, 2 / 3)];
      nodes.at(-1)!.out = whole(one.x, one.y);
      ({ x, y } = to);
      nodes.push({ ...whole(x, y), in: whole(two.x, two.y) });
    } else throw new Error(`"${command}" is not read in a path: use M L H V C Q Z`);
  }
  return closed(nodes);
}

/** A handle that stands on its point is none. */
const bare = ({ in: into, out, smooth: _, ...p }: Node): Node => ({ ...p, ...(into && !same(into, p) && { in: into }), ...(out && !same(out, p) && { out }) });

/** A point whose two handles lie on one line goes on as one when it is dragged. */
function smoothed(p: Node): Node {
  if (!p.in || !p.out) return p;
  const a = { x: p.x - p.in.x, y: p.y - p.in.y }, b = { x: p.out.x - p.x, y: p.out.y - p.y }, l = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
  return l && (a.x * b.x + a.y * b.y) / l > 0.9995 ? { ...p, smooth: true } : p;
}

const finished = (nodes: readonly Node[]): Node[] => nodes.map(bare).map(smoothed);

/** The shape as text. `loose`: points and handles may come back a unit or two off, for a shorter text of a shape that is still to be changed. */
export const writeShape = ({ ink, nodes }: Shape, loose = false): string => (ink === "cut" ? "cut " : "") + cornersOf(nodes.map(bare), loose ? 2 : 0);

/** The points as corners that give them again, at most `off` units away; a curve that is no rounded corner is written out. */
function cornersOf(nodes: readonly Node[], off: number): string {
  const N = nodes.length, wrap = (i: number) => (i + N) % N, at = (i: number) => nodes[wrap(i)]!, curved = (i: number) => !!(at(i).out || at(i + 1).in);
  const corners = nodes.map((a, i) => { const b = at(i + 1); return a.out && b.in ? cornerOf(a, a.out, b.in, b) : null; });
  const near = (a: Pt | undefined, b: Pt | undefined) => (a && b ? apart(a, b) <= off : !a && !b), bent = (i: number) => curved(i) && !corners[wrap(i)];
  for (;;) {
    const text = nodes.flatMap((a, i) => {
      const b = at(i + 1), pair = (p: Pt) => `${p.x},${p.y}`;
      // A point where a curve goes on as it came is on an edge between two corners, and needs no word of its own.
      const passes = (curved(i - 1) || curved(i)) && !bent(i - 1) && !bent(i) && runsOn(a.in ?? at(i - 1), a, a.out ?? b);
      return [...(passes ? [] : [pair(a)]), ...(corners[i] ? [corners[i]!] : bent(i) ? [`(${pair(a.out ?? a)} ${pair(b.in ?? b)})`] : [])];
    }).join(" ");
    let back: readonly Node[] = [];
    try { back = readShape(text).nodes; } catch { /* too few corners to be a shape */ }
    const wrong = nodes.findIndex((p, i) => { const q = back[i]; return !q || !near(p, q) || !near(p.in, q.in) || !near(p.out, q.out); });
    if (wrong < 0 && back.length === N) return text;
    // The curves at the first point that comes back elsewhere are written out; then, one by one, those that are left.
    const beside = wrong < 0 ? [] : [wrong, wrap(wrong - 1)].filter((i) => corners[i]), next = beside.length ? beside : [corners.findIndex((c) => c)];
    if (next[0] === -1) return text;
    for (const i of next) corners[i] = null;
  }
}

/** Whether a point lies on the one line its two sides run along. */
function runsOn(from: Pt, p: Pt, to: Pt): boolean {
  const a = { x: p.x - from.x, y: p.y - from.y }, b = { x: to.x - p.x, y: to.y - p.y };
  return a.x * b.x + a.y * b.y > 0 && Math.abs(a.x * b.y - a.y * b.x) <= Math.max(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y));
}

/** The corner a curve cuts off, where the lines through its two handles meet; null where they do not ahead of both. */
function cornerOf(a: Pt, out: Pt, into: Pt, b: Pt): string | null {
  const u = { x: out.x - a.x, y: out.y - a.y }, v = { x: into.x - b.x, y: into.y - b.y }, cross = u.x * v.y - u.y * v.x;
  if (Math.abs(cross) < 1e-6) return null;
  const s = ((b.x - a.x) * v.y - (b.y - a.y) * v.x) / cross, k = whole(a.x + u.x * s, a.y + u.y * s), one = apart(a, k), two = apart(b, k);
  if (s <= 0 || (k.x - b.x) * v.x + (k.y - b.y) * v.y <= 0) return null;
  const before = n(one), after = n(two), leaves = n((apart(a, out) / one) * 100), arrives = n((apart(b, into) / two) * 100);
  if (Math.max(leaves, arrives) > 100) return null;
  // One number for both sides where neither handle moves by more than half a unit for it.
  const both = leaves === arrives ? leaves : [ROUND, leaves, arrives, n((leaves + arrives) / 2)].find((r) => Math.abs(apart(a, out) - one * r / 100) <= 0.75 && Math.abs(apart(b, into) - two * r / 100) <= 0.75);
  return `${k.x},${k.y}/${before}${after === before ? "" : `,${after}`}${both === ROUND ? "" : `~${both ?? `${leaves},${arrives}`}`}`;
}
