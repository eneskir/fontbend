/**
 * Surprise: new values for the font's sliders, each inside the range where no letter breaks, so a
 * surprise is always a font one could download. The dots, their switch and the added heights are left as they are.
 */
import { HEIGHT_AXES, type Axis } from "./axis";
import type { EditorState } from "./editor";
import { setAxis } from "./editor";

/** The share of the axes a surprise moves: all of them at once reads as noise, not a font. */
const MOVES = 0.6;

/** The range a surprise or a ready start (core/starts) picks from: the axis's own, inside its break points; a drawn axis stops at its ends. */
export function safeRange(a: Axis): [number, number] {
  return [Math.max(a.min, a.breaksBelow ?? -Infinity), Math.min(a.max, a.breaksAbove ?? Infinity)];
}

/** A value with the steps a slider shows: whole numbers, or tenths for an axis narrower than 10. */
const stepped = (v: number, span: number) => (span < 10 ? Math.round(v * 10) / 10 : Math.round(v));

/** The axes a surprise may move: every slider but the dots, their switch and the added heights. */
export const surpriseAxes = (state: EditorState): readonly Axis[] => state.font.axes.filter((a) => a.synthetic !== "switch" && a.synthetic !== "dot" && !(a.synthetic && HEIGHT_AXES.some((h) => h.tag === a.tag)));

/**
 * `random` returns numbers in [0, 1), as Math.random; a test passes a seeded one. A pick that lands on the font as it
 * was is picked again. `kept`: tags of axes that keep their values; with every axis kept the state comes back as it was.
 */
export function surprise(state: EditorState, random: () => number = Math.random, kept: ReadonlySet<string> = new Set()): EditorState {
  const axes = surpriseAxes(state).filter((a) => !kept.has(a.tag));
  if (!axes.length) return state;
  const same = (s: EditorState) => JSON.stringify(s.settings.axes) === JSON.stringify(state.settings.axes);
  let next = pick(state, axes, random);
  for (let i = 0; i < 10 && same(next); i++) next = pick(state, axes, random);
  return next;
}

function pick(state: EditorState, axes: readonly Axis[], random: () => number): EditorState {
  let next: EditorState = { ...state, settings: { ...state.settings, axes: Object.fromEntries(Object.entries(state.settings.axes).filter(([tag]) => !axes.some((a) => a.tag === tag))) } };
  // At least one axis moves, so a click always changes the font.
  const sure = Math.floor(random() * axes.length);
  axes.forEach((a, i) => {
    if (i !== sure && random() >= MOVES) return;
    const [lo, hi] = safeRange(a);
    if (hi <= lo) return;
    next = setAxis(next, a.tag, stepped(lo + random() * (hi - lo), hi - lo));
  });
  return next;
}
