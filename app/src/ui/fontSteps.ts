import type { CatalogFont } from "../core/catalog";
import type { EditorState } from "../core/editor";
import type { Store } from "../store";
import { loadPreview, releaseFont } from "./faces";

/**
 * For a slider that makes a font at each step: the next waits until the last one shows, the steps between are skipped,
 * and the fonts on the way are let go. `set` puts a value into the state.
 */
export function fontSteps<T>(store: Store, set: (state: EditorState, value: T) => EditorState): (value: T | ((waiting: T | null) => T | null)) => void {
  let next: T | null = null, making = false, passing: CatalogFont | null = null;
  const make = async () => {
    if (making) return;
    making = true;
    while (next !== null) {
      const value = next, last = passing;
      next = null;
      store.update((s) => set(s, value));
      const font = passing = store.get().font;
      await loadPreview(font).catch(() => { /* the preview says so */ });
      if (last && last !== store.get().font) releaseFont(last);
    }
    making = false;
  };
  return (value) => {
    next = typeof value === "function" ? (value as (waiting: T | null) => T | null)(next) : value;
    void make();
  };
}
