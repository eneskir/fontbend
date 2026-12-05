type Attr = string | number | boolean | undefined;
type Props = { [key: string]: Attr | ((event: Event) => void) };

/** Builds an element: props starting with "on" become listeners, true sets an empty attribute, false and undefined are left out. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === "function") el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, "");
    else if (value !== false && value !== undefined) el.setAttribute(key, String(value));
  }
  el.append(...children);
  return el;
}

/**
 * A tab list's keydown listener: the left and right arrows go from the focused tab to its neighbour, round the ends,
 * pick it and focus it. `tabs` is read at each key, so the list may be rebuilt.
 */
export function tabArrows(tabs: () => readonly HTMLElement[], pick: (tab: HTMLElement, i: number) => void): (event: Event) => void {
  return (event) => {
    const key = (event as KeyboardEvent).key, all = tabs(), i = all.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || (key !== "ArrowRight" && key !== "ArrowLeft")) return;
    event.preventDefault(); // the arrows belong to the tabs here, not to a slider or the page
    const next = (i + (key === "ArrowRight" ? 1 : all.length - 1)) % all.length;
    pick(all[next]!, next);
    all[next]!.focus();
  };
}
