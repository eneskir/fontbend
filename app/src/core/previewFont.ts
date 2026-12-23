/**
 * The font the page draws with: the shipped file with every axis reaching past its ends and the
 * axes Fontbend adds. Serifs and Softness are drawn on the font's own masters, so they come first
 * and stay at their ends while the rest stretch; letter dots are kept clear over the stretched
 * range (core/dots); Width and Slant are linear maps of the stretched outlines, so they come last.
 *
 * Drawing Serifs and Softness takes seconds on large fonts (2 s more for Inter, 5 s for Roboto
 * Flex, measured 01.12), so the font without them is made first and the one with them only once
 * either slider moves (`draw`).
 */
import { reach, SERF, SOFT, STRETCH, type Axis } from "./axis";
import type { Category } from "./catalog";
import { serifs } from "./serifs";
import { softness } from "./softness";
import { stretchFont } from "./stretch";
import { letterDots } from "./dots";
import { addAxes } from "./synth";
import { thicken } from "./thicken";
import { drawTurkishIAsI } from "./turkish";

export function previewFont(shipped: Uint8Array, axes: readonly Axis[], category: Category | null, draw: boolean): Uint8Array {
  return previewParts(shipped, axes, category, draw).font;
}

/**
 * The preview font and, on the way, the stretched font with the letter-dot axes (null where the font
 * has no dot of its own), which the download pins too (core/build), so it is made once.
 */
export function previewParts(shipped: Uint8Array, axes: readonly Axis[], category: Category | null, draw: boolean): { font: Uint8Array; dotted: Uint8Array | null } {
  const drawn = draw ? axes.filter((a) => a.synthetic === "drawn").map((a) => a.tag) : [];
  const mapped = axes.filter((a) => a.synthetic === "map").map((a) => ({ tag: a.tag as "wdth" | "slnt", default: a.default, ...reach(a) }));
  const stretched = stretchFont(drawAxes(shipped, drawn, category), STRETCH, drawn).bytes;
  const dotted = letterDots(stretched);
  return { font: addAxes(dotted ?? stretched, mapped), dotted };
}

/**
 * The font with Turkish i drawn as i (core/turkish), a Weight axis when `tags` has one (core/thicken), whose ends
 * then count as the font's own masters, and the Serifs and Softness axes among `tags` drawn on those; the download
 * draws the same way (core/build).
 */
export function drawAxes(font: Uint8Array, tags: readonly string[], category: Category | null): Uint8Array {
  font = drawTurkishIAsI(font);
  if (tags.includes("wght")) font = thicken(font);
  if (tags.includes(SERF.tag)) font = serifs(font, category);
  if (tags.includes(SOFT.tag)) font = softness(font);
  return font;
}
