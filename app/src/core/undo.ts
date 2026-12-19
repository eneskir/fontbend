/**
 * Undo and redo of what makes the font: the font chosen, its settings and its name. The sample, its
 * text and size are how the font is looked at, not part of it, and stay as they are.
 */
import type { EditorState } from "./editor";

export type Step = Pick<EditorState, "font" | "settings" | "name">;

/** Changes closer together than this are one step: a slider dragged or a key held makes dozens. */
export const STEP_GAP_MS = 600;
/** The most steps kept back. */
export const STEPS_KEPT = 100;

const stepOf = (s: EditorState): Step => ({ font: s.font, settings: s.settings, name: s.name });
const makesFont = (now: EditorState, before: EditorState) => now.font !== before.font || now.settings !== before.settings;

export type History = {
  /** Called on every change of the editor; `at` is its time in ms. A change that leaves the font as it was is no step. */
  record(now: EditorState, before: EditorState, at: number): void;
  /** The state a step back, or null when there is none. */
  undo(current: EditorState): EditorState | null;
  redo(current: EditorState): EditorState | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
};

export function createHistory(): History {
  const past: Step[] = [], future: Step[] = [];
  let lastAt = -Infinity;
  const move = (from: Step[], to: Step[], current: EditorState) => {
    const step = from.pop();
    if (!step) return null;
    to.push(stepOf(current));
    // The next change starts a step of its own, even right after.
    lastAt = -Infinity;
    return { ...current, ...step };
  };
  return {
    record(now, before, at) {
      if (!makesFont(now, before)) return;
      if (at - lastAt > STEP_GAP_MS) {
        past.push(stepOf(before));
        if (past.length > STEPS_KEPT) past.shift();
      }
      lastAt = at;
      future.length = 0;
    },
    undo: (current) => move(past, future, current),
    redo: (current) => move(future, past, current),
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
  };
}
