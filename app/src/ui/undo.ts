/**
 * Undo and Redo: two buttons for the app's top bar, and Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y (⌘ on a
 * Mac) anywhere but a text field, which keeps its own undo. The History view lists the same steps,
 * newest first, and a click on one takes the font there.
 */
import { createHistory } from "../core/undo";
import type { EditorState } from "../core/editor";
import { stepChange } from "../core/summary";
import { currentLang, t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";

/** Whether keys go into a text field, which keeps its own shortcuts. */
export const typing = (el: Element | null) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "range", "button"].includes(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

/** `first`: the letter board, whose own cleared letter Undo brings back before any step. Starts keeping steps from now: what the page opened with is the first state, not a step. `stepped` hears of each step back or forward. */
export function undoControls(store: Store, stepped: (now: EditorState, before: EditorState) => void = () => {}, first?: { readonly cleared: boolean; reset(): void }): { readonly undo: HTMLButtonElement; readonly redo: HTMLButtonElement; readonly view: HTMLElement; readonly render: () => void; readonly show: () => void; readonly begin: () => void } {
  let history = createHistory(Date.now());
  let stepping = false;
  const go = (step: (s: EditorState) => EditorState | null) => {
    const before = store.get(), next = step(before);
    if (!next) return;
    stepping = true;
    try { store.update(() => next); } finally { stepping = false; }
    stepped(next, before);
    show();
    render();
  };
  const back = () => { if (first?.cleared) first.reset(); else go((s) => history.undo(s)); };
  const undo = h("button", { class: "text-button", type: "button", "aria-keyshortcuts": "Control+Z", title: t("adjust.undo"), onclick: back }, h("span", { class: "icon icon-undo", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("adjust.undo")));
  const redo = h("button", { class: "text-button", type: "button", "aria-keyshortcuts": "Control+Shift+Z", title: t("adjust.redo"), onclick: () => go((s) => history.redo(s)) }, h("span", { class: "icon icon-redo", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("adjust.redo")));
  const list = h("ol", { class: "history-list" });
  const view = h("div", { class: "drawer history-view", id: "drawer-history", role: "tabpanel", "aria-label": t("drawer.history"), hidden: true },
    h("p", { class: "meta history-hint" }, t("history.hint")), list);
  const time = new Intl.DateTimeFormat(currentLang(), { hour: "2-digit", minute: "2-digit" });
  const render = () => {
    if (view.hidden) return;
    const current = store.get(), { list: entries, here } = history.entries(current);
    const states = entries.map((e) => ({ ...current, ...e.step }));
    list.replaceChildren(...entries.map((e, i) => {
      const what = i === 0 ? t("history.start", { family: e.step.font.family }) : stepChange(states[i - 1]!, states[i]!);
      return h("li", {}, h("button", { class: `history-item${i > here ? " is-undone" : ""}`, type: "button", "aria-current": i === here ? "step" : "false", onclick: () => go((s) => history.goTo(i, s)) },
        h("span", { class: "history-what" }, what), h("span", { class: "history-time" }, time.format(e.at))));
    }).reverse());
  };
  let queued = false;
  const show = () => {
    undo.disabled = !history.canUndo && !first?.cleared; redo.disabled = !history.canRedo;
    if (queued || view.hidden) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  };
  // What a press of the pointer changes, or its slider once it rests, belongs to that press until the next one, or a key.
  let presses = 0, press: number | null = null;
  document.addEventListener("pointerdown", () => { press = ++presses; }, true);
  document.addEventListener("keydown", () => { press = null; }, true);
  store.subscribe((now, before) => {
    if (stepping) return;
    history.record(now, before, Date.now(), press);
    show();
  });
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || typing(document.activeElement)) return;
    const key = e.key.toLowerCase();
    const undone = key === "z" && !e.shiftKey, forward = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    if (!undone && !forward) return;
    e.preventDefault();
    if (undone) back(); else go((s) => history.redo(s));
  });
  show();
  /** The page's own font has come after a wait: what it opened with is the first state, not a step. */
  const begin = () => { history = createHistory(Date.now()); show(); };
  return { undo, redo, view, render, show, begin };
}
