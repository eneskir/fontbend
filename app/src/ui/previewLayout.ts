import { SIZES } from "../core/samples";

export const guideNames = (saved: string | null, compact: boolean) => saved === null ? !compact : saved === "on";

/** Measure at the default size so a wider preview can grow back to it. */
export function previewSize(chosen: number | null, base: number, available: number, word: number): number {
  if (chosen !== null) return chosen;
  if (!available || word <= available) return base;
  return Math.max(SIZES[0], Math.floor(base * available / word));
}

/** Letters whose dots the dot sliders move. */
const DOTTED = /[ij\u0307\u0308]/u;
/**
 * How far over the baseline a line of text reaches, in px: `inked` as the font draws it, more where the sliders raise
 * its letters (`ascender`: as it was and as it is now) or its dots, which grow from about a tenth of the letter's size.
 */
export function lineReach(inked: number, line: string, px: number, [was, now]: readonly [number, number], values: Readonly<Record<string, number>>): number {
  const dots = DOTTED.test(line.normalize("NFD")) ? Math.max(0, values.DOTG ?? 0) / 1000 + Math.max(0, (values.DOTZ ?? 100) - 100) / 1000 : 0;
  return inked * (was > 0 ? Math.max(1, now / was) : 1) + dots * px;
}
