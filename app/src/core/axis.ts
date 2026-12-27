/** One variation axis, as the font's fvar table declares it. */
export type Axis = {
  readonly tag: string;
  readonly min: number;
  readonly default: number;
  readonly max: number;
  /** Past these values some letters break: a contour turns inside out. Measured for catalog fonts by scripts/build-catalog.py. */
  readonly breaksBelow?: number;
  readonly breaksAbove?: number;
  /** Where each of the named letters (NAMED_LETTERS) that breaks on a side starts to break; the first of them breaks at that side's break point. */
  readonly letters?: LetterBreaks;
  /**
   * Not in the font file: Fontbend adds it to the font it draws with. "map" moves the outlines by
   * a linear map (core/synth, core/transform) and goes on past its ends like the font's own axes;
   * "drawn" is a shape drawn at each of the font's masters (core/thicken, core/softness, core/serifs, core/heights) and stops at its ends;
   * "switch" is on (1) or off (0), a box rather than a slider (core/dots); "dot" moves only the dots of
   * i and j (core/dots) and stops at its ends.
   */
  readonly synthetic?: "map" | "drawn" | "switch" | "dot";
};

/** Letter → the value where it starts to break, per side of the axis. */
export type LetterBreaks = { readonly below?: Readonly<Record<string, number>>; readonly above?: Readonly<Record<string, number>> };

/**
 * The letters the app names when they break: Basic Latin letters, figures and the letters Turkish
 * needs. scripts/build-catalog.py reads this line to know which letters to measure. "preview.breaksBelowOther"
 * and "preview.breaksAboveOther" vouch only for A-Z and 0-9: a character set may leave the Turkish letters out of the made file.
 */
export const NAMED_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ÇçĞğİıÖöŞşÜüÂâÎîÛû";

/** Softness: sharp outer corners round toward 100 (core/softness). */
export const SOFT: Axis = { tag: "SOFT", min: 0, default: 0, max: 100, synthetic: "drawn" };
/** Serifs: slabs grow toward 100, serifs fold into their strokes toward -100 (core/serifs). */
export const SERF: Axis = { tag: "SERF", min: -100, default: 0, max: 100, synthetic: "drawn" };

/** Letter dots kept clear of their letter: 1 (the default) keeps them clear, 0 leaves the font as drawn (core/dots). */
export const DOTP: Axis = { tag: "DOTP", min: 0, default: 1, max: 1, synthetic: "switch" };
/** How far the dots of i and j move up (or down), in thousandths of an em (core/dots). */
export const DOTG: Axis = { tag: "DOTG", min: -100, default: 0, max: 200, synthetic: "dot" };
/** The size of the dots of i and j, in percent, grown or shrunk from their bottom so the gap holds (core/dots). */
export const DOTZ: Axis = { tag: "DOTZ", min: 50, default: 100, max: 200, synthetic: "dot" };
/** How square the dots of i and j are, in percent: each point pushed out to the dot's box (core/dots). */
export const DOTS: Axis = { tag: "DOTS", min: 0, default: 0, max: 100, synthetic: "dot" };
/**
 * How tall capitals and small letters stand, how far small letters reach above that and below the line, in percent of
 * the font's own (core/heights). The tags are those type designers use for the same heights.
 */
export const HEIGHT_AXES = [
  { tag: "YTUC", min: 75, default: 100, max: 130, synthetic: "drawn" },
  { tag: "YTLC", min: 75, default: 100, max: 120, synthetic: "drawn" },
  { tag: "YTAS", min: 88, default: 100, max: 130, synthetic: "drawn" },
  { tag: "YTDE", min: 60, default: 100, max: 150, synthetic: "drawn" },
] as const satisfies readonly Axis[];
/** The axes that move only letter dots, which the download pins on the font with them (core/build). */
export const DOT_AXES: readonly Axis[] = [DOTP, DOTG, DOTZ, DOTS];

/**
 * The axes Fontbend adds to a font drawn without them. Width and Slant's own range is narrower or
 * wider by a quarter and a usual italic lean; past it the slider's line is dashed, as for any axis.
 */
export const SYNTHETIC_AXES: readonly Axis[] = [
  { tag: "wdth", min: 75, default: 100, max: 125, synthetic: "map" },
  { tag: "slnt", min: -12, default: 0, max: 0, synthetic: "map" },
  SERF,
  SOFT,
  DOTP,
  DOTG,
  DOTZ,
  DOTS,
  ...HEIGHT_AXES,
];

/**
 * The font's axes and the synthetic ones it lacks, which come last. Serifs fold only in a serif
 * font (`serifed`, core/catalog SERIFED); any other font's Serifs only adds them.
 */
export function withSynthetic(axes: readonly Axis[], serifed: boolean): Axis[] {
  return [...axes, ...SYNTHETIC_AXES
    .filter((s) => !axes.some((a) => a.tag === s.tag))
    .map((s) => (s === SERF && !serifed ? { ...s, min: 0 } : s))];
}

/**
 * The axes to draw on a font (core/previewFont) for `settings`, or every one Fontbend draws without them. Serifs, Softness
 * and an added Weight come together once one of them moves, as each changes the corners the others start from; the
 * heights come apart from those, so neither waits for the other.
 */
export function drawnTags(axes: readonly Axis[], settings?: Readonly<Record<string, number | readonly [number, number]>>): string[] {
  const height = (a: Axis) => HEIGHT_AXES.some((b) => b.tag === a.tag), drawn = axes.filter((a) => a.synthetic === "drawn");
  return [drawn.filter((a) => !height(a)), drawn.filter(height)].flatMap((group) =>
    (!settings || group.some((a) => settings[a.tag] !== undefined && settings[a.tag] !== a.default) ? group.map((a) => a.tag) : []));
}

/** The Weight Fontbend draws for a font without one (core/thicken), from the weight the font is named as. */
export function drawnWeight(named: number): Axis {
  return { tag: "wght", min: 100, default: named >= 100 && named <= 900 ? named : 400, max: 900, synthetic: "drawn" };
}

/** How far past its own range Fontbend lets an axis go: this share of each side's span. */
export const STRETCH = 0.5;

/**
 * The range a slider covers: each side grows by half its span, and a side with no range of
 * its own (default at an end) borrows the other side's span, so every axis can go both ways. A
 * drawn axis (Weight on a font without one, Softness, Serifs) stops at its own ends: past them nothing was drawn.
 */
export function reach(axis: Axis, extra = STRETCH): { readonly min: number; readonly max: number } {
  const { min, default: def, max } = axis;
  if (axis.synthetic === "drawn" || axis.synthetic === "switch" || axis.synthetic === "dot") return { min, max };
  return {
    min: min < def ? min - extra * (def - min) : def - extra * (max - def),
    max: max > def ? max + extra * (max - def) : def + extra * (def - min),
  };
}

/** Pulls a value back inside the reach of the axis. */
export function clampToReach(axis: Axis, value: number): number {
  const r = reach(axis);
  return Math.min(r.max, Math.max(r.min, value));
}

/** Whether a value lies past the font's own range. */
export const isBeyond = (axis: Axis, value: number) => value < axis.min || value > axis.max;

/** The named letters broken at this value, in NAMED_LETTERS order: those past the value where each starts to break. */
export function brokenLetters(axis: Axis, value: number): string[] {
  const below = axis.letters?.below ?? {}, above = axis.letters?.above ?? {};
  return [...NAMED_LETTERS].filter((c) => (below[c] !== undefined && value < below[c]) || (above[c] !== undefined && value > above[c]));
}

/** Where some letters start to break on the way to this value, or null if none do. */
export const breakPast = (axis: Axis, value: number): number | null =>
  axis.breaksBelow !== undefined && value < axis.breaksBelow ? axis.breaksBelow : axis.breaksAbove !== undefined && value > axis.breaksAbove ? axis.breaksAbove : null;
