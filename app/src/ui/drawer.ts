/** The drawer's views, picked by tabs on its top bar: My fonts and Fonts. */
import { t } from "../i18n";
import { h, tabArrows } from "./dom";

export type DrawerView = {
  readonly id: string;
  readonly label: string;
  readonly icon: HTMLElement;
  readonly panel: HTMLElement;
  /** Called each time the view opens. */
  readonly shown?: () => void;
};

/**
 * The tab bar, with the view `first` open. `select` opens a view by id, and moves the keyboard to its tab with `focus`.
 * The drawer folds to its tabs: pressing a tab unfolds its view, pressing the open one again folds it, and so do `fold`
 * and the drawer's close button; `fold` hands the keyboard to the tab when it was inside the folded view. It starts
 * unfolded where `startOpen` says so (beside the sample; on a phone it covers the sample, so it starts folded).
 */
export function drawerTabs(views: readonly DrawerView[], first: string, startOpen: boolean): {
  readonly bar: HTMLElement; readonly select: (id: string, focus?: boolean) => void; readonly fold: () => void;
  readonly unfold: () => void; readonly title: HTMLElement;
} {
  let current = first, open = startOpen;
  // The open view's name, at the head of the drawer.
  const title = h("h2", { class: "label drawer-title-text" });
  const press = (id: string) => {
    open = !(open && id === current);
    select(id);
  };
  const tabs = views.map((v) => h("button", { class: "foot-button drawer-tab", type: "button", role: "tab", id: `tab-${v.id}`, "aria-controls": v.panel.id, title: v.label, onclick: () => press(v.id) }, v.icon, h("span", { class: "tab-label" }, v.label)));
  // Whether the drawer is folded, for styles.css and a screen reader.
  const mark = () => {
    bar.dataset.open = String(open);
    views.forEach((v, i) => tabs[i]!.setAttribute("aria-expanded", String(v.id === current && open)));
  };
  const select = (id: string, focus = false) => {
    current = id;
    mark();
    title.textContent = views.find((v) => v.id === id)?.label ?? "";
    views.forEach((v, i) => {
      const on = v.id === id;
      tabs[i]!.setAttribute("aria-selected", String(on));
      tabs[i]!.tabIndex = on ? 0 : -1;
      v.panel.hidden = !on;
      if (on) v.shown?.();
      if (on && focus) tabs[i]!.focus();
    });
  };
  const bar = h("div", { class: "drawer-tabs", role: "tablist", "aria-label": t("drawer.tabs"), onkeydown: tabArrows(() => tabs, (_, i) => select(views[i]!.id)) }, ...tabs);
  select(first);
  // Longer words (Meine Schriften) don't fit on a phone's row of tabs: first the icons go, then the closed tabs' words.
  const fit = () => {
    const cut = () => bar.scrollWidth > bar.clientWidth + 1 || [...bar.querySelectorAll(".tab-label")].some((l) => l.scrollWidth > l.clientWidth + 1);
    bar.classList.remove("is-compact", "is-icons");
    if (!cut()) return;
    bar.classList.add("is-compact");
    if (cut()) bar.classList.replace("is-compact", "is-icons");
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fit).observe(bar);
  document.fonts?.addEventListener("loadingdone", fit);
  const fold = () => {
    if (!open) return;
    const i = views.findIndex((v) => v.id === current);
    const inside = views[i]!.panel.contains(document.activeElement);
    open = false;
    mark();
    if (inside) tabs[i]!.focus();
  };
  const unfold = () => {
    open = true;
    mark();
  };
  return { bar, select, fold, unfold, title };
}
