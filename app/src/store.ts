import type { EditorState } from "./core/editor";

export type Store = {
  get(): EditorState;
  update(change: (state: EditorState) => EditorState): void;
  /** `make` makes a change that waits for a pause (ui/pause), so the next change comes after it and not in its place. */
  waits(make: () => void): void;
  /** Makes the changes that wait; `update` does so itself. */
  settle(): void;
  /** Called after every change with the new and the previous state. */
  subscribe(listener: (now: EditorState, before: EditorState) => void): void;
};

/**
 * `store` for a part of the page that can be out of sight: while `pause` is on it hears of no change, and when it is
 * off again of all it missed as one.
 */
export function pausable(store: Store): Store & { pause(on: boolean): void } {
  const listeners: ((now: EditorState, before: EditorState) => void)[] = [];
  let missed: EditorState | null = null;
  store.subscribe((now, before) => { if (!missed) for (const l of listeners) l(now, before); });
  return {
    ...store,
    subscribe: (l) => void listeners.push(l),
    pause(on) {
      const before = missed, now = store.get();
      if (on) { missed ??= now; return; }
      missed = null;
      if (before && before !== now) for (const l of listeners) l(now, before);
    },
  };
}

export function createStore(initial: EditorState): Store {
  let state = initial;
  const listeners: ((now: EditorState, before: EditorState) => void)[] = [], waiting: (() => void)[] = [];
  const settle = () => { for (const make of waiting) make(); };
  return {
    get: () => state,
    waits: (make) => void waiting.push(make),
    settle,
    update(change) {
      settle();
      const before = state;
      state = change(state);
      if (state !== before) for (const listener of listeners) listener(state, before);
    },
    subscribe: (listener) => void listeners.push(listener),
  };
}
