import { BLANK_SHA256 } from "../core/blank";
import type { Catalog, CatalogFont, Category } from "../core/catalog";
import { selectFont } from "../core/editor";
import { FONT_FILTERS, fontFilters, type FontFilter } from "../core/fontFilter";
import { baseFont } from "../core/mixing";
import { uprightFont } from "../core/italic";
import { fold, t, type Key } from "../i18n";
import type { Store } from "../store";
import { h, listStep, tabArrows } from "./dom";
import { matchBox } from "./match";
import { loadName, nameFamily } from "./faces";
import { onOpened, openedFonts } from "./opened";

const CATEGORIES: readonly Category[] = ["sans", "serif", "slab", "display", "mono", "handwriting"];

/**
 * The left drawer: font files the user opened, then every catalog font by category, each name drawn
 * in its own font. `open` asks for a font file, offered when a search finds nothing.
 */
export function fontList(store: Store, catalog: Catalog, open: () => void): HTMLElement {
  const search = h("input", { class: "field", type: "search", placeholder: t("fonts.search", { n: catalog.fonts.length }), "aria-label": t("fonts.searchLabel") });
  const keys = h("p", { class: "meta font-keys" }, t("fonts.keys"));
  // One axis filter at a time, with the search; pressed again, it lets go. The row is one Tab stop and the left
  // and right arrows move along it, so the fonts stay as near by Tab as before.
  let filter: FontFilter | null = null;
  const FILTER_NAME: Readonly<Record<FontFilter, Key>> = { wdth: "axis.wdth", opsz: "axis.opsz", slnt: "axis.slnt", own: "fonts.ownAxes" };
  const chips = FONT_FILTERS.map((f) => h("button", { class: "chip", type: "button", "aria-pressed": "false", "data-filter": f, onclick: () => {
    filter = filter === f ? null : f;
    for (const c of chips) c.setAttribute("aria-pressed", String(c.dataset.filter === filter));
    narrow();
  } }, t(FILTER_NAME[f])));
  const roveChips = (to: HTMLElement) => { for (const c of chips) c.tabIndex = c === to ? 0 : -1; };
  roveChips(chips[0]!);
  const filters = h("div", { class: "chips", role: "group", "aria-label": t("fonts.filter"), onkeydown: tabArrows(() => chips, roveChips) }, ...chips);
  const list = h("div", { class: "font-groups" });
  const emptyText = h("p", { class: "label" });
  const empty = h("div", { class: "empty", hidden: true }, emptyText);

  const match = matchBox(store, catalog);

  const buttons = new Map<string, HTMLButtonElement>();
  const item = (font: CatalogFont) => {
    // A cell: "Ag" in the font, its name under it in the interface's (design 19.12, Kasa).
    const sample = h("span", { class: "font-cell-sample", "aria-hidden": "true" }, "Ag");
    const button = h("button", { class: "font-item", type: "button", "data-family": fold(font.family), "data-filters": fontFilters(font).join(" "), onclick: () => store.update((s) => selectFont(s, font)) },
      sample, h("span", { class: "font-cell-name" }, font.family));
    buttons.set(font.id, button);
    // "Ag" shows in the interface font until the font's own kilobyte arrives; the blank alphabet would draw empty boxes.
    if (font.local?.sha256 !== BLANK_SHA256) loadName(font).then(() => { sample.style.fontFamily = `"${nameFamily(font)}", "Recursive Text", sans-serif`; }, () => {});
    return h("li", {}, button);
  };
  for (const category of CATEGORIES) {
    const fonts = catalog.fonts.filter((f) => f.category === category);
    if (fonts.length === 0) continue;
    list.append(h("section", { class: "font-group" }, h("h3", { class: "meta" }, t(`category.${category}` as Key)), h("ul", {}, ...fonts.map(item))));
  }
  // Opened files come first, in a section of their own that appears with the first one.
  const openedList = h("ul", {});
  const openedGroup = h("section", { class: "font-group", hidden: true }, h("h3", { class: "meta" }, t("fonts.opened")), openedList);
  list.prepend(openedGroup);
  onOpened((font) => {
    openedList.append(item(font));
    openedGroup.hidden = false;
    // Opened files of one family are told apart by their file names.
    const same = openedFonts().filter((f) => f.family === font.family);
    if (same.length > 1) for (const f of same) {
      const button = buttons.get(f.id)!;
      if (!button.querySelector(".font-file")) button.append(h("span", { class: "meta font-file" }, f.local!.fileName));
    }
    mark();
  });

  const narrow = () => {
    const q = fold(search.value.trim());
    let shown = 0;
    for (const group of list.children as HTMLCollectionOf<HTMLElement>) {
      let inGroup = 0;
      for (const button of group.querySelectorAll<HTMLButtonElement>(".font-item")) {
        const match = button.dataset.family!.includes(q) && (filter === null || button.dataset.filters!.split(" ").includes(filter));
        button.parentElement!.hidden = !match;
        inGroup += Number(match);
      }
      group.hidden = inGroup === 0;
      shown += inGroup;
    }
    empty.hidden = shown > 0;
    rove();
    emptyText.textContent = search.value.trim() ? t("fonts.noMatch", { query: search.value.trim() }) : t("fonts.noFilterMatch");
  };
  search.addEventListener("input", narrow);

  // The list is one Tab stop and the arrow keys move inside it, so the next Tab is past every font.
  // The stop is `to`, else the font in use, else the first font a search leaves.
  const visible = () => [...list.querySelectorAll<HTMLButtonElement>(".font-item")].filter((b) => !b.parentElement!.hidden && !b.closest<HTMLElement>(".font-group")!.hidden);
  const rove = (to?: HTMLButtonElement) => {
    const all = visible(), stop = to ?? all.find((b) => b.hasAttribute("aria-current")) ?? all[0];
    for (const button of buttons.values()) button.tabIndex = button === stop ? 0 : -1;
  };
  list.addEventListener("keydown", (e) => {
    const all = visible();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = i < 0 ? null : listStep(e.key, i, all.length);
    if (next === null) return;
    e.preventDefault(); // the arrows belong to the list here, not to the page's scroll
    rove(all[next]);
    all[next]!.focus();
  });

  const mark = () => {
    for (const [id, button] of buttons) {
      if (id === uprightFont(baseFont(store.get().font)).id) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
    rove();
  };
  mark();
  store.subscribe((now, before) => { if (now.font !== before.font) mark(); });

  // Under the list, a font of the user's own (design 19.12): the same as New font › From a file in My fonts.
  const openOwn = h("button", { class: "secondary-button open-own", type: "button", onclick: open }, h("span", { class: "icon icon-file", "aria-hidden": "true" }), t("fonts.openFile"));
  return h("nav", { class: "drawer", id: "drawer-fonts", role: "tabpanel", "aria-label": t("drawer.fonts") }, search, filters, match.button, match.box, keys, list, empty, openOwn);
}
