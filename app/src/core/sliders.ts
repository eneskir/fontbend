import { HEIGHT_AXES, type Axis } from "./axis";
import type { CatalogFont } from "./catalog";
import { MESSAGES, num, t, withUnit, type Key } from "../i18n";

/**
 * The big sliders at the top of Adjust, stacked in this order. Weight is the font's wght; Width,
 * Slant, Serifs and Softness are its wdth, slnt, SERF and SOFT when it has them, else axes
 * Fontbend adds (SYNTHETIC_AXES), so every font with a weight axis has all five. Slant shows
 * degrees of lean, positive to the right, the opposite sign of slnt.
 */
export const BIG_SLIDERS = [
  { key: "weight", tag: "wght", unit: "", flip: false },
  { key: "width", tag: "wdth", unit: "%", flip: false },
  { key: "slant", tag: "slnt", unit: "°", flip: true },
  { key: "serifs", tag: "SERF", unit: "", flip: false },
  { key: "softness", tag: "SOFT", unit: "", flip: false },
] as const;

export type BigSlider = (typeof BIG_SLIDERS)[number] & { readonly axis: Axis };

export function bigSliders(font: CatalogFont): BigSlider[] {
  return BIG_SLIDERS.flatMap((s) => {
    const axis = font.axes.find((a) => a.tag === s.tag);
    return axis ? [{ ...s, axis }] : [];
  });
}

/** A big slider's axis as its card shows it: Slant turned around to lean right as positive; `sign` turns a card value back. */
export function cardAxis(b: BigSlider): { axis: Axis; sign: 1 | -1 } {
  return b.flip ? { axis: flipped(b.axis), sign: -1 } : { axis: b.axis, sign: 1 };
}

/** The axes under Font axes: the font's own, less those the big sliders and the heights show. */
export function fontAxes(font: CatalogFont): Axis[] {
  return font.axes.filter((a) => !a.synthetic && !BIG_SLIDERS.some((s) => s.tag === a.tag) && !HEIGHTS.includes(a.tag));
}

const HEIGHTS: readonly string[] = [...HEIGHT_AXES.map((a) => a.tag), "YTFI"];

/** The heights of the letters and figures: the font's own axes for them, else those Fontbend adds. */
export function heightAxes(font: CatalogFont): Axis[] {
  return HEIGHTS.flatMap((tag) => font.axes.find((a) => a.tag === tag) ?? []);
}

/**
 * The plain name of an axis a non-designer can read ("axis.<tag>" in locales), else its tag
 * (an axis of an opened file that has no name here).
 */
export function axisLabel(tag: string): string {
  const key = `axis.${tag}`;
  return key in MESSAGES.en ? t(key as Key) : tag;
}

/** The axis's code to show beside its name; null where the code is the only name it has. */
export function axisCode(tag: string): string | null {
  return axisLabel(tag) === tag ? null : tag;
}

/** Where a dragged slider lands: fine enough for short ranges (0 to 1), whole numbers for long ones. */
export function stepFor(axis: Axis): number {
  const span = axis.max - axis.min;
  return span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1;
}

/** An arrow key moves a slider one step; with Shift a coarse step, ten of them; with Ctrl or Alt a fine one, a tenth. */
export type Nudge = "step" | "coarse" | "fine";
const NUDGE_SCALE: Record<Nudge, number> = { step: 1, coarse: 10, fine: 0.1 };

/** One arrow key press: a whole unit, or a tenth on short ranges (0 to 1), scaled by the nudge. */
export function nudgeSize(axis: Axis, nudge: Nudge): number {
  return (axis.max - axis.min <= 2 ? 0.1 : 1) * NUDGE_SCALE[nudge];
}

/** The finest value a slider holds: a fine nudge, which typing reaches too. */
export const fineStep = (axis: Axis): number => nudgeSize(axis, "fine");

/** Where an arrow key press takes a value: moved `by` (negative is down), inside the slider's ends, on the fine grid. */
export function nudged(value: number, by: number, lo: number, hi: number, fine: number): number {
  return Number(Math.min(hi, Math.max(lo, value + by)).toFixed(decimalsFor(fine))) + 0;
}

const decimalsFor = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

/** A value as the slider shows it: no more decimals than the step has, no trailing zeros. */
export function formatValue(value: number, step: number): string {
  const decimals = decimalsFor(step);
  return num(Number(value.toFixed(decimals)) + 0, decimals); // + 0: no −0
}

/** A value as a slider card shows it, with its unit where the language writes it: "75%", "%75", "5°". */
export function shownValue(value: number, axis: Axis, unit = ""): string {
  return withUnit(formatValue(value, fineStep(axis)), unit);
}

/**
 * A number typed into a slider, on its step grid and inside its ends; null when it isn't a number.
 * Either decimal mark reads ("1,5" is 1.5), and a unit or spaces are left out.
 */
export function typedValue(text: string, lo: number, hi: number, step: number): number | null {
  const plain = text.replace(/[\s%°]/g, "").replace(/[−–]/g, "-").replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(plain)) return null;
  const v = Math.min(hi, Math.max(lo, Math.round(Number(plain) / step) * step));
  return Number(v.toFixed(decimalsFor(step))) + 0;
}

/** How far a value is from the original, with its sign: "+300", "-25". */
export function formatDelta(value: number, original: number, step: number): string {
  const text = formatValue(value - original, step);
  return text.startsWith("-") ? text : `+${text}`;
}

/** An axis turned around, for a slider that shows the opposite sign (Slant). */
export function flipped(axis: Axis): Axis {
  const turn = (x: number) => 0 - x; // not -x: −0 would reach the slider
  return {
    tag: axis.tag, min: turn(axis.max), default: turn(axis.default), max: turn(axis.min),
    ...(axis.breaksAbove !== undefined ? { breaksBelow: turn(axis.breaksAbove) } : {}),
    ...(axis.breaksBelow !== undefined ? { breaksAbove: turn(axis.breaksBelow) } : {}),
    ...(axis.synthetic ? { synthetic: axis.synthetic } : {}),
  };
}

/** How far a finger goes, in pixels, before it is clear whether it slides or scrolls. */
const SURE = 6;

/**
 * A finger on a slider. The browser moves a slider the moment it is touched, so a page scrolled by a swipe that
 * starts on one would change its number. The number waits: a finger that goes sideways slides, one that is lifted
 * where it came down sets it there, and one that scrolls changes nothing.
 */
export function fingerHold(): { down(x: number, y: number): void; move(x: number, y: number): void; holds(value: number): boolean; up(): number | null; cancel(): void } {
  let from: readonly [number, number] | null = null, scrolls = false, wanted: number | null = null;
  const cancel = () => { from = wanted = null; scrolls = false; };
  return {
    down: (x, y) => { cancel(); from = [x, y]; },
    move: (x, y) => {
      if (!from || scrolls) return;
      const dx = Math.abs(x - from[0]), dy = Math.abs(y - from[1]);
      if (Math.max(dx, dy) < SURE) return;
      if (dx > dy) cancel(); else scrolls = true;
    },
    holds: (value) => { if (!from) return false; wanted = value; return true; },
    up: () => { const v = scrolls ? null : wanted; cancel(); return v; },
    cancel,
  };
}
