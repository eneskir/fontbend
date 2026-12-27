import type { EditorState } from "../core/editor";
import type { Store } from "../store";

/**
 * Changes that make the font again, so a drag's wait for a pause of `ms`. `now` makes the one waiting at once, before the
 * controls turn to another letter or pair. One whose font changed meanwhile, by Undo or another font, is let go.
 */
export function afterPause(store: Store, ms: number): { later(change: (state: EditorState) => EditorState): void; now(): void; /** Whether a change is still to come. */ readonly waiting: boolean } {
  let timer = 0, waiting: { readonly change: (state: EditorState) => EditorState; readonly from: EditorState["settings"] } | null = null;
  const now = () => {
    clearTimeout(timer);
    const next = waiting;
    waiting = null;
    if (next && next.from === store.get().settings) store.update(next.change);
  };
  return {
    later(change) {
      clearTimeout(timer);
      waiting = { change, from: store.get().settings };
      timer = window.setTimeout(now, ms);
    },
    now,
    get waiting() { return waiting?.from === store.get().settings; },
  };
}
