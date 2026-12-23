/**
 * What an alphabet made from numbers brings beside its characters: small capitals, figures for fractions of any size,
 * and figures all as wide as each other for columns. Programs ask for them by name (core/forms).
 */
import type { Drawing, Drawings } from "./draw";
import { formKey } from "./forms";
import { drawnOf, KIT_CHARS, kitDrawings, kitMaster, type Kit } from "./kit";
import { SMALL_FIGURE } from "./kitSigns";
import type { Drawn, Node } from "./shapes";
import type { Pt } from "./svg";

const CAP = 700, DIGITS = [..."0123456789"], RAISED = [..."⁰¹²³⁴⁵⁶⁷⁸⁹"];
const CAPITALS = [...KIT_CHARS].filter((c) => /\p{Lu}/u.test(c));
export const EXTRA_KEYS: readonly string[] = [...CAPITALS.map((c) => formKey(c, "small")), ...DIGITS.flatMap((c) => [formKey(c, "under"), formKey(c, "column")])];

/** How much of a capital's size its small one has: a little taller than the small letters. */
export const smallCapSize = (kit: Kit): number => Math.min(0.94, kit.small * 1.05 / CAP);

/** The alphabet a small capital is drawn in before it is made small: heavier, so it looks as dark as the small letters. */
function forCapitals(kit: Kit): Kit {
  const k = smallCapSize(kit), more = Math.max(1, 0.92 / k);
  return { ...kit, stem: kit.stem * more, bar: kit.bar * more, room: kit.room * 1.04 / k };
}

type Move = (p: Pt) => Pt;
const n = (v: number) => Math.round(v);
const byCapital = (k: number): Move => (p) => ({ x: n(p.x * k), y: n(p.y * k) });
const byUnder: Move = (p) => ({ x: p.x, y: p.y - n(CAP * (1 - SMALL_FIGURE)) });
const byColumn = (advance: number, wide: number): Move => (p) => ({ x: p.x + n((wide - advance) / 2), y: p.y });

/** The extras of `kit` as drawings. `letters`: its characters, those the user drew by hand among them; `own`: the user's. */
export function kitExtras(kit: Kit, own: Drawings, letters: Drawings): Drawings {
  const k = smallCapSize(kit), put = (o: Drawing, move: Move, advance: number): Drawing => ({ d: o.d.replace(/(-?[0-9.]+) (-?[0-9.]+)/g, (_, x: string, y: string) => { const p = move({ x: Number(x), y: Number(y) }); return `${p.x} ${p.y}`; }), advance });
  const capitals: Drawings = { ...kitDrawings(forCapitals(kit), own, CAPITALS), ...Object.fromEntries(CAPITALS.flatMap((c) => (own[c] ? [[c, own[c]!]] : []))) };
  const wide = Math.max(...DIGITS.map((c) => letters[c]?.advance ?? 0));
  return Object.fromEntries([
    ...Object.entries(capitals).map(([c, o]) => [formKey(c, "small"), put(o, byCapital(k), n(o.advance * k))]),
    ...DIGITS.flatMap((c, i) => { const one = letters[c], raised = letters[RAISED[i]!]; return one && raised ? [[formKey(c, "under"), put(raised, byUnder, raised.advance)], [formKey(c, "column"), put(one, byColumn(one.advance, wide), wide)]] : []; }),
  ]);
}

/** Everything the alphabet `kit` puts in a font: its characters, `own` ones drawn by hand among them, and its extras. */
export function wholeAlphabet(kit: Kit, own: Drawings = {}): Drawings {
  const letters = { ...kitDrawings(kit, own), ...own };
  return { ...letters, ...kitExtras(kit, own, letters) };
}

/** The same extras as shapes with every node of every weight (core/kit's kitMaster). `letters`: the alphabet's characters in that form. */
export function extrasMaster(kit: Kit, own: Drawings, letters: ReadonlyMap<string, Drawn>): ReadonlyMap<string, Drawn> {
  const k = smallCapSize(kit), node = (p: Node, move: Move): Node => ({ ...p, ...move(p), ...(p.in && { in: move(p.in) }), ...(p.out && { out: move(p.out) }) });
  const put = (o: Drawn, move: Move, advance: number): Drawn => ({ shapes: o.shapes.map((s) => ({ ...s, nodes: s.nodes.map((p) => node(p, move)) })), advance });
  // A figure drawn by hand keeps its shape at every weight, but not its place: the column grows around it.
  const figure = (c: string) => (own[c] ? drawnOf(own[c]) : letters.get(c)), wide = Math.max(...DIGITS.map((c) => figure(c)?.advance ?? 0));
  return new Map([
    ...[...kitMaster(forCapitals(kit), own, CAPITALS)].map(([c, o]) => [formKey(c, "small"), put(o, byCapital(k), n(o.advance * k))] as const),
    ...DIGITS.flatMap((c, i) => { const one = figure(c), raised = letters.get(RAISED[i]!); return one && raised ? [[formKey(c, "under"), put(raised, byUnder, raised.advance)] as const, [formKey(c, "column"), put(one, byColumn(one.advance, wide), wide)] as const] : []; }),
  ]);
}
