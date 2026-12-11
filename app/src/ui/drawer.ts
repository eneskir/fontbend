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
 * Where the drawer folds (a phone, styles.css), it starts folded to its tabs; pressing a tab unfolds its view, pressing
 * it again folds it, and so does `fold`, which hands the keyboard to the tab when it was inside the folded view.
 */
export function drawerTabs(views: readonly DrawerView[], first: string): {
  readonly bar: HTMLElement; readonly select: (id: string, focus?: boolean) => void; readonly fold: () => void;
} {
  let current = first, open = false;
  const folds = () => getComputedStyle(bar).getPropertyValue("--drawer-folds").trim() === "1";
  const press = (id: string) => {
    open = !(folds() && open && id === current);
    select(id);
  };
  const tabs = views.map((v) => h("button", { class: "foot-button drawer-tab", type: "button", role: "tab", id: `tab-${v.id}`, "aria-controls": v.panel.id, onclick: () => press(v.id) }, v.icon, h("span", { class: "tab-label" }, v.label)));
  // Whether the drawer is folded, for styles.css and, where it folds, for a screen reader.
  const mark = () => {
    bar.dataset.open = String(open);
    const folding = folds();
    views.forEach((v, i) => {
      if (folding) tabs[i]!.setAttribute("aria-expanded", String(v.id === current && open));
      else tabs[i]!.removeAttribute("aria-expanded");
    });
  };
  const select = (id: string, focus = false) => {
    current = id;
    mark();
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
  // Longer words (Meine Schriften) don't fit beside the icons in a narrow drawer: the icons go first. A new width
  // may also fold or unfold the drawer, which the tabs tell a screen reader.
  const fit = () => {
    bar.classList.remove("is-compact");
    const cut = bar.scrollWidth > bar.clientWidth + 1 || [...bar.querySelectorAll(".tab-label")].some((l) => l.scrollWidth > l.clientWidth + 1);
    bar.classList.toggle("is-compact", cut);
    mark();
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fit).observe(bar);
  document.fonts?.addEventListener("loadingdone", fit);
  const fold = () => {
    if (!folds() || !open) return;
    const i = views.findIndex((v) => v.id === current);
    const inside = views[i]!.panel.contains(document.activeElement);
    open = false;
    mark();
    if (inside) tabs[i]!.focus();
  };
  return { bar, select, fold };
}
