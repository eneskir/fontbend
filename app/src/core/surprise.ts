/**
 * Surprise: new values for the font's sliders, each inside the range where no letter breaks, so a
 * surprise is always a font one could download. The dots and their switch are left as they are.
 */
import type { Axis } from "./axis";
import type { EditorState } from "./editor";
import { setAxis } from "./editor";

/** The share of the axes a surprise moves: all of them at once reads as noise, not a font. */
const MOVES = 0.6;

/** The range a surprise picks from: the axis's own, inside its break points; a drawn axis stops at its ends. */
function safeRange(a: Axis): [number, number] {
  return [Math.max(a.min, a.breaksBelow ?? -Infinity), Math.min(a.max, a.breaksAbove ?? Infinity)];
}

/** A value with the steps a slider shows: whole numbers, or tenths for an axis narrower than 10. */
const stepped = (v: number, span: number) => (span < 10 ? Math.round(v * 10) / 10 : Math.round(v));

/** `random` returns numbers in [0, 1), as Math.random; a test passes a seeded one. A pick that lands on the font as it was is picked again. */
export function surprise(state: EditorState, random: () => number = Math.random): EditorState {
  const same = (s: EditorState) => JSON.stringify(s.settings.axes) === JSON.stringify(state.settings.axes);
  let next = pick(state, random);
  for (let i = 0; i < 10 && same(next); i++) next = pick(state, random);
  return next;
}

function pick(state: EditorState, random: () => number): EditorState {
  const axes = state.font.axes.filter((a) => a.synthetic !== "switch" && a.synthetic !== "dot");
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
