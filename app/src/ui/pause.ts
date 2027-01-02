import type { EditorState } from "../core/editor";
import type { Store } from "../store";

/**
 * Changes that make the font again, so a drag's wait for a pause of `ms`. `now` makes the one waiting at once, before the
 * controls turn to another letter or pair; any other change, Undo too, makes it first (store.ts), so none is lost.
 */
export function afterPause(store: Store, ms: number): { later(change: (state: EditorState) => EditorState): void; now(): void; /** Whether a change is still to come. */ readonly waiting: boolean } {
  let timer = 0, waiting: ((state: EditorState) => EditorState) | null = null;
  const now = () => {
    clearTimeout(timer);
    const next = waiting;
    waiting = null;
    if (next) store.update(next);
  };
  store.waits(now);
  return {
    later(change) {
      clearTimeout(timer);
      waiting = change;
      timer = window.setTimeout(now, ms);
    },
    now,
    get waiting() { return waiting !== null; },
  };
}
