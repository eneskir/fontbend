/** The font as the user opened it, before this visit's changes: what one letter goes back to, and what an alphabet of the user's own is compared with. */
import type { EditorState } from "../core/editor";
import { baseFont } from "../core/mixing";
import type { Store } from "../store";

export type Opened = { get(): EditorState; /** The font on screen now is one just opened. */ mark(): void };

export function asOpened(store: Store): Opened {
  const starts = new WeakMap<EditorState["work"], EditorState>();
  const mark = () => { const s = store.get(); starts.set(s.work, s); };
  mark();
  store.subscribe((now, before) => {
    if (!starts.has(now.work) || (now.work === before.work && baseFont(now.font) !== baseFont(before.font))) mark();
  });
  return { get: () => starts.get(store.get().work)!, mark };
}
