import type { CatalogFont } from "../core/catalog";
import type { EditorState } from "../core/editor";
import type { Store } from "../store";
import { loadPreview, releaseFont } from "./faces";

/**
 * For a slider that makes a font at each step: the next waits until the last one shows, the steps between are skipped,
 * and the fonts on the way are let go. `set` puts a value into the state. A step still waiting when the font changes in
 * another way, by Undo or another font, is let go too.
 */
export function fontSteps<T>(store: Store, set: (state: EditorState, value: T) => EditorState): (value: T | ((waiting: T | null) => T | null)) => void {
  let next: T | null = null, from: EditorState["settings"] | null = null, making = false, passing: CatalogFont | null = null;
  const make = async () => {
    if (making) return;
    making = true;
    while (next !== null) {
      const value = next, last = passing;
      next = null;
      if (from !== store.get().settings) break;
      store.update((s) => set(s, value));
      const font = passing = store.get().font;
      await loadPreview(font).catch(() => { /* the preview says so */ });
      if (last && last !== store.get().font) releaseFont(last);
    }
    making = false;
  };
  return (value) => {
    const { settings } = store.get();
    if (from !== settings) next = null;
    from = settings;
    next = typeof value === "function" ? (value as (waiting: T | null) => T | null)(next) : value;
    void make();
  };
}
