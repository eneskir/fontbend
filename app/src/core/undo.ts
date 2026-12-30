/**
 * Undo and redo of what makes the font: the font chosen, its settings and its name. The sample, its
 * text and size are how the font is looked at, not part of it, and stay as they are.
 */
import type { EditorState } from "./editor";

export type Step = Pick<EditorState, "font" | "settings" | "name" | "work">;

/** Changes closer together than this are one step: a slider dragged or a key held makes dozens. */
export const STEP_GAP_MS = 600;
/** The most steps kept back. */
export const STEPS_KEPT = 100;

/** A state of the font and when it came about, in the clock `record` is given. */
export type Entry = { readonly step: Step; readonly at: number };

const stepOf = (s: EditorState): Step => ({ font: s.font, settings: s.settings, name: s.name, work: s.work });
const makesFont = (now: EditorState, before: EditorState) => now.font !== before.font || now.settings !== before.settings || now.name !== before.name;

export type History = {
  /**
   * Called on every change of the editor; `at` is its time in ms. A change that leaves the font as it was is no step.
   * `press`: the press of the pointer it came from; one press is one step, however slowly it is dragged.
   */
  record(now: EditorState, before: EditorState, at: number, press?: number | null): void;
  /** The next change starts a step of its own, however soon it comes. */
  split(): void;
  /** The state a step back, or null when there is none. */
  undo(current: EditorState): EditorState | null;
  redo(current: EditorState): EditorState | null;
  /** Every state kept, oldest first, `current` among them at `here`. */
  entries(current: EditorState): { readonly list: readonly Entry[]; readonly here: number };
  /** The state at `index` of `entries`, or null when that is where the font already is. */
  goTo(index: number, current: EditorState): EditorState | null;
  /** The steps kept from the last visit (core/keptSteps), `here` being the state this history starts from; those undone then come back only where nothing was done since. */
  bring(list: readonly Entry[], here: number): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
};

/** `startedAt`: when the state the page opened with came about. */
export function createHistory(startedAt = 0): History {
  const past: Entry[] = [], future: Entry[] = [];
  let lastAt = -Infinity, currentAt = startedAt, lastPress: number | null = null;
  const split = () => { lastAt = -Infinity; lastPress = null; };
  const move = (from: Entry[], to: Entry[], current: EditorState) => {
    const entry = from.pop();
    if (!entry) return null;
    to.push({ step: stepOf(current), at: currentAt });
    currentAt = entry.at;
    split();
    return { ...current, ...entry.step };
  };
  const undo = (current: EditorState) => move(past, future, current);
  const redo = (current: EditorState) => move(future, past, current);
  return {
    record(now, before, at, press = null) {
      if (!makesFont(now, before)) return;
      if (now.work !== before.work || (at - lastAt > STEP_GAP_MS && (press === null || press !== lastPress))) {
        past.push({ step: stepOf(before), at: currentAt });
        if (past.length > STEPS_KEPT) past.shift();
        currentAt = at;
      }
      lastAt = at;
      lastPress = press;
      future.length = 0;
    },
    split,
    undo,
    redo,
    entries: (current) => ({ list: [...past, { step: stepOf(current), at: currentAt }, ...[...future].reverse()], here: past.length }),
    goTo(index, current) {
      let state: EditorState | null = current, moved = false;
      while (state && index < past.length) { state = undo(state); moved = true; }
      while (state && index > past.length) { state = redo(state); moved = true; }
      return moved ? state : null;
    },
    bring(list, here) {
      const first = list[here];
      if (!first) return;
      if (past.length) past[0] = { ...past[0]!, at: first.at };
      else currentAt = first.at;
      if (!past.length && !future.length) future.push(...list.slice(here + 1).reverse());
      past.unshift(...list.slice(0, here));
      if (past.length > STEPS_KEPT) past.splice(0, past.length - STEPS_KEPT);
    },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
  };
}
