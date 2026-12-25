/** Accents drawn by hand: a sign such as ¨ drawn once stands on every letter that wears it. */
import type { Drawings } from "./draw";
import type { Accent } from "./kitLatin";
import { drawnOutline, shapesOf, type Shape } from "./shapes";
import { boxOf } from "./shapeEdit";

/** Accent by its combining code point → the sign that shows it alone, and a small letter that wears it where the sign stands. */
export const SIGN: Readonly<Record<number, readonly [sign: string, on: string]>> = {
  0x300: ["`", "à"], 0x301: ["´", "á"], 0x302: ["ˆ", "â"], 0x303: ["˜", "ã"], 0x304: ["¯", "ā"], 0x306: ["˘", "ă"], 0x307: ["˙", "ċ"],
  0x308: ["¨", "ä"], 0x30a: ["˚", "å"], 0x30b: ["˝", "ő"], 0x30c: ["ˇ", "č"], 0x327: ["¸", "ç"], 0x328: ["˛", "ę"],
};
const DOTTED: Readonly<Record<string, number>> = { i: 0x307, j: 0x307 };
/** Letters whose accent Unicode calls a cedilla and that take a comma. */
export const WITH_COMMA = "ĢģĶķĻļŅņŖŗ";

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

/** `accents` with the user's own signs among `own` in place of the alphabet's: as far from a small letter as they were drawn, and higher over a capital. */
export function withOwnAccents(accents: ReadonlyMap<string, Accent>, own: Drawings): ReadonlyMap<string, Accent> {
  const signs = new Map(Object.entries(SIGN).flatMap(([code, [sign]]): [number, Mark][] => {
    const drawing = own[sign], shapes = drawing && (drawing.shapes ?? shapesOf(drawing)?.shapes);
    return shapes?.some((s) => s.ink === "add") ? [[Number(code), { shapes, middle: middleOf(shapes, Number(code) >= 0x327) }]] : [];
  }));
  if (!signs.size) return accents;
  return new Map([...accents].map(([c, accent]) => {
    const code = DOTTED[c] ?? c.normalize("NFD").codePointAt(1)!, mark = WITH_COMMA.includes(c) ? undefined : signs.get(code);
    if (!mark) return [c, accent];
    const hangs = code >= 0x327, foot = (a: Accent) => boxOf(a.draw(0, 500))!.b, up = Math.round(foot(accent) - foot(accents.get(SIGN[code]![1])!));
    return [c, { ...accent, own: true, draw: (l: number, r: number) => {
      const by = Math.round(middleOf(accent.draw(l, r), hangs) - mark.middle), to = (p: { readonly x: number; readonly y: number }) => ({ x: p.x + by, y: p.y + up });
      return mark.shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => ({ ...p, ...to(p), ...(p.in && { in: to(p.in) }), ...(p.out && { out: to(p.out) }) })) }));
    } }];
  }));
}
