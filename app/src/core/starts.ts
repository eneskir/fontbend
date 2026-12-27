/**
 * Quick staquick startsts: a few named looks, each a set of slider values and spacing for the font in hand, for someone who does
 * not know the sliders yet. The font stays, and so do its letters, drawings, pairs and options; the values stay inside
 * the range where no letter breaks (core/surprise), so a start is always a font one could download.
 */
import type { Axis } from "./axis";
import { axisValue, setAxis, type EditorState } from "./editor";
import { safeRange, surpriseAxes } from "./surprise";

type Start = {
  /** Optical size is part of it: Roboto Flex at 40 % width draws a line 8 % shorter at its own 14 and 26 % at 144 (measured 22.12). */
  readonly axes: Readonly<Record<string, number>>;
  readonly tracking?: number;
  readonly leading?: number;
  /** What makes the look: a font whose sliders do not reach it does not offer the start. */
  readonly needs?: { readonly tag: string; readonly min?: number; readonly max?: number };
  /**
   * The look rests on a width, so a font without one of its own is stretched for it, with these values instead: squeezed
   * letters close up at a full bold. The other starts leave such a font's width alone.
   */
  readonly stretch?: { readonly wght: number; readonly tracking: number };
};

const STARTS = {
  headline: { axes: { wght: 850, wdth: 92, opsz: 72 }, needs: { tag: "wght", min: 700 } },
  reading: { axes: { wght: 430, wdth: 104, opsz: 12 }, tracking: 15, leading: 150 },
  poster: { axes: { wght: 800, wdth: 40, opsz: 144 }, needs: { tag: "wdth", max: 80 }, stretch: { wght: 640, tracking: 25 } },
  rounded: { axes: { wght: 620, SOFT: 100 }, needs: { tag: "SOFT", min: 50 } },
  airy: { axes: { wght: 200, wdth: 108, opsz: 72 }, tracking: 50, needs: { tag: "wght", max: 300 } },
  logo: { axes: { wght: 700, wdth: 145, opsz: 100 }, tracking: 10, needs: { tag: "wdth", min: 120 }, stretch: { wght: 700, tracking: 10 } },
} as const satisfies Record<string, Start>;

export type StartId = keyof typeof STARTS;
export const START_IDS = Object.keys(STARTS) as StartId[];

const inside = (a: Axis, v: number) => {
  const [lo, hi] = safeRange(a);
  return Math.min(hi, Math.max(lo, v));
};

/** The font at a start: every slider the start does not name goes back to its default, the letter dots stay. */
export function applyStart(state: EditorState, id: StartId): EditorState {
  const start: Start = STARTS[id], moved = new Set(surpriseAxes(state).map((a) => a.tag));
  const kept = Object.fromEntries(Object.entries(state.settings.axes).filter(([tag]) => !moved.has(tag)));
  const stretched = state.font.axes.some((a) => a.tag === "wdth" && a.synthetic) ? start.stretch : undefined;
  const values: Record<string, number> = { ...start.axes, ...(stretched && { wght: stretched.wght }) };
  const fresh: EditorState = { ...state, settings: { ...state.settings, axes: kept, tracking: stretched?.tracking ?? start.tracking ?? 0, wordSpacing: 0, leading: start.leading ?? null } };
  return state.font.axes.reduce((s, a) => {
    const v = values[a.tag];
    return v === undefined || (a.tag === "wdth" && a.synthetic && !start.stretch) ? s : setAxis(s, a.tag, inside(a, v));
  }, fresh);
}

/** The starts the font's sliders reach. */
export const startsFor = (state: EditorState): StartId[] => START_IDS.filter((id) => {
  const { needs }: Start = STARTS[id];
  if (!needs) return true;
  if (!state.font.axes.some((a) => a.tag === needs.tag)) return false;
  const v = axisValue(applyStart(state, id), needs.tag);
  return v >= (needs.min ?? -Infinity) && v <= (needs.max ?? Infinity);
});

/** The start whose values the sliders and spacing stand at, or null. */
export const startOf = (state: EditorState): StartId | null => startsFor(state).find((id) => {
  const a = applyStart(state, id).settings, b = state.settings, tags = Object.keys(a.axes);
  return a.tracking === b.tracking && a.wordSpacing === b.wordSpacing && a.leading === b.leading && tags.length === Object.keys(b.axes).length && tags.every((tag) => a.axes[tag] === b.axes[tag]);
}) ?? null;
