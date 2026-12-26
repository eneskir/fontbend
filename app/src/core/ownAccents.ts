/** Accents drawn by hand: a sign such as ¨ drawn once stands on every letter that wears it. */
import type { Drawings } from "./draw";
import type { Accent } from "./kitLatin";
import { drawnOutline, shapesOf, type Shape } from "./shapes";
import { boxOf, inkBoxOf } from "./shapeEdit";

/** Accent by its combining code point → the sign that shows it alone. */
export const SIGN: Readonly<Record<number, string>> = {
  0x300: "`", 0x301: "´", 0x302: "ˆ", 0x303: "˜", 0x304: "¯", 0x306: "˘", 0x307: "˙", 0x308: "¨", 0x30a: "˚", 0x30b: "˝", 0x30c: "ˇ", 0x327: "¸", 0x328: "˛",
};
const DOTTED: Readonly<Record<string, number>> = { i: 0x307, j: 0x307 };
/** Letters whose accent Unicode calls a cedilla and that take a comma. */
export const WITH_COMMA = "ĢģĶķĻļŅņŖŗ";
const COMMA = 0x326;

type Mark = { readonly shapes: readonly Shape[]; readonly middle: number };

/** Where an accent is held: the middle of its ink, or of its top edge where it hangs from the letter. */
function middleOf(shapes: readonly Shape[], hangs: boolean): number {
  const box = boxOf(shapes)!;
  if (!hangs) return (box.l + box.r) / 2;
  const top = shapes.flatMap((s) => s.nodes).filter((p) => p.y > box.t - 6).map((p) => p.x);
  return (Math.min(...top) + Math.max(...top)) / 2;
}

/** The letter without its dot, or null for one whose ink is all of a piece. */
function withoutDot(shapes: readonly Shape[]): readonly Shape[] | null {
  const all = shapes.map((s) => ({ s, box: boxOf([s])! })), ink = all.filter(({ s }) => s.ink === "add").sort((a, b) => a.box.b - b.box.b);
  let top = ink[0]?.box.t ?? 0;
  for (const { box } of ink) if (box.b <= top + 2) top = Math.max(top, box.t);
  const body = all.filter(({ box }) => box.b <= top + 2);
  return body.length < all.length && ink.some(({ box }) => box.b > top + 2) ? body.map(({ s }) => s) : null;
}

/** `own` with ı from the user's i and ȷ from their j, where they drew no other: í, ï and the Turkish ı stand on these. */
export function withDotless(own: Drawings): Drawings {
  const more = [["i", "ı"], ["j", "ȷ"]].flatMap(([dotted, bare]) => {
    const from = own[dotted!], shapes = from && !own[bare!] && (from.shapes ?? shapesOf(from)?.shapes), body = shapes && withoutDot(shapes), made = body && drawnOutline({ shapes: body, advance: from!.advance });
    return made ? [[bare!, { ...made, shapes: body }] as const] : [];
  });
  return more.length ? { ...own, ...Object.fromEntries(more) } : own;
}

/** A round letter ends this much higher than a flat one of its height at most. */
export const OVERSHOOT = 14;
const inkOnly = (shapes: readonly Shape[]): boolean => { const ink = inkBoxOf(shapes)!, all = boxOf(shapes)!; return all.b >= ink.b && all.t <= ink.t; };

/** `accents` with the user's own signs among `own` in place of the alphabet's: over a letter `small` high where they were drawn, and as far from a taller one. */
export function withOwnAccents(accents: ReadonlyMap<string, Accent>, own: Drawings, small: number): ReadonlyMap<string, Accent> {
  const signs = new Map(Object.entries(SIGN).flatMap(([code, sign]): [number, Mark][] => {
    // A cut that reaches past its sign would go into the letter too.
    const drawing = own[sign], shapes = drawing && (drawing.shapes && inkOnly(drawing.shapes) ? drawing.shapes : shapesOf(drawing)?.shapes);
    return shapes?.some((s) => s.ink === "add") ? [[Number(code), { shapes, middle: middleOf(shapes, Number(code) >= 0x327) }]] : [];
  }));
  // The comma under ķ and ș is the user's own comma, smaller; ģ wears it turned, on top.
  const comma = own[","], hung = comma && (comma.shapes ?? shapesOf(comma)?.shapes), ink = hung && inkBoxOf(hung);
  if (!signs.size && !ink) return accents;
  const capital = own.H?.shapes ? inkBoxOf(own.H.shapes)!.t : 700, above = (top: number) => (top < small * 1.15 ? 0 : Math.round((Math.abs(top - capital) <= OVERSHOOT ? capital : top) - small));
  return new Map([...accents].map(([c, accent]) => {
    const code = DOTTED[c] ?? c.normalize("NFD").codePointAt(1)!, mark = WITH_COMMA.includes(c) ? undefined : signs.get(code);
    if (ink && (WITH_COMMA.includes(c) || code === COMMA)) return [c, { ...accent, own: true, draw: (l: number, r: number) => {
      const place = boxOf(accent.draw(l, r))!, size = Math.min(1, Math.max(0.6, ((place.t - place.b) * 1.15) / (ink.t - ink.b))), turn = c === "ģ" ? -1 : 1, middle = (place.l + place.r) / 2;
      const to = (p: { readonly x: number; readonly y: number }) => ({ x: Math.round(middle + (p.x - (ink.l + ink.r) / 2) * size * turn), y: Math.round(turn > 0 ? place.t + (p.y - ink.t) * size : place.b + (ink.t - p.y) * size) });
      return hung.map((s) => ({ ...s, nodes: s.nodes.map((p) => ({ ...p, ...to(p), ...(p.in && { in: to(p.in) }), ...(p.out && { out: to(p.out) }) })) }));
    } }];
    if (!mark) return [c, accent];
    const hangs = code >= 0x327;
    return [c, { ...accent, own: true, draw: (l: number, r: number, top = small) => {
      const by = Math.round(middleOf(accent.draw(l, r), hangs) - mark.middle), up = hangs ? 0 : above(top), to = (p: { readonly x: number; readonly y: number }) => ({ x: p.x + by, y: p.y + up });
      return mark.shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => ({ ...p, ...to(p), ...(p.in && { in: to(p.in) }), ...(p.out && { out: to(p.out) }) })) }));
    } }];
  }));
}
