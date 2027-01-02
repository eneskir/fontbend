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

/** A field's mousedown listener: a press on text that is chosen whole leaves it so, as the next digits replace it. */
export function keepChosen(event: Event): void {
  const field = event.currentTarget as HTMLInputElement;
  if (document.activeElement === field && field.value && field.selectionEnd! - field.selectionStart! === field.value.length) event.preventDefault();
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

/**
 * Where a key takes the focus in a list read from top to bottom, from item `i` of `n`: the arrows one item,
 * stopping at the ends, Home and End to the ends; null for any other key.
 */
export function listStep(key: string, i: number, n: number): number | null {
  if (key === "ArrowDown") return Math.min(i + 1, n - 1);
  if (key === "ArrowUp") return Math.max(i - 1, 0);
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}

/**
 * Where a key takes the focus in a grid of `cols` columns, from item `i` of `n`: left and right one cell,
 * up and down one row, stopping at the ends; null for any other key.
 */
export function gridStep(key: string, i: number, n: number, cols: number): number | null {
  const c = Math.max(1, cols);
  if (key === "ArrowRight") return Math.min(i + 1, n - 1);
  if (key === "ArrowLeft") return Math.max(i - 1, 0);
  if (key === "ArrowDown") return Math.min(i + c, n - 1);
  if (key === "ArrowUp") return Math.max(i - c, 0);
  return null;
}

/** How many columns a grid shows now, from its computed tracks. */
export function gridCols(grid: Element | null): number {
  if (!grid) return 1;
  return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length);
}

/** The text of an editable line: a line break the browser wrote as an element is one in the text too. */
export function typedText(el: Node): string {
  if (!el.textContent) return "";
  let text = "";
  for (const node of el.childNodes) {
    if (node.nodeName === "BR") text += "\n";
    else if (node.nodeType === 3) text += node.nodeValue ?? "";
    else text += (text && /^(DIV|P)$/.test(node.nodeName) ? "\n" : "") + typedText(node);
  }
  return text;
}

/** The characters of an element's text on the first line it is laid out in. */
export function firstLine(el: HTMLElement): string {
  const text = el.firstChild, all = el.textContent ?? "";
  if (text?.nodeType !== 3) return all;
  const range = document.createRange(), length = text.nodeValue!.length;
  let first: DOMRect | null = null;
  for (let i = 0; i < length; i++) {
    range.setStart(text, i); range.setEnd(text, i + 1);
    const box = range.getBoundingClientRect();
    if (!box.width) continue;
    first ??= box;
    if (box.top > first.top + first.height / 2) return text.nodeValue!.slice(0, i);
  }
  return text.nodeValue!;
}

/** Whether the screen is touched, so a hint says tap and names no key. */
export const byTouch = (): boolean => matchMedia("(pointer: coarse)").matches;
