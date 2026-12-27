/**
 * The sample's height lines (ui/preview) taken by the pointer: a line follows it up and down, and the letters with it,
 * by the same axis its slider moves (core/axis, HEIGHT_AXES). A line is held anywhere along it, or by its name, which
 * stands behind the letters. While the text is being edited, only its name and the empty canvas beside the letters hold
 * it, so letters are still picked with the pointer. A click that moves nothing goes to the text, as it would without a line.
 */
import { valueFor, type Heights } from "../core/metrics";
import { axisValue, setAxis } from "../core/editor";
import type { Store } from "../store";

/** A line as it is drawn: from the row's top, in pixels. `top`: of its name, null while names are off. */
export type Level = { readonly key: Exclude<keyof Heights, "em">; readonly tag: string; readonly y: number; readonly top: number | null };
export type Drawn = { readonly levels: readonly Level[]; readonly base: number; readonly px: number; readonly heights: (values: Readonly<Record<string, number>>) => Heights; readonly values: Readonly<Record<string, number>> };

const NEAR = 4, STARTS = 3, NAME = 16;

/** `drawn`: the lines on show, null while there are none; `mark`: shows which line is held or can be. */
export function dragGuides(row: HTMLElement, text: HTMLElement, store: Store, drawn: () => Drawn | null, mark: (key: Level["key"] | null, held: boolean) => void): void {
  let held: { readonly level: Level; readonly from: number; readonly x: number; readonly id: number; moved: boolean } | null = null, near: Level | null = null;

  const lineAt = (e: PointerEvent): Level | null => {
    const now = drawn();
    if (!now || e.pointerType === "touch") return null;
    const axes = store.get().font.axes, box = row.getBoundingClientRect(), y = e.clientY - box.top;
    const levels = now.levels.filter((l) => axes.some((a) => a.tag === l.tag));
    const names = row.querySelectorAll<HTMLElement>(".guide-name");
    const named = levels.find((l) => l.top !== null && y >= l.top && y < l.top + NAME && [...names].some((n) => n.dataset.key === l.key && e.clientX >= n.getBoundingClientRect().left));
    if (named) return named;
    const line = levels.reduce<Level | null>((a, l) => (Math.abs(l.y - y) <= NEAR && (!a || Math.abs(l.y - y) < Math.abs(a.y - y)) ? l : a), null);
    if (!line || e.clientX < text.getBoundingClientRect().left) return null;
    if (document.activeElement !== text) return line;
    const letters = document.createRange();
    letters.selectNodeContents(text);
    return [...letters.getClientRects()].some((r) => e.clientX <= r.right + NEAR && e.clientY >= r.top && e.clientY <= r.bottom) ? null : line;
  };
  const show = (level: Level | null) => {
    if (level?.key === near?.key) return;
    near = level;
    row.classList.toggle("is-on-line", level !== null);
    mark(level?.key ?? null, held !== null);
  };

  row.addEventListener("pointermove", (e) => {
    if (!held) return show(e.buttons ? null : lineAt(e));
    if (!held.moved && Math.abs(e.clientY - held.from) < STARTS) return;
    held.moved = true;
    const now = drawn(), { key, tag, y } = held.level, axis = store.get().font.axes.find((a) => a.tag === tag);
    if (!now || !axis) return;
    const value = valueFor(now.heights, now.values, axis, key, ((now.base - (y + e.clientY - held.from)) / now.px) * now.heights(now.values).em);
    if (value !== null && value !== axisValue(store.get(), tag)) store.update((s) => setAxis(s, tag, value));
    mark(key, true);
  });
  row.addEventListener("pointerdown", (e) => {
    const level = e.button === 0 ? lineAt(e) : null;
    if (!level) return;
    held = { level, from: e.clientY, x: e.clientX, id: e.pointerId, moved: false };
    row.setPointerCapture(e.pointerId);
  });
  // The text would start a selection.
  row.addEventListener("mousedown", (e) => { if (held) e.preventDefault(); });
  const drop = (click: boolean) => {
    const was = held;
    if (!was) return;
    held = null;
    if (row.hasPointerCapture(was.id)) row.releasePointerCapture(was.id);
    near = null;
    row.classList.remove("is-on-line");
    mark(null, false);
    const at = click && !was.moved ? document.caretPositionFromPoint?.(was.x, was.from) : null;
    if (!at || !text.contains(at.offsetNode)) return;
    text.focus({ preventScroll: true });
    getSelection()?.collapse(at.offsetNode, at.offset);
  };
  row.addEventListener("pointerup", () => drop(true));
  row.addEventListener("pointercancel", () => drop(false));
  row.addEventListener("pointerleave", () => { if (!held) show(null); });
}
