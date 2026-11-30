/** The drawer's views, picked by tabs on its top bar: My fonts and Fonts. */
import { t } from "../i18n";
import { h } from "./dom";

export type DrawerView = {
  readonly id: string;
  readonly label: string;
  readonly icon: HTMLElement;
  readonly panel: HTMLElement;
  /** Called each time the view opens. */
  readonly shown?: () => void;
};

/** The tab bar, with the view `first` open. `select` opens a view by id, and moves the keyboard to its tab with `focus`. */
export function drawerTabs(views: readonly DrawerView[], first: string): { readonly bar: HTMLElement; readonly select: (id: string, focus?: boolean) => void } {
  const tabs = views.map((v) => h("button", { class: "foot-button drawer-tab", type: "button", role: "tab", id: `tab-${v.id}`, "aria-controls": v.panel.id, onclick: () => select(v.id) }, v.icon, h("span", { class: "tab-label" }, v.label)));
  const select = (id: string, focus = false) => views.forEach((v, i) => {
    const on = v.id === id;
    tabs[i]!.setAttribute("aria-selected", String(on));
    tabs[i]!.tabIndex = on ? 0 : -1;
    v.panel.hidden = !on;
    if (on) v.shown?.();
    if (on && focus) tabs[i]!.focus();
  });
  // Arrow keys move between tabs, as in any tab list.
  const bar = h("div", { class: "drawer-tabs", role: "tablist", "aria-label": t("drawer.tabs"), onkeydown: (e) => {
    const key = (e as KeyboardEvent).key, i = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0 || (key !== "ArrowRight" && key !== "ArrowLeft")) return;
    const next = (i + (key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    select(views[next]!.id, true);
  } }, ...tabs);
  select(first);
  // Longer words (Meine Schriften) don't fit beside the icons in a narrow drawer: the icons go first.
  const fit = () => {
    bar.classList.remove("is-compact");
    bar.classList.toggle("is-compact", bar.scrollWidth > bar.clientWidth + 1);
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fit).observe(bar);
  document.fonts?.addEventListener("loadingdone", fit);
  return { bar, select };
}
