/**
 * Undo and Redo: two buttons for the app's top bar, and Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y (⌘ on a
 * Mac) anywhere but a text field, which keeps its own undo. The History view lists the same steps,
 * newest first, and a click on one takes the font there; over them stand the versions saved under a name (core/versions).
 */
import type { CatalogFont } from "../core/catalog";
import type { EditorState } from "../core/editor";
import { packSteps, readSteps, stepsFrom } from "../core/keptSteps";
import { createHistory, type Step } from "../core/undo";
import { stepChange } from "../core/summary";
import { currentLang, t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { versionList, type VersionsOf } from "./versions";

const KEY = "fontbend.history";

/** Whether keys go into a text field, which keeps its own shortcuts. */
export const typing = (el: Element | null) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "range", "button"].includes(el.type)) || (el instanceof HTMLElement && el.isContentEditable);

/** A slider's number that holds what the font has: there is no typing to take back, so the keys undo the font's steps. */
const settled = (el: Element | null) => el?.classList.contains("slider-number") && !el.classList.contains("is-typing");

/** `first`: the letter board, whose own cleared letter Undo brings back before any step. Starts keeping steps from now: what the page opened with is the first state, not a step. `stepped` hears of each step back or forward. `kept`: the versions of the font being edited. */
export function undoControls(store: Store, stepped: (now: EditorState, before: EditorState) => void = () => {}, first?: { readonly cleared: boolean; stepBack(): void }, kept?: VersionsOf): { readonly undo: HTMLButtonElement; readonly redo: HTMLButtonElement; readonly view: HTMLElement; readonly render: () => void; readonly show: () => void; readonly begin: () => void; readonly apart: (change: (s: EditorState) => EditorState) => void; readonly links: string[]; readonly bring: (fonts: readonly CatalogFont[]) => void } {
  let history = createHistory(Date.now());
  // `fresh`: something was done since the steps were last kept.
  let stepping = false, fresh = false;
  const go = (step: (s: EditorState) => EditorState | null) => {
    store.settle();
    const before = store.get(), next = step(before);
    if (!next) return;
    stepping = true;
    try { store.update(() => next); } finally { stepping = false; }
    stepped(next, before);
    show();
    render();
  };
  const back = () => { if (first?.cleared) first.stepBack(); else go((s) => history.undo(s)); };
  const undo = h("button", { class: "text-button", type: "button", "aria-keyshortcuts": "Control+Z", title: t("adjust.undo"), onclick: back }, h("span", { class: "icon icon-undo", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("adjust.undo")));
  const redo = h("button", { class: "text-button", type: "button", "aria-keyshortcuts": "Control+Shift+Z", title: t("adjust.redo"), onclick: () => go((s) => history.redo(s)) }, h("span", { class: "icon icon-redo", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("adjust.redo")));
  const list = h("ol", { class: "history-list" });
  // Back to a version: one step, so Undo leaves it again.
  const versions = kept && versionList(kept, () => store.get(), (step: Step) => {
    const before = store.get();
    apart((s) => ({ ...s, font: step.font, settings: step.settings, name: step.name }));
    stepped(store.get(), before);
    render();
  }, (at) => when(at));
  const view = h("div", { class: "drawer history-view", id: "drawer-history", role: "tabpanel", "aria-label": t("drawer.history"), hidden: true },
    ...(versions ? [versions.el] : []), h("section", { class: "history-part" }, h("h3", { class: "meta" }, t("history.steps")), list));
  const time = new Intl.DateTimeFormat(currentLang(), { hour: "2-digit", minute: "2-digit" }), day = new Intl.DateTimeFormat(currentLang(), { day: "numeric", month: "short" });
  const when = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? time : day).format(at);
  const render = () => {
    if (view.hidden) return;
    versions?.render();
    const current = store.get(), { list: entries, here } = history.entries(current);
    const states = entries.map((e) => ({ ...current, ...e.step }));
    // Restore the selected step after both the immediate and the queued redraw.
    const focused = list.contains(document.activeElement);
    list.replaceChildren(...entries.map((e, i) => {
      const what = i === 0 ? t("history.start", { family: e.step.font.family }) : stepChange(states[i - 1]!, states[i]!);
      return h("li", {}, h("button", { class: `history-item${i > here ? " is-undone" : ""}`, type: "button", "aria-current": i === here ? "step" : "false", onclick: () => go((s) => history.goTo(i, s)) },
        h("span", { class: "history-what" }, what), h("span", { class: "history-time" }, when(e.at))));
    }).reverse());
    if (focused) list.querySelector<HTMLButtonElement>('[aria-current="step"]')?.focus({ preventScroll: true });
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
    if (now.settings !== before.settings || now.name !== before.name) fresh = true;
    if (stepping) return;
    history.record(now, before, Date.now(), press);
    show();
  });
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || (typing(document.activeElement) && !settled(document.activeElement))) return;
    const key = e.key.toLowerCase();
    const undone = key === "z" && !e.shiftKey, forward = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    if (!undone && !forward) return;
    e.preventDefault();
    if (undone) back(); else go((s) => history.redo(s));
  });
  show();
  /** The page's own font has come after a wait: what it opened with is the first state, not a step. */
  const begin = () => { history = createHistory(Date.now()); fresh = false; show(); };
  let left: ReturnType<typeof readSteps> = null;
  try { left = readSteps(localStorage.getItem(KEY)); } catch { /* this browser keeps nothing */ }
  /** The steps of the last visit, once the fonts they need are here. */
  const bring = (fonts: readonly CatalogFont[]) => {
    const found = stepsFrom(fonts, left, history.entries(store.get()).list[0]!.step, kept?.own);
    left = null;
    if (!found) return;
    history.bring(found.list, found.here);
    show();
    render();
  };
  // Until they are back, leaving the page must not write over them; nor may a tab where nothing was done, over another's.
  const leave = () => {
    if (!fresh) return;
    if (left && kept?.available) bring(kept.available());
    if (left) return;
    const { list, here } = history.entries(store.get());
    try {
      localStorage.setItem(KEY, packSteps(list, here, undefined, kept?.ownerOf));
      fresh = false;
    } catch { /* retry when hidden again */ }
  };
  window.addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leave(); });
  /** A change that is a step of its own, whatever the user does just before or after it. */
  const apart = (change: (s: EditorState) => EditorState) => { store.settle(); history.split(); store.update(change); history.split(); };
  return { undo, redo, view, render, show, begin, apart, links: left?.list.map((e) => e.link) ?? [], bring };
}
