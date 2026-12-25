/** How a rounded stroke leaves a stem: for the alphabets made from numbers and for letters written as text. */

export type Rounding = { readonly rx: number; readonly ry: number };

/** Rounding on the side of a letter that runs into a stem `w` wide: tight enough that the curve is still there where the stem begins. */
export function meeting({ rx, ry }: Rounding, w: number, bar: number): Rounding {
  const u = 1 - Math.min(1, 0.45 * bar / Math.max(1, ry));
  return { rx: Math.min(rx, w / (1 - Math.sqrt(1 - u * u))), ry };
}

/** How much of its rounding the inside keeps at the stem where the stroke branches: a little lower than on its other side. */
export const INNER = 0.8;

/**
 * How a rounded stroke branches out of a stem `w` wide: its outside starts further in, so it leaves the stem's edge
 * `drop` below the top, and its inside is rounded there nearly as on its other side. Null where the rounding ends within
 * the stem. `by`: how far in its corner moves.
 */
export function branching({ rx, ry }: Rounding, w: number, drop: number): (Rounding & { readonly by: number }) | null {
  const free = rx - w;
  if (free < 6 || drop >= ry) return null;
  const by = Math.max(0, Math.min(w - 6, rx - free / Math.sqrt(1 - (1 - drop / ry) ** 2)));
  return { rx: rx - by, ry, by };
}

/** The rounding inside a stroke `thick` across whose outside is rounded by `r`, where there is room for `most`. */
export const within = (r: number, thick: number, most: number): number => Math.max(0, Math.min(most, Math.max(r - thick, r * 0.3)));
