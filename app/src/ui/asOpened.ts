/** The font as the user opened it, before this visit's changes: what one letter goes back to, and what an alphabet of the user's own is compared with. */
import type { EditorState } from "../core/editor";
import { baseFont } from "../core/mixing";
import type { Store } from "../store";

export type Opened = { get(): EditorState; /** The font on screen now is one just opened. */ mark(): void };

export function asOpened(store: Store): Opened {
  let state = store.get();
  store.subscribe((now, before) => { if (baseFont(now.font) !== baseFont(before.font)) state = now; });
  return { get: () => state, mark: () => { state = store.get(); } };
}
