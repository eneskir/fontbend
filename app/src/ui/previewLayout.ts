import { SIZES } from "../core/samples";

export const guideNames = (saved: string | null, compact: boolean) => saved === null ? !compact : saved === "on";

/** Measure at the default size so a wider preview can grow back to it. */
export function previewSize(chosen: number | null, base: number, available: number, word: number): number {
  if (chosen !== null) return chosen;
  if (!available || word <= available) return base;
  return Math.max(SIZES[0], Math.floor(base * available / word));
}
