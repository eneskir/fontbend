/** Signs made of other signs: once a comma or a bracket is drawn by hand, the quotes come with it and so does the one it faces. */
import { drawnOutline, shapesOf, type Shape } from "./shapes";
import type { Drawing, Drawings } from "./draw";
import { heavier } from "./drawnWeight";
import type { KitParts, Letter } from "./kit";
import { boxOf, inkBoxOf } from "./shapeEdit";
import type { Outline, Pt } from "./svg";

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
    if (!known.has(key)) known.set(key, read(small ? heavier(outlineOf(d), made, (strokes.small - strokes.stem) / 2, c) : d));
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

/** `shapes` with every point put where `to` says. */
export function mapped(shapes: readonly Shape[], to: (x: number, y: number) => readonly [number, number]): Shape[] {
  const put = (p: Pt): Pt => { const [x, y] = to(p.x, p.y); return { x: Math.round(x), y: Math.round(y) }; };
  return shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => ({ ...p, ...put(p), ...(p.in && { in: put(p.in) }), ...(p.out && { out: put(p.out) }) })) }));
}
const shifted = (shapes: readonly Shape[], dx: number, dy: number) => mapped(shapes, (x, y) => [x + dx, y + dy]);
/** The same ink starting at 0. */
const signed = (shapes: readonly Shape[]): Sign => { const box = inkBoxOf(shapes)!; return { shapes: shifted(shapes, -box.l, 0), w: Math.round(box.r - box.l), foot: box.b, head: box.t, room: [0, 0] }; };
/** `s` at another size, its foot at `foot`. */
const sized = (s: Sign, kx: number, ky: number, foot: number): Sign => signed(mapped(s.shapes, (x, y) => [x * kx, foot + (y - s.foot) * ky]));
/** `s` in the middle of a sign whose middle is at `x`. */
const about = (s: Sign, x: number): Shape[] => shifted(s.shapes, x - s.w / 2, 0);

/** A line made longer in its middle, so its ends stay as the pen left them. */
function longer(s: Sign, want: number): Sign {
  const more = want - s.w;
  return more <= 0 ? sized(s, want / s.w, 1, s.foot) : signed(mapped(s.shapes, (x, y) => [x + more * Math.min(1, Math.max(0, (x / s.w - 0.25) * 2)), y]));
}
/** Where a letter stands: the middle of the ink in its lowest part. */
function footOf(s: Sign): number {
  const xs = s.shapes.filter((one) => one.ink === "add").flatMap((one) => one.nodes).filter((p) => p.y < s.foot + (s.head - s.foot) * 0.15).map((p) => p.x);
  return (Math.min(...xs) + Math.max(...xs)) / 2;
}
/** How far a slanted stroke goes to the right for each unit it rises. */
function slopeOf(s: Sign): number {
  const near = (s.head - s.foot) * 0.15, points = s.shapes.flatMap((one) => one.nodes);
  const middle = (of: (p: Pt) => number, among: readonly Pt[]) => (Math.min(...among.map(of)) + Math.max(...among.map(of))) / 2, x = (p: Pt) => p.x, y = (p: Pt) => p.y;
  const top = points.filter((p) => p.y >= s.head - near), foot = points.filter((p) => p.y <= s.foot + near);
  return (middle(x, top) - middle(x, foot)) / (middle(y, top) - middle(y, foot));
}

/** All that `sheetSigns` can make. */
export const SHEET_SIGNS = "–—−=_‐‑\\|†‡\"′″`‹^⟨⟩⁒‰°§№©ᵈᵉʳˢ¥₽₫ʼ‟";

/**
 * The signs a handwriting sheet has no box for and no rule above makes, each put together the way a pen would write it
 * from strokes that are in other boxes. `small`, `capital`: how tall the letters are where x and H were not written.
 */
export function sheetSigns(hand: Hand, tall: { readonly small: number; readonly capital: number }): Record<string, Sign> {
  const out: Record<string, Sign> = {}, X = hand("x")?.head ?? tall.small, CAP = hand("H")?.head ?? tall.capital;
  const put = (c: string, make: () => readonly Shape[]) => { if (!hand(c)) out[c] = signed(make()); };
  const line = hand("-"), thick = line ? line.head - line.foot : 0;
  /** The hyphen `want` long, its middle at `y`. */
  const level = (want: number, y: number): Sign => { const l = longer(line!, want); return signed(shifted(l.shapes, 0, y - (l.head + l.foot) / 2)); };

  if (line) {
    const mid = (line.head + line.foot) / 2, plus = hand("+"), sum = plus?.w ?? line.w * 1.5, middle = plus ? (plus.head + plus.foot) / 2 : mid;
    put("–", () => longer(line, Math.max(line.w * 1.4, X * 0.95)).shapes);
    put("—", () => longer(line, Math.max(line.w * 2.2, X * 1.7)).shapes);
    put("−", () => level(sum, middle).shapes);
    put("=", () => {
      const one = level(sum, middle), off = Math.max(thick, sum * 0.2);
      return [...shifted(one.shapes, 0, off), ...mapped(one.shapes, (x, y) => [one.w - x, 2 * middle - y - off])];
    });
    put("_", () => level(Math.max(line.w, X), -90).shapes);
    for (const c of ["‐", "‑"]) put(c, () => line.shapes);
  }

  const slash = hand("/");
  if (slash) put("\\", () => mapped(slash.shapes, (x, y) => [slash.w - x, y]));
  // The same stroke stood upright, as thick as it was across.
  const upright = hand("|") ?? (slash && (() => { const k = slopeOf(slash), straight = signed(mapped(slash.shapes, (x, y) => [(x - k * (y - slash.foot)) / Math.hypot(1, k), y])); return sized(straight, 1, (CAP + 210) / (straight.head - straight.foot), -150); })());
  if (upright) put("|", () => upright.shapes);
  if (upright && line) {
    const stem = sized(upright, 1, (CAP + 60) / (upright.head - upright.foot), -60), wide = X * 0.72;
    put("†", () => [...about(stem, 0), ...about(level(wide, CAP * 0.66), 0)]);
    put("‡", () => [...about(stem, 0), ...about(level(wide, CAP * 0.66), 0), ...about(level(wide, CAP * 0.24), 0)]);
  }

  const tick = hand("'");
  if (tick) {
    const lean = (k: number, size = 1) => signed(mapped(tick.shapes, (x, y) => [x + k * (y - tick.head), tick.head + (y - tick.head) * size]));
    const two = (s: Sign) => [...s.shapes, ...shifted(s.shapes, s.w + Math.max(36, s.w * 0.5), 0)];
    put('"', () => two(tick));
    put("′", () => lean(0.3).shapes);
    put("″", () => { const one = lean(0.3); return [...one.shapes, ...shifted(one.shapes, tick.w + Math.max(50, tick.w * 0.7), 0)]; });
    // Clear of the small letters: it stands over the ones no sheet asks for.
    put("`", () => { const least = Math.ceil(X * 1.12), one = lean(-0.75, Math.min(0.8, Math.max(0.35, (tick.head - least) / (tick.head - tick.foot)))); return shifted(one.shapes, 0, Math.max(0, least - one.foot)); });
  }

  const less = hand("<", true), own = hand("<");
  if (less && own) {
    const high = less.head - less.foot, quote = () => sized(less, Math.min(0.62, (X * 0.38) / less.w), (X * 0.62) / high, X * 0.19);
    if (!hand("›") && !hand("«") && !hand("»")) put("‹", () => quote().shapes);
    put("^", () => mapped(less.shapes, (x, y) => [(y - less.foot) * 0.8, CAP - x * 0.8]));
    const bracket = hand("("), foot = bracket?.foot ?? -120, head = bracket?.head ?? CAP + 20, angle = () => sized(own, 0.6, (head - foot) / (own.head - own.foot), foot);
    put("⟨", () => angle().shapes);
    put("⟩", () => { const a = angle(); return mapped(a.shapes, (x, y) => [a.w - x, y]); });
  }

  const point = hand(".");
  if (point && slash) put("⁒", () => {
    const stroke = sized(slash, 1, CAP / (slash.head - slash.foot), 0), gap = point.w * 0.4;
    return [...shifted(point.shapes, stroke.w * 0.3 - point.w - gap, CAP * 0.78 - point.foot), ...stroke.shapes, ...shifted(point.shapes, stroke.w * 0.7 + gap, CAP * 0.1 - point.foot)];
  });

  const percent = hand("%"), zero = hand("0", true);
  if (percent) {
    // Its own lower ring once more, where that stands clear of the stroke.
    const boxes = percent.shapes.map((s) => ({ s, box: boxOf([s])! })), low = boxes.filter(({ box }) => box.l > percent.w * 0.4 && box.t < percent.foot + (percent.head - percent.foot) * 0.62);
    const ring = low.some(({ s }) => s.ink === "add") ? signed(low.map(({ s }) => s)) : zero && sized(zero, 0.45, 0.45, percent.foot);
    if (ring) put("‰", () => [...percent.shapes, ...shifted(ring.shapes, percent.w + Math.max(24, ring.w * 0.12), 0)]);
  }

  const o = hand("o", true) ?? hand("O", true);
  if (o) put("°", () => { const k = (CAP * 0.34) / (o.head - o.foot); return sized(o, k, k, CAP * 0.66).shapes; });
  const S = hand("S", true);
  if (S) put("§", () => { const k = (CAP * 0.64) / (S.head - S.foot), one = sized(S, k, k, CAP * 0.36); return [...one.shapes, ...shifted(one.shapes, 0, -CAP * 0.42)]; });
  const N = hand("N");
  if (N && o && line) put("№", () => {
    const k = (CAP * 0.42) / (o.head - o.foot), ring = sized(o, k, k, CAP * 0.36), at = N.w + Math.max(36, N.room[1]) + ring.w / 2;
    return [...N.shapes, ...about(ring, at), ...about(level(ring.w * 1.05, CAP * 0.2), at)];
  });
  const O = hand("O"), C = hand("C", true);
  if (O && C) put("©", () => {
    const high = CAP * 1.04, ring = sized(O, Math.max(high * 0.96, O.w) / O.w, high / (O.head - O.foot), -CAP * 0.02), k = (CAP * 0.5) / (C.head - C.foot);
    return [...ring.shapes, ...about(sized(C, k, k, CAP * 0.25), ring.w * 0.5)];
  });
  for (const [c, from] of [["ᵈ", "d"], ["ᵉ", "e"], ["ʳ", "r"], ["ˢ", "s"]] as const) { const letter = hand(from, true); if (letter) put(c, () => sized(letter, 0.6, 0.6, CAP * 0.45 + Math.min(0, letter.foot) * 0.6).shapes); }

  // Money that is a letter with a line or two through it.
  const Y = hand("Y"), P = hand("Р") ?? hand("P"), d = hand("đ");
  if (Y && line) put("¥", () => { const at = footOf(Y), wide = Math.max(Y.w * 0.72, X * 0.7); return [...Y.shapes, ...about(level(wide, CAP * 0.36), at), ...about(level(wide, CAP * 0.17), at)]; });
  if (P && line) put("₽", () => { const at = footOf(P), wide = Math.max(P.w * 0.9, X * 0.6); return [...P.shapes, ...shifted(level(wide, CAP * 0.2).shapes, at - wide * 0.34, 0)]; });
  if (d && line) put("₫", () => [...d.shapes, ...about(level(d.w * 0.86, Math.min(0, d.foot) - 90), d.w * 0.48)]);

  // The letter that looks as the closing quote does, and the opening one that is its mirror.
  const comma = hand("’") ?? hand(",");
  if (comma) {
    const high = shifted(comma.shapes, 0, CAP - comma.head), back = mapped(high, (x, y) => [comma.w - x, y]);
    put("ʼ", () => high);
    put("‟", () => [...back, ...shifted(back, comma.w + Math.max(36, comma.w * 0.4), 0)]);
  }
  return out;
}
