/**
 * Undo and Redo: two buttons for the app's top bar, and Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y (⌘ on a
 * Mac) anywhere but a text field, which keeps its own undo.
 */
import { createHistory } from "../core/undo";
import type { EditorState } from "../core/editor";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";

/** Whether keys go into a text field, which keeps its own shortcuts. */
export const typing = (el: Element | null) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "range", "button"].includes(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

/** Starts keeping steps from now: what the page opened with is the first state, not a step. */
export function undoControls(store: Store): readonly [HTMLButtonElement, HTMLButtonElement] {
  const history = createHistory();
  let stepping = false;
  const go = (step: (s: EditorState) => EditorState | null) => {
    const next = step(store.get());
    if (!next) return;
    stepping = true;
    try { store.update(() => next); } finally { stepping = false; }
    show();
  };
  const undo = h("button", { class: "text-button", type: "button", "aria-keyshortcuts": "Control+Z", title: t("adjust.undo"), onclick: () => go(history.undo) }, h("span", { class: "icon icon-undo", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("adjust.undo")));
  const redo = h("button", { class: "text-button", type: "button", "aria-keyshortcuts": "Control+Shift+Z", title: t("adjust.redo"), onclick: () => go(history.redo) }, h("span", { class: "icon icon-redo", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("adjust.redo")));
  const show = () => { undo.disabled = !history.canUndo; redo.disabled = !history.canRedo; };
  store.subscribe((now, before) => {
    if (stepping) return;
    history.record(now, before, performance.now());
    show();
  });
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || typing(document.activeElement)) return;
    const key = e.key.toLowerCase();
    const back = key === "z" && !e.shiftKey, forward = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    if (!back && !forward) return;
    e.preventDefault();
    go(back ? history.undo : history.redo);
  });
  show();
  return [undo, redo] as const;
}
