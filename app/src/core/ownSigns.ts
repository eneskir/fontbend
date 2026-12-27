/** Signs made of other signs: once a comma or a bracket is drawn by hand, the quotes come with it and so does the one it faces. */
import { drawnOutline, shapesOf, type Shape } from "./shapes";
import type { Drawing, Drawings } from "./draw";
import { heavier } from "./drawnWeight";
import type { KitParts, Letter } from "./kit";
import { boxOf, inkBoxOf } from "./shapeEdit";
import type { Outline } from "./svg";

/** A drawing whose ink starts at 0: its width, its foot and top, and the room it has at its left and right. */
export type Sign = { readonly shapes: readonly Shape[]; readonly w: number; readonly foot: number; readonly head: number; readonly room: readonly [number, number] };
/** What the user drew under a character; `small`: with the heavier strokes of a letter drawn small. */
export type Hand = (c: string, small?: boolean) => Sign | null;

/** What was read of a drawing, by the heights and strokes it was read for. */
const seen = new WeakMap<Drawing, Map<string, Sign | null>>();

/** `strokes`: how thick an alphabet's upright and level strokes are, and how thick its small ones. */
export function handOf(own: Drawings, move: KitParts["moved"], heights: { readonly small: number; readonly capital: number }, strokes: { readonly stem: number; readonly bar: number; readonly small: number }): Hand {
  const made = { xHeight: heights.small, capital: heights.capital, stem: strokes.stem, level: Math.min(1, strokes.bar / strokes.stem), fixed: false, lean: 0 };
  const read = (d: Drawing): Sign | null => {
    // A cut that reaches past its sign would go into the one beside it too.
    const ink = d.shapes && inkBoxOf(d.shapes), all = d.shapes && boxOf(d.shapes), shapes = ink && all!.l >= ink.l - 1 && all!.r <= ink.r + 1 && all!.b >= ink.b - 1 && all!.t <= ink.t + 1 ? d.shapes! : shapesOf(d)?.shapes;
    if (!shapes?.some((s) => s.ink === "add")) return null;
    const box = inkBoxOf(shapes)!;
    return { shapes: move(shapes, -box.l, 0), w: Math.round(box.r - box.l), foot: box.b, head: box.t, room: [box.l, d.advance - box.r] };
  };
  return (c, small = false) => {
    const d = own[c];
    if (!d) return null;
    const key = small ? [made.xHeight, made.capital, made.stem, made.level, strokes.small].join() : "", known = seen.get(d) ?? new Map<string, Sign | null>();
    seen.set(d, known);
    if (!known.has(key)) known.set(key, read(small ? heavier(outlineOf(d), made, (strokes.small - strokes.stem) / 2) : d));
    return known.get(key)!;
  };
}
const outlineOf = (d: Drawing): Outline => (d.shapes && drawnOutline({ shapes: d.shapes, advance: d.advance })) || d;

const FACING = ["()", "[]", "{}", "<>", "‹›", "«»"];

/** The signs of `kit` that follow from the ones in `hand`, in place of the alphabet's own. */
export function ownSigns({ S, X, CAP, inside, dot, dotHigh, letter, moved, mapped, turned }: KitParts, hand: Hand): Record<string, () => Letter> {
  const out: Record<string, () => Letter> = {}, small = hand("x")?.head ?? X, capital = hand("H")?.head ?? CAP;
  const put = (c: string, make: () => Letter) => { if (!hand(c)) out[c] = make; };
  /** `one` with `two` after it, as far as in text or `share` of that. */
  const beside = (one: Sign, two: Sign, share = 1): Shape[] => [...one.shapes, ...moved(two.shapes, one.w + (one.room[1] + two.room[0]) * share, 0)];
  const over = (low: Sign, top: Sign | null): Shape[] => { const by = small - (top?.head ?? dotHigh); return [...low.shapes, ...(top ? moved(top.shapes, low.w - top.w, by) : [dot(low.w - S * 1.12, by)])]; };

  for (const pair of FACING) for (const [a, b] of [[pair[0]!, pair[1]!], [pair[1]!, pair[0]!]] as const) {
    const other = hand(b);
    if (other) put(a, () => letter(mapped(other.shapes, (x, y) => [other.w - x, y]), a === "(" ? "round" : a === "[" ? "flat" : "open", a === ")" ? "round" : a === "]" ? "flat" : "open"));
  }

  const left = hand("‹"), right = hand("›"), angle = left ?? (right && { ...right, shapes: mapped(right.shapes, (x, y) => [right.w - x, y]) });
  // One angle stands inside the next.
  if (angle && !hand("«") && !hand("»")) { const two = [...angle.shapes, ...moved(angle.shapes, angle.w * 0.78, 0)]; put("«", () => letter(two, "open")); put("»", () => letter(mapped(two, (x, y) => [angle.w * 1.78 - x, y]), "open")); }

  const point = hand("."), comma = hand(",");
  if (point) {
    put(":", () => letter(over(point, point), "flat"));
    put("·", () => letter(moved(point.shapes, 0, (small - point.head - point.foot) / 2), "flat"));
    put("…", () => { const step = point.w + point.room[0] + point.room[1]; return letter([0, 1, 2].flatMap((i) => moved(point.shapes, step * i, 0)), "flat"); });
  }
  if (comma) put(";", () => letter(over(comma, point), "flat"));

  // Quotes are the comma, raised or turned; two stand nearer than two letters would.
  const low = hand("‚") ?? comma, close = hand("’") ?? (low && { ...low, shapes: moved(low.shapes, 0, capital - low.head), foot: low.foot + capital - low.head, head: capital });
  const open = hand("‘") ?? (close && { ...close, shapes: turned(close.shapes, close.w, close.head + close.foot) });
  const twice = (s: Sign) => letter([...s.shapes, ...moved(s.shapes, s.w + Math.max(24, inside * 0.16), 0)], "flat");
  for (const [one, two, sign] of [["‚", "„", low], ["’", "”", close], ["‘", "“", open]] as const) if (sign) { put(one, () => letter(sign.shapes, "flat")); put(two, () => twice(sign)); }

  // Two letters in one place stand as they do side by side.
  for (const [both, a, b] of [["Ĳ", "I", "J"], ["ĳ", "i", "j"], ["ŉ", "’", "n"]] as const) {
    const one = a === "’" ? close : hand(a), two = hand(b);
    if (one && two) put(both, () => letter(beside(one, two, a === "’" ? 0.6 : 1), a === "’" ? "open" : "flat", "flat"));
  }
  return out;
}
