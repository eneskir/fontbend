/**
 * An alphabet from a handful of numbers: every letter is put together from the same parts, stems, bars, bowls and
 * diagonals, so one number changes them all. The letters are plain shapes (core/shapes), so each one can be taken
 * further by hand; the numbers are kept, and the letters made again from them.
 */
import { BLANK_CHARS } from "./blank";
import type { Drawing, Drawings } from "./draw";
import { branching, INNER, meeting, within, type Rounding } from "./joins";
import { kitAccents, kitLatin, type Accent } from "./kitLatin";
import { OVERSHOOT, withOwnAccents } from "./ownAccents";
import { handOf, ownSigns } from "./ownSigns";
import { kitSigns } from "./kitSigns";
import { boxOf, inkBoxOf, moveNodes, rectangle } from "./shapeEdit";
import { drawnOutline, shapesOf, type Drawn, type Node, type Shape } from "./shapes";
import type { Outline, Pt } from "./svg";

export type Kit = {
  /** Thickness of the upright strokes, and of the level ones, in thousandths of an em. */
  readonly stem: number;
  readonly bar: number;
  /** The space inside the letters, in percent. */
  readonly width: number;
  /** How far corners round: 0 square, 100 as far as they go. */
  readonly round: number;
  /** Height of the small letters. */
  readonly small: number;
  /** Thickness of the second upright stroke of a letter, in percent of the first. */
  readonly second: number;
  /** How deep a notch thins the places where strokes meet. */
  readonly notch: number;
  /** Room between the letters, in percent. */
  readonly room: number;
};
export type KitPart = keyof Kit;

export const KIT_RANGE: Readonly<Record<KitPart, { readonly min: number; readonly max: number }>> = {
  stem: { min: 20, max: 260 }, bar: { min: 20, max: 220 }, width: { min: 40, max: 180 }, round: { min: 0, max: 100 },
  small: { min: 380, max: 640 }, second: { min: 20, max: 100 }, notch: { min: 0, max: 100 }, room: { min: 40, max: 200 },
};
export const KIT_PARTS = Object.keys(KIT_RANGE) as KitPart[];
export const KIT: Kit = { stem: 90, bar: 78, width: 100, round: 100, small: 500, second: 100, notch: 0, room: 100 };

/** Alphabets to start from, each far enough from the others to be a look of its own. */
export const KITS = {
  plain: KIT,
  narrow: { ...KIT, stem: 122, bar: 104, width: 58 },
  heavy: { ...KIT, stem: 205, bar: 158, width: 78 },
  square: { ...KIT, stem: 108, bar: 92, width: 92, round: 14 },
  deco: { ...KIT, stem: 178, bar: 34, width: 88, second: 24, small: 470 },
} as const satisfies Record<string, Kit>;
export type KitId = keyof typeof KITS;
export const KIT_IDS = Object.keys(KITS) as KitId[];

/** "90,78,100,100,500,100,0,100": the parts in KIT_PARTS' order. */
export const kitText = (kit: Kit): string => KIT_PARTS.map((p) => kit[p]).join(",");

export function readKit(text: string): Kit | null {
  const values = text.split(",");
  if (values.length !== KIT_PARTS.length || !values.every((v) => /^[0-9]{1,3}$/.test(v))) return null;
  const kit = Object.fromEntries(KIT_PARTS.map((p, i) => [p, Number(values[i])])) as Kit;
  return KIT_PARTS.every((p) => kit[p] >= KIT_RANGE[p].min && kit[p] <= KIT_RANGE[p].max) ? kit : null;
}

/** The capitals' height, the tall small letters', and how far the low ones reach. */
export const CAP = 700;
const TALL = 740, LOW = -200;
/** How far a handle reaches along a rounded corner: a little more than a circle's, as type is drawn. */
const BEND = 0.585;
/** A curve that leaves a stem starts this far inside it: starting right on its edge, the two would run into one line. */
const HIDDEN = 3;
const n = Math.round;
const at = (x: number, y: number): Pt => ({ x: n(x), y: n(y) });

/**
 * A closed contour of corners, each rounded as far as `rx`, `ry` say; clockwise or not is the caller's. A corner that
 * may be round has two nodes even where it ends up square, so an alphabet's letters keep their nodes at every weight
 * (core/kitWeights); `tidy` takes the spare ones out.
 */
type Corner = { readonly x: number; readonly y: number; readonly rx?: number; readonly ry?: number };
function contour(corners: readonly Corner[], ink: Shape["ink"] = "add"): Shape {
  const count = corners.length;
  const nodes = corners.flatMap((c, i): Node[] => {
    const before = corners[(i + count - 1) % count]!, after = corners[(i + 1) % count]!, { rx, ry } = c, p = at(c.x, c.y);
    if (rx === undefined || ry === undefined) return [p];
    if (rx < 5 || ry < 5) return [{ ...p, out: p }, { ...p, in: p }];
    // The corner is left along the side it is reached by, so each rounding starts and ends on a straight.
    // A side may lean by the few units that hide a curve in its stem, and still counts as upright.
    const toward = (p: Corner) => { const dx = p.x - c.x, dy = p.y - c.y; return Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx) * rx, y: 0 } : { x: 0, y: Math.sign(dy) * ry }; };
    const a = toward(before), b = toward(after);
    return [
      { ...at(c.x + a.x, c.y + a.y), out: at(c.x + a.x * (1 - BEND), c.y + a.y * (1 - BEND)), smooth: true },
      { ...at(c.x + b.x, c.y + b.y), in: at(c.x + b.x * (1 - BEND), c.y + b.y * (1 - BEND)), smooth: true },
    ];
  });
  return { ink, nodes };
}

const same = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
/** The shapes without their spare nodes: two roundings that meet leave one node, and so does a corner that is square after all. */
const tidy = (shapes: readonly Shape[]): Shape[] => shapes.flatMap((s) => {
  const nodes = s.nodes.map(({ in: before, out: after, ...p }): Node => ({ ...p, ...(before && !same(before, p) && { in: before }), ...(after && !same(after, p) && { out: after }) }));
  const kept: Node[] = [];
  for (const p of nodes) {
    const last = kept.at(-1);
    if (last && same(last, p)) kept[kept.length - 1] = { ...last, ...(p.out && { out: p.out }) };
    else kept.push(p);
  }
  const first = kept[0]!, last = kept.at(-1)!;
  if (kept.length > 2 && same(first, last)) { kept.pop(); kept[0] = { ...first, ...(last.in && { in: last.in }) }; }
  return kept.length > 1 ? [{ ...s, nodes: kept }] : [];
});

const box = (l: number, b: number, r: number, t: number, ink: Shape["ink"] = "add"): Shape => rectangle(ink, at(l, b), at(r, t));
const poly = (ink: Shape["ink"], ...points: readonly (readonly [number, number])[]): Shape => ({ ink, nodes: points.map(([x, y]) => at(x, y)) });

/** What is on a letter's side, which decides its room there. */
/** "back" takes the room beside an "open" side back. */
type Side = "flat" | "round" | "open" | "slant" | "none" | "back";
/** `pull`: room added to each side whatever the spacing, less than none for one that reaches over its neighbours. */
export type Letter = { readonly shapes: readonly Shape[]; readonly sides: readonly [Side, Side]; readonly pull?: readonly [number, number] };

/** The numbers worked out, and the strokes, bowls and parts every letter is put together from. */
function tools(kit: Kit) {
  // Level strokes that would close the small letters are as thick as leaves them open.
  const { stem: S, small: X } = kit, H = Math.min(kit.bar, X / 2 - 20), S2 = S * kit.second / 100, round = kit.round / 100;
  /** How far round letters go past the lines; one of nearly square corners stands on them as a flat one does. */
  const over = 11 * Math.max(0, (round - 0.3) / 0.7);
  /** The space inside n and inside H; heavier strokes grow the letter outward more than they fill it. */
  const inside = Math.max(40, (236 - (S - 90) * 0.22) * kit.width / 100), wide = Math.max(50, (322 - (S - 90) * 0.3) * kit.width / 100);
  const N = S + inside + S2, C = S + wide + S2;
  /** Bars of letters with three of them, thinned where they would close the letter. */
  const three = (height: number) => Math.min(H, height * 0.205);

  // Rounding of a corner on a box of w by h: as wide as half the box, and no taller than it is wide.
  const bend = (w: number, h: number) => { const ry = Math.min(h / 2, round * w * 0.56); return { rx: Math.min(round * w / 2, ry * 1.3), ry }; };
  /** How deep a notch reaches into a stroke that leaves a stem `w` wide: a share of the ink there, which is less than the bar where the outside has begun to curve down. */
  const deep = (w: number) => { const { rx, ry } = meeting(bend(N, X + 2 * over), w, H), in0 = Math.max(0, rx - w) / Math.max(1, rx); return kit.notch / 100 * 0.72 * (H - ry * (1 - Math.sqrt(1 - in0 * in0))); };
  /** One that cuts through a rounded corner would leave a tooth of ink, so with notches the inside's corner at the stem is square. */
  const notched = Math.min(deep(S), deep(S2)) >= 4;
  /** How a rounded stroke leaves a stem `w` wide; null where a notch does that work. */
  const branch = (r: Rounding, w: number, bar: number) => (kit.notch ? null : branching(r, w, over + 0.38 * bar * round));

  /**
   * A stroke along level and upright lines through `path`, given by the middle of each line, its corners rounded:
   * thickness `S` upright (`S2` right of `mid`), `bar` level. `sharp`: corners that stay square. `join`: corners
   * hidden in a stem, whose inside is tighter so the stroke thins where it leaves the stem. `reach`: how much further
   * a rounding beside a free end may go.
   */
  const stroke = (path: readonly (readonly [number, number])[], { mid = Infinity, bar = H, up, sharp = [], join = [], tall = Infinity, reach = 1.3 }: { mid?: number; bar?: number; up?: number; sharp?: readonly number[]; join?: readonly number[]; tall?: number; reach?: number } = {}): Shape => {
    const thick = (i: number) => (path[i]![1] === path[i + 1]![1] ? bar : up ?? (path[i]![0] > mid ? S2 : S));
    const left: Corner[] = [], right: Corner[] = [];
    path.forEach(([x, y], i) => {
      const a = path[i - 1], b = path[i + 1], along = b ? [Math.sign(b[0] - x), Math.sign(b[1] - y)] as const : null, from = a ? [Math.sign(x - a[0]), Math.sign(y - a[1])] as const : null;
      if (!along || !from) {
        const [dx, dy] = (along ?? from)!, half = thick(along ? i : i - 1) / 2;
        left.push({ x: x - dy * half, y: y + dx * half });
        right.push({ x: x + dy * half, y: y - dx * half });
        return;
      }
      const level = from[0] !== 0, v = thick(level ? i : i - 1), h = bar, turn = from[0] * along[1] - from[1] * along[0];
      // The left side is the inside of a left turn.
      const l = { x: x - (from[1] + along[1]) * v / 2, y: y + (from[0] + along[0]) * h / 2 }, r = { x: x + (from[1] + along[1]) * v / 2, y: y - (from[0] + along[0]) * h / 2 };
      const w = Math.abs((level ? x - a![0] : b![0] - x)) + v, t = Math.abs(level ? b![1] - y : y - a![1]) + h;
      const free = (k: number, d: number) => (k === 0 || k === path.length - 1 ? d * reach : d);
      const box = bend(free(level ? i - 1 : i + 1, w), free(level ? i + 1 : i - 1, t)), square = sharp.includes(i);
      const rx = square ? 0 : box.rx, ry = square ? 0 : Math.min(box.ry, tall / 2, rx * 1.12);
      if (join.includes(i)) { const inside = turn > 0 ? l : r; inside.x -= HIDDEN * Math.sign(inside.x - x); }
      const forked = join.includes(i) ? branch({ rx, ry }, v, h) : null, tight = forked ? 1 : join.includes(i) ? (notched ? 0 : 0.45) : 1, inner = { rx: within(rx, v, w - v) * tight, ry: within(ry, h, t - h) * tight * (forked ? INNER : 1) };
      const outer = forked ?? (join.includes(i) ? meeting({ rx, ry }, v, h) : { rx, ry });
      if (forked) { const outside = turn > 0 ? r : l; outside.x += forked.by * Math.sign(x - outside.x); }
      left.push({ ...l, ...(turn > 0 ? inner : outer) });
      right.push({ ...r, ...(turn > 0 ? outer : inner) });
    });
    return contour([...left, ...right.reverse()]);
  };

  /** A closed bowl: its outside, and the space in it. `join`: the side hidden in a stem; `foot`: that side is free at its foot, as in 6. */
  const bowl = (l: number, b: number, r: number, t: number, { bar = H, up, join = null, flat = null, foot = false }: { bar?: number; up?: number; join?: "left" | "right" | null; flat?: "left" | null; foot?: boolean } = {}): [Shape, Shape] => {
    const { rx, ry } = bend(r - l, t - b), wl = up ?? S, wr = up ?? S2;
    const forked = join && branch({ rx, ry }, join === "left" ? wl : wr, bar), ol = l + (join === "left" && forked ? forked.by : 0), or = r - (join === "right" && forked ? forked.by : 0);
    const o = (side: "left" | "right") => (flat === side ? {} : join === side ? (forked ?? meeting({ rx, ry }, side === "left" ? wl : wr, bar)) : { rx, ry });
    const iw = (r - l - wl - wr) / 2, ih = (t - b) / 2 - bar;
    const i = (side: "left" | "right") => { const k = flat === side ? 0.3 : join === side && !forked ? (notched ? 0 : 0.5) : 1; return { rx: within(rx, side === "left" ? wl : wr, iw) * k, ry: within(ry, bar, ih) * k * (join === side && forked ? INNER : 1) }; };
    const il = l + wl - (join === "left" && !foot ? HIDDEN : 0), ir = r - wr + (join === "right" ? HIDDEN : 0);
    return [
      contour([foot ? { x: l, y: b, rx, ry } : { x: ol, y: b, ...o("left") }, { x: ol, y: t, ...o("left") }, { x: or, y: t, ...o("right") }, { x: or, y: b, ...o("right") }]),
      contour([foot ? { x: l + wl, y: b + bar, rx: within(rx, wl, iw), ry: within(ry, bar, ih) } : { x: il, y: b + bar, ...i("left") }, { x: il, y: t - bar, ...i("left") }, { x: ir, y: t - bar, ...i("right") }, { x: ir, y: b + bar, ...i("right") }], "cut"),
    ];
  };

  /** A notch where a stroke leaves the stem `w` wide at `x`: up or down from the inside's edge `y`, on its right or left. */
  const notch = (x: number, y: number, up: 1 | -1, right: 1 | -1, w: number): Shape[] => {
    const across = kit.notch / 100 * Math.min(S * 0.34, inside * 0.3);
    if (!kit.notch) return [];
    // Too shallow to show, it is a point: its nodes are still there for the weights where it is deeper.
    return [!notched ? poly("cut", [x, y], [x, y], [x, y], [x, y]) : poly("cut", [x - right, y - up * H * 0.5], [x - right, y + up * deep(w)], [x + right * across, y - up * H * 0.12], [x + right * across * 0.6, y - up * H * 0.5])];
  };

  const letter = (shapes: readonly Shape[], left: Side, right: Side = left): Letter => ({ shapes, sides: [left, right] });
  const mapped = (shapes: readonly Shape[], to: (x: number, y: number) => readonly [number, number]): Shape[] => {
    const put = (p: Pt) => at(...to(p.x, p.y));
    return shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => ({ ...p, ...put(p), ...(p.in && { in: put(p.in) }), ...(p.out && { out: put(p.out) }) })) }));
  };
  const moved = (shapes: readonly Shape[], dx: number, dy: number) => mapped(shapes, (x, y) => [x + n(dx), y + n(dy)]);
  const mirrored = (shapes: readonly Shape[], w: number) => mapped(shapes, (x, y) => [w - x, y]);
  /** Turned half round inside a box of `w` by `h`. */
  const turned = (shapes: readonly Shape[], w: number, h: number) => mapped(shapes, (x, y) => [w - x, h - y]);
  /** A straight slanted stroke, `w` wide on the level, from its foot's middle to its head's. */
  const slant = (x0: number, y0: number, x1: number, y1: number, w: number, ink: Shape["ink"] = "add") => poly(ink, [x0 - w / 2, y0], [x1 - w / 2, y1], [x1 + w / 2, y1], [x0 + w / 2, y0]);
  /** A slanted stroke whose head ends on the line through `p` and `q`, hidden under the stroke that runs there. */
  const slantTo = (x0: number, y0: number, x1: number, y1: number, w: number, p: Pt, q: Pt, ink: Shape["ink"] = "add") => {
    const k = (q.x - p.x) / (q.y - p.y), m = (x1 - x0) / (y1 - y0);
    // Where the edge from (x, y0) with slope m meets the line.
    const meet = (x: number): [number, number] => { const y = (p.x - k * p.y - x + m * y0) / (m - k); return [x + m * (y - y0), y]; };
    return poly(ink, [x0 - w / 2, y0], meet(x0 - w / 2), meet(x0 + w / 2), [x0 + w / 2, y0]);
  };
  /** A slanted stroke's width on the level, so it looks as thick as an upright one. */
  const lean = (dx: number, dy: number, thick: number) => thick * Math.min(1.7, Math.hypot(dx, dy) / Math.abs(dy)) * 0.97;
  const dotHigh = Math.max(S * 1.03, H * 1.1), aboveDot = Math.max(CAP * 0.27, dotHigh + 34);
  const dot = (l: number, b: number, w = S * 1.12, h = Math.max(w * 0.92, H * 1.1)) => contour([[l, b], [l, b + h], [l + w, b + h], [l + w, b]].map(([x, y]) => ({ x: x!, y: y!, rx: round * w / 2, ry: round * h / 2 })));

  // ---- small letters
  const top = X + over, T = top - H / 2, B = -over + H / 2, x3 = three(X + 2 * over);
  const arch = (l: number, w: number, from = S) => [stroke([[l + from / 2, X * 0.45], [l + from / 2, T], [l + w - S2 / 2, T], [l + w - S2 / 2, 0]], { mid: from === S ? l + w / 2 : -Infinity, join: [1] }), ...notch(l + from, top - H, 1, 1, from)];
  const cup = (w: number) => [stroke([[S / 2, X], [S / 2, B], [w - S2 / 2, B], [w - S2 / 2, X * 0.55]], { mid: w / 2, join: [2] }), ...notch(w - S2, H - over, -1, -1, S2)];
  const O = N + 0.02 * inside, small = O * 0.96;
  /** Cuts the end of a stroke on the right or left of a letter `w` wide, between two heights; on the right from the middle of the space inside, where a thick left stroke has ended. */
  const gap = (w: number, side: 1 | -1, low: number, high: number) => (side > 0 ? box(Math.min((S + w - S2) / 2, w - S2 - 4), low, w + 60, high, "cut") : box(-60, low, Math.max(w / 2, S + 4), high, "cut"));
  const stemmed = (left: number, foot: number, head: number, side: "left" | "right") => {
    const w = side === "left" ? S : S2, x = left === 0 ? 0 : left;
    return [...bowl(0, -over, O, top, { join: side }), ...(side === "left" ? [...notch(S, top - H, 1, 1, S), ...notch(S, H - over, -1, 1, S)] : [...notch(O - S2, top - H, 1, -1, S2), ...notch(O - S2, H - over, -1, -1, S2)]), box(x, foot, x + w, head)];
  };
  const hook = Math.max(S * 0.5, inside * 0.42);
  const tail = Math.min(H, 96);
  const dotAt = Math.max(X + H * 0.75 + 20, CAP - S * 0.9);
  const crook = (w: number, height: number, foot: number, bar: number, open: number, high = 0.5) => {
    // S and its kin: one stroke through three levels, its two ends cut back.
    const free = height - foot - 3 * bar, low = foot + bar + free * high, mid = w / 2, t = height - bar / 2, b = foot + bar / 2, m = low + bar / 2;
    return [stroke([[w - S2 / 2, low + bar + 1], [w - S2 / 2, t], [S / 2, t], [S / 2, m], [w - S2 / 2, m], [w - S2 / 2, b], [S / 2, b], [S / 2, low - 1]], { mid, bar, tall: free / 2 + 2 * bar }),
      gap(w, 1, low + bar, low + bar + free * (1 - high) * open), gap(w, -1, low - free * high * open, low)];
  };
  const smallE = () => {
    const w = O, free = top + over - 3 * x3, low = -over + x3 + free * 0.5, mid = w / 2;
    return [stroke([[S / 2, low + x3 / 2], [w - S2 / 2, low + x3 / 2], [w - S2 / 2, top - x3 / 2], [S / 2, top - x3 / 2], [S / 2, -over + x3 / 2], [w - S2 / 2, -over + x3 / 2], [w - S2 / 2, low - 1]], { mid, bar: x3, sharp: [1], tall: top + over }),
      gap(w, 1, low - free * 0.5 * 0.55, low)];
  };
  const smallA = () => {
    const w = small, free = top + over - 3 * x3, low = -over + x3 + free * 0.48, m = low + x3 / 2;
    return [stroke([[S / 2, low + x3 + 1], [S / 2, top - x3 / 2], [w - S2 / 2, top - x3 / 2], [w - S2 / 2, 0]], { mid: w / 2, bar: x3, tall: top + over }), gap(w, -1, low + x3, low + x3 + free * 0.52 * 0.6),
      stroke([[w - S2 / 2, m], [S / 2, m], [S / 2, x3 / 2], [w - S2 / 2, x3 / 2]], { mid: w / 2, bar: x3, reach: 1 }), box(w - S2, 0, w, X * 0.5)];
  };
  /** Two slanted strokes that meet at the foot. */
  const vee = (w: number, height: number, l = 0, a = S, b = S2) => { const m = l + w / 2, sa = lean(w / 2, height, a), sb = lean(w / 2, height, b); return [slant(m, 0, l + sa / 2, height, sa), slant(m, 0, l + w - sb / 2, height, sb)]; };
  const zed = (w: number, height: number) => { const d = lean(w * 0.7, height - 2 * H, S); return [box(0, height - H, w, height), poly("add", [0, H - 1], [w - d, height - H + 1], [w, height - H + 1], [d, H - 1]), box(0, 0, w, H)]; };
  const kay = (w: number, height: number, arm: number) => {
    const less = Math.max(0.72, 1 - Math.max(0, S - 110) / 420), d = lean(w * 0.6, arm, S2) * less, d1 = lean(w * 0.55, arm * 0.62, S) * less, from = S * 0.75, at0 = arm * 0.34;
    const k = (arm - at0) / (w - d / 2 - from), joint = from + (w - from) * 0.3, y = at0 + k * (joint - from);
    return [slant(from, at0, w - d / 2, arm, d), slantTo(w + inside * 0.04 - d1 / 2, 0, joint, y, d1, at(from, at0), at(w - d / 2, arm)), box(0, 0, S, height)];
  };

  // ---- capitals
  const c3 = three(CAP), OC = C * 1.05, ct = CAP + over, narrow = S + wide * 0.86;
  const round2 = (w: number, height: number, foot: number, open: number, bar = H) => {
    const m = (height + foot) / 2, t = height - bar / 2, b = foot + bar / 2, h = (height - foot - 2 * bar) * open / 2;
    return [stroke([[w - S2 / 2, m + 1], [w - S2 / 2, t], [S / 2, t], [S / 2, b], [w - S2 / 2, b], [w - S2 / 2, m - 1]], { mid: w / 2, bar, tall: height - foot }), gap(w, 1, m - h, m + h)];
  };
  const loop = (w: number, low: number, high: number, bar: number, reach = 1) => stroke([[S / 2, high - bar / 2], [w - S2 / 2, high - bar / 2], [w - S2 / 2, low + bar / 2], [S / 2, low + bar / 2]], { mid: w / 2, bar, reach });
  /** Where the bowl of P and R ends: lower with a heavy bar, so its space stays a space and not a slit. */
  const under = (bar: number) => Math.max(CAP * 0.3, Math.min(CAP * 0.42, CAP - bar * 2.8));
  const pee = (w: number, bar = H) => [loop(w, under(bar), CAP, bar), box(0, 0, S, CAP)];

  // ---- figures
  const F = S + inside * 1.06 + S2, f3 = three(CAP + 2 * over);
  const six = () => {
    // A bowl that branches out of the left stroke, which stops inside it where its rounding at the foot begins.
    const w = F, free = CAP + 2 * over - 3 * f3, low = -over + f3 + free * 0.52, head = low + f3, { ry } = bend(w, head + over), t = ct - f3 / 2;
    return [...bowl(0, -over, w, head, { bar: f3, join: "left", foot: true }), stroke([[w - S2 / 2, head + 1], [w - S2 / 2, t], [S / 2, t], [S / 2, ry - over]], { mid: w / 2, bar: f3, tall: CAP * 0.72 }), gap(w, 1, head, head + free * 0.48 * 0.52)];
  };
  const two = () => {
    // Two parallel straights, each running into its side of the bowl in one curve.
    const w = F, y = CAP * 0.66, t = ct - H / 2, foot = H, turn = y - CAP * 0.13, d = Math.min(w - 20, lean(w - S2, turn - foot, S)), turn2 = foot + (turn - foot) * (w - d) / (w - S2);
    const run = (x: number, low: number, side: number, corner: number, far: number) => { const on = (k: number) => at(side + (x - side) * k, corner + (low - corner) * k); return { on: on(far), toward: on(far * (1 - BEND)), down: at(side, y + (corner - y) * BEND) }; };
    const inner = run(0, foot, w - S2, turn, 0.4), outer = run(d, foot, w, turn2, 0.6);
    return [stroke([[S / 2, CAP * 0.46], [S / 2, t], [w - S2 / 2, t], [w - S2 / 2, y]], { mid: w / 2, tall: CAP * 0.62 }), gap(w, -1, CAP * 0.3, CAP - H - CAP * 0.1),
      { ink: "add", nodes: [at(w, y + 8), at(w - S2, y + 8), { ...at(w - S2, y), out: inner.down }, { ...inner.on, in: inner.toward }, at(0, foot), at(0, foot - 8), at(d, foot - 8), at(d, foot), { ...outer.on, out: outer.toward }, { ...at(w, y), in: outer.down }] } as Shape, box(0, 0, w, H)];
  };
  const treble = () => {
    const w = F, free = CAP + 2 * over - 3 * f3, low = -over + f3 + free * 0.52, m = low + f3 / 2, t = ct - f3 / 2, b = -over + f3 / 2, from = w * 0.36, r = w - S2 / 2;
    return [stroke([[S / 2, m + 1 + f3 / 2], [S / 2, t], [r, t], [r, m], [from, m]], { mid: w / 2, bar: f3, tall: free / 2 + 2 * f3 }), gap(w, -1, low + f3, low + f3 + free * 0.48 * 0.5),
      stroke([[from, m], [r, m], [r, b], [S / 2, b], [S / 2, low - 1]], { mid: w / 2, bar: f3, tall: free / 2 + 2 * f3 }), box(-60, low - free * 0.52 * 0.5, Math.max(from, S + 4), low, "cut")];
  };
  const five = () => {
    const w = F, free = CAP + over - 3 * f3, low = -over + f3 + free * 0.54, m = low + f3 / 2, b = -over + f3 / 2, r = w - S2 / 2, l = S * 0.5 + w * 0.02;
    return [stroke([[w * 0.95, CAP - f3 / 2], [l, CAP - f3 / 2], [l, m], [r, m], [r, b], [S / 2, b], [S / 2, low - 1]], { mid: w / 2, bar: f3, sharp: [1, 2], tall: low + 2 * f3 }), gap(w, -1, low - free * 0.54 * 0.55, low)];
  };
  const ring = (w: number, low: number, high: number, bar: number, inset = 0) => bowl(inset, low, w - inset, high, { bar });
  const eight = () => { const free = CAP + 2 * over - 3 * f3, low = -over + f3 + free * 0.53, [o1, i1] = ring(F, low, ct, f3, F * 0.025), [o2, i2] = ring(F, -over, low + f3, f3); return [o1, o2, i1, i2]; };

  return {
    S, S2, H, X, N, C, O, OC, F, CAP, TALL, LOW, inside, wide, narrow, small, round, over, deep, notched, top, ct, tail, hook, c3, f3, dotHigh, aboveDot, dotAt, B, three,
    bend, box, poly, contour, letter, stroke, bowl, notch, mapped, moved, mirrored, turned, slant, slantTo, lean, dot, gap, arch, cup, stemmed, crook, smallA, smallE, vee, zed, kay, round2, loop, under, pee, six, two, treble, five, eight, reach,
    accents: () => accentsOf(kit),
  };
}
export type KitParts = ReturnType<typeof tools>;

let marked: { readonly kit: string; readonly accents: ReadonlyMap<string, Accent> } | null = null;
/** The accents of the alphabet `kit` makes; the last ones are kept. */
export function accentsOf(kit: Kit): ReadonlyMap<string, Accent> {
  const key = kitText(kit);
  if (marked?.kit !== key) marked = { kit: key, accents: kitAccents(tools(kit)) };
  return marked.accents;
}

/** The accent of `c` by itself, as `kit` draws it for a letter `width` wide; null for a character without one. */
export const kitMark = (kit: Kit, c: string, width: number): Outline | null => {
  const accent = accentsOf(kit).get(c);
  return accent ? drawnOutline({ shapes: accent.draw(-width / 2, width / 2), advance: 0 }) : null;
};

function letters(kit: Kit, own: Drawings = {}): Readonly<Record<string, () => Letter>> {
  const parts = tools(kit), { bend, S, S2, H, X, N, C, O, OC, F, inside, wide, narrow, over, deep, notched, top, ct, tail, c3, f3, dotHigh, aboveDot, B,
    letter, stroke, bowl, notch, mirrored, turned, slant, lean, dot, gap, arch, cup, stemmed, crook, smallA, smallE, vee, zed, kay, round2, loop, under, pee, six, two, treble, five, eight } = parts, { slantTo } = parts, T = top - H / 2, x3 = parts.three(X + 2 * over);
  const with2 = (base: Letter, more: readonly Shape[]): Letter => ({ shapes: [...base.shapes, ...more], sides: base.sides });

  const table: Record<string, () => Letter> = {
    a: () => letter(smallA(), "round", "flat"),
    b: () => letter(stemmed(0, 0, TALL, "left"), "flat", "round"),
    c: () => letter(round2(O * 0.94, top, -over, 0.42), "round", "open"),
    d: () => letter(stemmed(O - S2, 0, TALL, "right"), "round", "flat"),
    e: () => letter(smallE(), "round"),
    f: () => { const w = S + inside * 0.5, l = inside * 0.24; return letter([stroke([[l + S / 2, 0], [l + S / 2, TALL - H / 2], [l + w, TALL - H / 2]], {}), box(0, X - H, l + w * 0.95, X)], "open"); },
    g: () => letter([stroke([[S * 0.5, LOW + tail / 2], [O - S2 / 2, LOW + tail / 2], [O - S2 / 2, 20]], { mid: O / 2, bar: tail }), ...stemmed(O - S2, -20, X, "right")], "round", "flat"),
    h: () => letter([...arch(0, N), box(0, 0, S, TALL)], "flat"),
    ı: () => letter([box(0, 0, S, X)], "flat"),
    k: () => letter(kay(S + inside * 1.02 + S2 * 0.5, TALL, X), "flat", "slant"),
    l: () => letter([box(0, 0, S, TALL)], "flat"),
    m: () => { const one = S + inside * 0.9 + S2, two = one - S2; return letter([...arch(0, one), ...arch(two, S2 + inside * 0.9 + S2, S2 - 0.01), box(0, 0, S, X), box(one - Math.min(8, S2), 0, one, notched ? top - H + deep(S2) : X * 0.5)], "flat"); },
    n: () => letter([...arch(0, N), box(0, 0, S, X)], "flat"),
    o: () => letter(bowl(0, -over, O, top), "round"),
    p: () => letter(stemmed(0, LOW, X, "left"), "flat", "round"),
    q: () => letter(stemmed(O - S2, LOW, X, "right"), "round", "flat"),
    r: () => { const w = S + Math.max(inside * 0.62, S * 0.5); return letter([stroke([[S / 2, X * 0.45], [S / 2, T], [w, T]], { join: [1] }), ...notch(S, top - H, 1, 1, S), box(0, 0, S, X)], "flat", "open"); },
    s: () => letter(crook(O * 0.9, top, -over, x3, 0.5, 0.52), "round"),
    t: () => { const l = inside * 0.24, w = S + inside * 0.52; return letter([stroke([[l + S / 2, X + 150], [l + S / 2, H / 2], [l + w, H / 2]], {}), box(0, X - H, l + w * 0.95, X)], "open"); },
    u: () => letter([...cup(N), box(N - S2, 0, N, X)], "flat"),
    v: () => letter(vee(N * 1.02 + S * 0.1, X), "slant"),
    w: () => { const w = N * 0.86, a = S * 0.9, b = S2 * 0.9; return letter([...vee(w, X, 0, a, b), ...vee(w, X, w - lean(w / 2, X, b), a, b)], "slant"); },
    x: () => { const w = N, a = lean(w * 0.75, X, S), b = lean(w * 0.75, X, S2); return letter([slant(w - a / 2, 0, a / 2, X, a), slant(b / 2, 0, w - b / 2, X, b)], "slant"); },
    y: () => { const w = N * 1.02 + S * 0.1, sa = lean(w / 2, X, S), sb = lean(w / 2, X, S2), run = (w - sb) / 2 * (X - LOW) / X; return letter([slantTo(sa / 2, X, w / 2, 0, sa, at(w - sb / 2 - run, LOW), at(w - sb / 2, X)), slant(w - sb / 2 - run, LOW, w - sb / 2, X, sb)], "slant"); },
    z: () => letter(zed(N * 0.9, X), "open"),

    A: () => { const w = C * 1.08 + S * 0.15, y = CAP * 0.2, a = lean(w / 2, CAP, S), b = lean(w / 2, CAP, S2), k = Math.min(1, 2 * (w * (CAP - y - H) - 24 * CAP) / ((a + b) * (2 * CAP - y - H))), sa = a * k, sb = b * k; return letter([slant(sa / 2, 0, w / 2, CAP, sa), slant(w - sb / 2, 0, w / 2, CAP, sb), box(sa / 2 + (w - sa) / 2 * (y + H / 2) / CAP, y, w - sb / 2 - (w - sb) / 2 * (y + H / 2) / CAP, y + H)], "slant"); },
    B: () => { const w = narrow + S2 * 0.95, m = CAP * 0.5; return letter([loop(w * 0.95, m - c3 / 2, CAP, c3), loop(w, 0, m + c3 / 2, c3), box(0, 0, S, CAP)], "flat", "round"); },
    C: () => letter(round2(OC * 0.96, ct, -over, 0.36), "round", "open"),
    D: () => letter([loop(OC * 0.98, 0, CAP, H, 1.3), box(0, 0, S, CAP)], "flat", "round"),
    E: () => { const w = narrow * 0.96, m = CAP * 0.51; return letter([box(0, 0, S, CAP), box(0, CAP - c3, w, CAP), box(0, m - c3 / 2, w * 0.92, m + c3 / 2), box(0, 0, w, c3)], "flat", "open"); },
    F: () => { const w = narrow * 0.93, m = CAP * 0.47; return letter([box(0, 0, S, CAP), box(0, CAP - H, w, CAP), box(0, m - H / 2, w * 0.92, m + H / 2)], "flat", "open"); },
    G: () => { const w = OC, g = CAP * 0.43, r = w - S2 / 2, t = ct - H / 2, b = -over + H / 2; return letter([stroke([[r, g + H / 2 + 1], [r, t], [S / 2, t], [S / 2, b], [r, b], [r, g], [Math.max(w * 0.52, S + 20), g]], { mid: w / 2, sharp: [5], tall: CAP + 2 * over }), gap(w, 1, g + H / 2, g + H / 2 + (CAP - H - g) * 0.42)], "round", "flat"); },
    H: () => { const m = CAP * 0.51; return letter([box(0, 0, S, CAP), box(0, m - H / 2, C, m + H / 2), box(C - S2, 0, C, CAP)], "flat"); },
    I: () => letter([box(0, 0, S, CAP)], "flat"),
    J: () => { const w = S + wide * 0.62 + S2 + Math.max(0, (S - S2) / 2 - wide * 0.32), r = w - S / 2; return letter([stroke([[r, CAP], [r, -over + H / 2], [S2 / 2, -over + H / 2], [S2 / 2, CAP * 0.29]], { tall: CAP * 0.56 })], "open", "flat"); },
    K: () => letter(kay(C * 1.02, CAP, CAP), "flat", "slant"),
    L: () => letter([box(0, 0, S, CAP), box(0, 0, narrow * 0.9, H)], "flat", "open"),
    M: () => { const w = C * 1.2 + S * 0.3, a = lean(w * 0.33, CAP * 0.8, S2 * 0.9), b = lean(w * 0.33, CAP * 0.8, S * 0.9), foot = CAP * 0.12, m = w / 2; return letter([box(0, 0, S, CAP), box(w - S2, 0, w, CAP), slant(m, foot, a / 2, CAP, a), slant(m, foot, w - b / 2, CAP, b)], "flat"); },
    N: () => { const w = C * 1.02, d = lean(w * 0.6, CAP, S2); return letter([box(0, 0, S, CAP), slant(w - d / 2, 0, d / 2, CAP, d), box(w - S2, 0, w, CAP)], "flat"); },
    O: () => letter(bowl(0, -over, OC, ct), "round"),
    P: () => letter(pee(narrow + S2 * 0.9), "flat", "round"),
    Q: () => { const d = Math.min(S, S2 * 2) * 0.95, { rx, ry } = bend(OC, ct + over); const [ring, space] = bowl(0, -over, OC, ct); return letter([ring, slant(OC * 0.98 - d * 0.1, -CAP * 0.09, OC - rx * 0.29 - S2 * 0.45, ry * 0.29 - over + H * 0.3, d), space], "round"); },
    R: () => { const w = narrow + S2 * 0.95, low = under(H), d = lean(w * 0.3, low, S2); return letter([loop(w * 0.98, low, CAP, H), slant(w * 1.02 - d / 2, 0, w * 0.52, low + H * 0.5, d), box(0, 0, S, CAP)], "flat", "slant"); },
    S: () => letter(crook(narrow + S2 * 0.95, ct, -over, c3, 0.46, 0.52), "round"),
    T: () => { const w = C * 0.98; return letter([box(0, CAP - H, w, CAP), box(w / 2 - S / 2, 0, w / 2 + S / 2, CAP)], "open"); },
    U: () => letter([stroke([[S / 2, CAP], [S / 2, B], [C - S2 / 2, B], [C - S2 / 2, CAP]], { mid: C / 2 })], "flat"),
    V: () => letter(vee(C * 1.07 + S * 0.1, CAP), "slant"),
    W: () => { const w = C * 0.92, a = S * 0.92, b = S2 * 0.92; return letter([...vee(w, CAP, 0, a, b), ...vee(w, CAP, w - lean(w / 2, CAP, b), a, b)], "slant"); },
    X: () => { const w = C * 1.04, a = lean(w * 0.75, CAP, S), b = lean(w * 0.75, CAP, S2); return letter([slant(w - a / 2, 0, a / 2, CAP, a), slant(b / 2, 0, w - b / 2, CAP, b)], "slant"); },
    Y: () => {
      const w = C * 1.05, y = CAP * 0.36, half = (w - S) / 2, a = lean(half, CAP - y, S), b = lean(half, CAP - y, S2);
      // The outsides run into the stem's edges, the insides to where the two arms meet.
      const free = Math.max(8, w - a - b) / 2, fork = [a + free, CAP - free * (CAP - y) / half] as const;
      return letter([poly("add", [0, CAP], [a, CAP], fork, [w / 2, y], [half, y]), poly("add", [w, CAP], [w - half, y], [w / 2, y], fork, [w - b, CAP]), box(w / 2 - S / 2, 0, w / 2 + S / 2, y + H * 0.3)], "slant");
    },
    Z: () => letter(zed(C * 0.96, CAP), "open"),

    0: () => letter(bowl(0, -over, F, ct), "round"),
    1: () => { const l = Math.max(S * 0.7, inside * 0.52), f = H * 0.95; return letter([box(l, 0, l + S, CAP), poly("add", [0, CAP - l * 0.55 - f], [0, CAP - l * 0.55], [l, CAP], [l + S * 0.5, CAP], [l + S * 0.5, CAP - f])], "open", "flat"); },
    2: () => letter(two(), "round", "open"),
    3: () => letter(treble(), "round"),
    4: () => { const w = F * 1.06, y = CAP * 0.2, l = w - S2 - inside * 0.2, d = lean(l * 0.8, CAP - y - H, S); return letter([poly("add", [0, y], [0, y + H], [l + S2 - d, CAP], [l + S2, CAP], [d, y + H], [w, y + H], [w, y]), box(l, 0, l + S2, CAP)], "slant", "open"); },
    5: () => letter(five(), "round"),
    6: () => letter(six(), "round"),
    7: () => { const w = F * 0.96, d = lean(w * 0.55, CAP - H, S); return letter([box(0, CAP - H, w, CAP), slant(w * 0.18 + d / 2, 0, w - d / 2, CAP - H + 1, d)], "open", "slant"); },
    8: () => letter(eight(), "round"),
    9: () => letter(turned(six(), F, CAP), "round"),

    ".": () => letter([dot(0, 0)], "flat"),
    ",": () => { const w = S * 1.12; return letter([dot(0, 0), poly("add", [w * 0.42, w * 0.3], [w, w * 0.4], [w * 0.62, -w * 0.85], [w * 0.12, -w * 0.85])], "flat"); },
    ":": () => letter([dot(0, 0), dot(0, Math.max(X - dotHigh, dotHigh + 34))], "flat"),
    ";": () => with2(table[","]!(), [dot(0, Math.max(X - dotHigh, dotHigh + 34))]),
    "!": () => letter([dot(0, 0), poly("add", [S * 0.2, aboveDot], [0, CAP], [S * 1.12, CAP], [S * 0.92, aboveDot])], "flat"),
    "?": () => {
      const w = Math.max(F * 0.94, S * 1.9 + S2 + inside * 0.3), m = w * 0.5, y = Math.max(CAP * 0.43, aboveDot + H * 0.6), t = ct - H / 2, open = Math.max(y + H / 2, CAP * 0.5);
      return letter([stroke([[S / 2, y], [S / 2, t], [w - S2 / 2, t], [w - S2 / 2, y], [m, y]], { mid: w * 0.6, tall: CAP * 0.62 }), gap(w - S2, -1, 0, Math.max(open, CAP - H - CAP * 0.13)), box(m - S / 2, aboveDot, m + S / 2, y + H / 2), dot(m - S * 0.56, 0)], "open");
    },
    "'": () => letter([poly("add", [S * 0.14, CAP - 230], [0, CAP], [S, CAP], [S * 0.86, CAP - 230])], "flat"),
    '"': () => { const w = S + Math.max(40, inside * 0.3); return letter([0, w].map((x) => poly("add", [x + S * 0.14, CAP - 230], [x, CAP], [x + S, CAP], [x + S * 0.86, CAP - 230])), "flat"); },
    "-": () => letter([box(0, X * 0.5 - H / 2, inside * 0.95 + 30, X * 0.5 + H / 2)], "open"),
    "(": () => letter(bracket(), "round", "open"),
    ")": () => letter(mirrored(bracket(), S * 0.92 + inside * 0.42), "open", "round"),
    "&": () => {
      const w = F * 1.04, free = CAP + 2 * over - 3 * f3, low = -over + f3 + free * 0.52, m = low + f3 / 2, t = ct - f3 / 2, b = -over + f3 / 2, r = w - S2 / 2;
      return letter([stroke([[r, m + f3], [r, t], [S / 2, t], [S / 2, m], [w * 0.5, m]], { mid: w / 2, bar: f3, tall: free / 2 + 2 * f3 }), gap(w, 1, low, low + f3 + free * 0.48 * 0.5),
        stroke([[w * 0.5, m], [S / 2, m], [S / 2, b], [r, b], [r, low + f3]], { mid: w / 2, bar: f3, tall: free / 2 + 2 * f3 }), box(w * 0.5, low, w + S * 0.5 + inside * 0.1, low + f3)], "round", "open");
    },
  };
  const bracket = () => { const w = S * 0.92 + inside * 0.42, s = S * 0.92, l = LOW + 60, h = TALL + 10, m = (l + h) / 2, q = (h - l) * 0.3; return [{ ink: "add", nodes: [{ ...at(0, m), in: at(0, m - q), out: at(0, m + q), smooth: true }, { ...at(w - s * 0.8, h), in: at(w - s * 0.8 - (w - s) * 0.5, h - q * 0.42) }, { ...at(w, h), out: at(w - (w - s) * 0.62, h - q * 0.5) }, { ...at(s, m), in: at(s, m + q * 0.86), out: at(s, m - q * 0.86), smooth: true }, { ...at(w, l), in: at(w - (w - s) * 0.62, l + q * 0.5) }, { ...at(w - s * 0.8, l), out: at(w - s * 0.8 - (w - s) * 0.5, l + q * 0.42) }] } as Shape]; };
  // Signs drawn small take heavier strokes, so they look as dark as the letters beside them.
  let heavier: Readonly<Record<string, () => Letter>> | null = null;
  const stem = Math.min(kit.stem * 1.34, Math.max(kit.stem, 205)), hand = handOf(own, parts.moved, { small: kit.small, capital: CAP }, { stem: kit.stem, bar: kit.bar, small: stem });
  // A sign made of letters takes the ones drawn by hand.
  const byHand = (all: Readonly<Record<string, () => Letter>>, small: boolean) => ({ ...all, ...Object.fromEntries(Object.keys(own).flatMap((c) => (all[c] ? [[c, () => { const sign = hand(c, small); return sign ? letter(sign.shapes, ...all[c]!().sides) : all[c]!(); }] as const] : []))) });
  const forSmall = () => (heavier ??= byHand(letters({ ...kit, stem, bar: Math.min(kit.bar * 1.34, Math.max(kit.bar, 158)), notch: 0 }), true));
  Object.assign(table, kitLatin(parts, table));
  const plain = { ...table };
  for (const [c, { base, draw }] of accentsOf(kit)) table[c] ??= () => { const b = table[base]!(); return { ...b, shapes: [...b.shapes, ...draw(...reach(b.shapes))] }; };
  return Object.assign(table, kitSigns(parts, byHand(plain, false), forSmall), ownSigns(parts, hand));
}

/** Room at a letter's side, as a share of the room beside a straight stem. */
const SIDE: Readonly<Record<Side, number>> = { flat: 1, round: 0.56, open: 0.46, slant: 0.18, none: 0.1, back: -0.46 };

/** Every character an alphabet draws: the blank alphabet's, then the rest of Europe's letters and signs. */
export const KIT_CHARS: string = (() => { const all = letters(KIT); return [...BLANK_CHARS, ...Object.keys(all).filter((c) => !BLANK_CHARS.includes(c)).sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!)].join(""); })();

/** Moves a letter's shapes so its ink starts after the room on its left, and gives its width. */
function place({ shapes, sides, pull = [0, 0] }: Letter, beside: number): Drawn & { readonly from: number } {
  const [l, r] = reach(shapes), before = n(beside * SIDE[sides[0]] + pull[0]), after = n(beside * SIDE[sides[1]] + pull[1]);
  return { shapes: moveNodes(shapes, shapes.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node }))), before - l, 0), advance: before + r - l + after, from: before - l };
}
/** The room beside a straight stem: a line's rhythm has the room between two a little under the space inside n. */
function roomOf(kit: Kit): number {
  const inside = Math.max(40, (236 - (kit.stem - 90) * 0.22) * kit.width / 100);
  return (0.31 * inside + 6) * Math.max(0.62, 1 - (kit.stem - 90) / 420) * kit.room / 100;
}

/**
 * The letters `chars` as the numbers make them, spaced. `own`: the letters the user drew by hand; an accented letter
 * takes its base from there, with the alphabet's own mark on it.
 */
export const kitLetters = (kit: Kit, own: Drawings = {}, chars: Iterable<string> = KIT_CHARS): ReadonlyMap<string, Drawn> =>
  new Map([...drawn(kit, own, chars)].map(([c, letter]) => [c, { ...letter, shapes: tidy(letter.shapes) }]));

/**
 * The letters with every node they have at some weight, spare ones too, so two alphabets that differ in their strokes
 * only have the same nodes in the same order. A mark wider than its letter has its room here, as in `kitDrawings`.
 */
export function kitMaster(kit: Kit, own: Drawings = {}, chars: Iterable<string> = KIT_CHARS): ReadonlyMap<string, Drawn> {
  const accents = withOwnAccents(accentsOf(kit), own, kit.small), wanted = [...chars].filter((c) => !own[c]), apart = (c: string) => { const a = accents.get(c); return a && !a.joined && !own[a.base] ? a : null; };
  const whole = drawn(kit, own, new Set(wanted.map((c) => apart(c)?.base ?? c)));
  return new Map(wanted.flatMap((c): [string, Drawn][] => {
    const a = apart(c), letter = whole.get(a?.base ?? c);
    if (!a || !letter) return letter ? [[c, letter]] : [];
    const [l, r] = reach(letter.shapes), marks = a.draw(l, r, topOf(letter.shapes)), [from, to] = reach(marks), before = Math.max(0, l - from), after = Math.max(0, to - r), shapes = [...letter.shapes, ...marks];
    return [[c, { shapes: moveNodes(shapes, shapes.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node }))), before, 0), advance: letter.advance + before + after }]];
  }));
}

function drawn(kit: Kit, own: Drawings, chars: Iterable<string>): ReadonlyMap<string, Drawn> {
  const table = letters(kit, own), accents = withOwnAccents(accentsOf(kit), own, kit.small), beside = roomOf(kit);
  return new Map([...chars].flatMap((c): [string, Drawn][] => {
    const accent = accents.get(c), drawing = own[accent?.base ?? ""], base = drawing && drawnOf(drawing);
    const kin = KIN[c], from = kin && own[kin.of], under = from && drawnOf(from);
    if (kin && under?.shapes.length && table[c] && table[kin.of]) return [[c, joinedOn(under, table[c]!(), table[kin.of]!(), kin.at, beside)]];
    if (accent && base && base.shapes.length) {
      // An accent above keeps its distance from a letter that ends higher or lower than the alphabet's.
      const top = topOf(base.shapes), marks = accent.draw(...inkReach(base.shapes), top), plain = accent.own ? top : topOf(table[accent.base]!().shapes), up = Math.abs(top - plain) <= OVERSHOOT || boxOf(marks)!.b < plain / 2 ? 0 : n(top - plain);
      return [[c, { ...base, shapes: [...base.shapes, ...moveNodes(marks, marks.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node }))), 0, up)] }]];
    }
    if (!table[c]) return [];
    const { shapes, advance } = place(table[accent?.own ? accent.base : c]!(), beside);
    if (accent?.own) return [[c, { shapes: [...shapes, ...accent.draw(...reach(shapes), topOf(shapes))], advance }]];
    return [[c, { shapes, advance }]];
  }));
}

/** Letters that are another one with a stroke through it or a sign beside it, and what of that letter the stroke keeps to: its right end, its left end or its middle. */
const KIN: Readonly<Record<string, { readonly of: string; readonly at: 0 | 0.5 | 1 }>> = {
  ď: { of: "d", at: 1 }, ľ: { of: "l", at: 1 }, Ľ: { of: "L", at: 0 }, ť: { of: "t", at: 1 }, đ: { of: "d", at: 1 }, Đ: { of: "D", at: 0 }, Ð: { of: "D", at: 0 },
  Ł: { of: "L", at: 0 }, ł: { of: "l", at: 0.5 }, Ŀ: { of: "L", at: 0 }, ŀ: { of: "l", at: 1 }, ø: { of: "o", at: 0.5 }, Ø: { of: "O", at: 0.5 }, Ħ: { of: "H", at: 0.5 }, ħ: { of: "h", at: 0 }, Ŧ: { of: "T", at: 0.5 }, ŧ: { of: "t", at: 0.5 },
};
/** The user's letter `own` with what the alphabet's `whole` has more than its `plain` one. */
function joinedOn(own: Drawn, whole: Letter, plain: Letter, at: number, beside: number): Drawn {
  const text = (s: Shape) => JSON.stringify(s), has = new Set(plain.shapes.map(text)), more = whole.shapes.filter((s) => !has.has(text(s)));
  const [l, r] = inkReach(own.shapes), [l0, r0] = reach(plain.shapes), by = Math.round(l + (r - l) * at - (l0 + (r0 - l0) * at)), moved = (shapes: readonly Shape[], x: number) => moveNodes(shapes, shapes.flatMap((s, shape) => s.nodes.map((_, node) => ({ shape, node }))), x, 0);
  // What sticks out at the left takes room of its own, as in the alphabet's letter.
  return { shapes: moved([...own.shapes, ...moved(more, by)], Math.max(0, n(l0 - reach(whole.shapes)[0]))), advance: own.advance + place(whole, beside).advance - place(plain, beside).advance };
}

/** The letter an accented one is drawn from; undefined for one without an accent. */
export const baseOf = (c: string): string | undefined => accentsOf(KIT).get(c)?.base;

/** The letter another one is drawn from: under its accent, or without its stroke or sign; undefined for one of its own. */
export const rootOf = (c: string): string | undefined => { const base = baseOf(c); return base === "i" ? "ı" : base ?? KIN[c]?.of; };

/** The accented letters that are their letter with an accent clear of its sides, not one of `own`, each with its letter. */
export const kitKin = (own: Drawings = {}): ReadonlyMap<string, string> =>
  new Map([...accentsOf(KIT)].filter(([c]) => !own[c]).map(([c, { base }]) => [c, base === "i" ? "ı" : base]));

/** Where the ink ends above. */
const topOf = (shapes: readonly Shape[]): number => (inkBoxOf(shapes) ?? boxOf(shapes)!).t;
/** The ink's left and right end. */
function reach(shapes: readonly Shape[]): [number, number] {
  const xs = shapes.filter((s) => s.ink === "add").flatMap((s) => s.nodes.map((p) => p.x));
  return [Math.min(...xs), Math.max(...xs)];
}
/** The same of a letter drawn by hand, whose strokes may have been cut back. */
const inkReach = (shapes: readonly Shape[]): [number, number] => { const ink = inkBoxOf(shapes); return ink ? [Math.round(ink.l), Math.round(ink.r)] : reach(shapes); };
export const drawnOf = (d: Drawing): Drawn | null => (d.shapes ? { shapes: d.shapes, advance: d.advance } : shapesOf(d));

/** The outlines made last by what was drawn: a stroke in one letter leaves most of the alphabet as it was. */
let outlined = new Map<string, Outline | null>(), outlinedBefore: typeof outlined = new Map();
const KEPT_OUTLINES = 1500;
function outlineOnce(drawn: Drawn): Outline | null {
  const key = JSON.stringify([drawn.shapes, drawn.advance]);
  let made = outlined.get(key) ?? outlinedBefore.get(key);
  if (made === undefined) made = drawnOutline(drawn);
  if (outlined.size >= KEPT_OUTLINES) { outlinedBefore = outlined; outlined = new Map(); }
  outlined.set(key, made);
  return made;
}

let whole: { readonly kit: string; readonly own: Drawings; readonly made: Drawings } | null = null;
/** The alphabet as drawings (core/draw), without the letters in `own`. The last whole one is kept: the font and its pairs ask for the same. */
export function kitDrawings(kit: Kit, own: Drawings = {}, chars: Iterable<string> = KIT_CHARS): Drawings {
  if (chars !== KIT_CHARS) return drawings(kit, own, chars);
  const key = kitText(kit);
  if (whole?.kit !== key || whole.own !== own) whole = { kit: key, own, made: drawings(kit, own, chars) };
  return whole.made;
}
function drawings(kit: Kit, own: Drawings, chars: Iterable<string>): Drawings {
  const wanted = [...chars].filter((c) => !own[c]), accents = withOwnAccents(accentsOf(kit), own, kit.small), out: Record<string, Drawing> = {};
  // An accent clear of its letter is drawn once and set beside the letter's finished outline, which is most of the work saved.
  const apart = (c: string) => { const a = accents.get(c); return a && !a.joined && !own[a.base] ? a : null; };
  const whole = kitLetters(kit, own, new Set(wanted.flatMap((c) => { const a = apart(c); return a ? [a.base] : [c]; })));
  const outlines = new Map([...whole].map(([c, drawn]) => [c, { drawn, outline: outlineOnce(drawn) }] as const));
  const marks = new Map<string, { readonly d: string; readonly l: number; readonly r: number }>();
  for (const c of wanted) {
    const a = apart(c);
    if (!a) { const o = outlines.get(c)?.outline; if (o) out[c] = o; continue; }
    const under = outlines.get(a.base), base = under?.outline;
    if (!under || !base) continue;
    const [l, r] = reach(under.drawn.shapes), shapes = tidy(a.draw(l, r, topOf(under.drawn.shapes))), key = JSON.stringify(shapes.map((s) => s.nodes.map((p) => [p.x - l, p.y])));
    if (!marks.has(key)) { const d = outlineOnce({ shapes, advance: 1000 })?.d ?? "", [from, to] = reach(shapes); marks.set(key, { d: shiftX(d, -l), l: from - l, r: to - l }); }
    // A mark wider than its letter takes room of its own, on both sides alike.
    const mark = marks.get(key)!, before = Math.max(0, n(-mark.l)), after = Math.max(0, n(mark.r - (r - l)));
    out[c] = { d: shiftX(base.d, before) + shiftX(mark.d, l + before), advance: base.advance + before + after };
  }
  return out;
}

/** An outline's text moved along the line. */
const shiftX = (d: string, by: number): string => (by === 0 ? d : d.replace(/(-?[0-9.]+)( )(-?[0-9.]+)/g, (_, x: string, gap: string, y: string) => `${Number(x) + by}${gap}${y}`));
