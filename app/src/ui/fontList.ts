import { BLANK_SHA256 } from "../core/blank";
import { CATEGORIES, type Catalog, type CatalogFont, type Category } from "../core/catalog";
import { selectFont } from "../core/editor";
import { FONT_FILTERS, fontFilters, type FontFilter } from "../core/fontFilter";
import { baseFont } from "../core/mixing";
import { uprightFont } from "../core/italic";
import { english, fold, t, type Key } from "../i18n";
import type { Store } from "../store";
import { h, listStep } from "./dom";
import { matchBox } from "./match";
import { menuButton } from "./menu";
import { cellWord } from "./cellWord";
import { loadName, nameFamily } from "./faces";
import { libraryFonts, loadLibrary } from "./library";
import { onOpened, openedFonts } from "./opened";

/** How many fonts the list holds in all (vite.config.ts). */
declare const __FONTS__: number;

/** The list's sections: Fontbend's own fonts, the catalog's kinds, then the library's fonts made for one alphabet beside Latin. */
type Section = Category | "own" | "other";
const sectionOf = (font: CatalogFont): Section => (font.own ? "own" : font.script ? "other" : font.category!);
/** How many of Fontbend's own fonts show before the rest are asked for. */
const OWN_SHOWN = 6;
const FOLDED_KEY = "fontbend.foldedFonts";
const SVG = "http://www.w3.org/2000/svg";

/** A library font's letters for its cell, on the same line as the letters the catalog's cells set in text: 28 px letters in 32 px. */
export function cellLetters(width: number, path: string): SVGElement {
  const svg = document.createElementNS(SVG, "svg"), letters = document.createElementNS(SVG, "path");
  svg.setAttribute("viewBox", `0 -920 ${width} 1143`);
  svg.setAttribute("class", "font-cell-letters");
  svg.setAttribute("aria-hidden", "true");
  letters.setAttribute("d", path);
  svg.append(letters);
  return svg;
}

/**
 * The left drawer: font files the user opened, then the catalog's fonts by category, each name drawn
 * in its own font, and under each category the library's others, shown on asking; a search or a filter
 * looks through them all. A section folds to its title, which is kept between visits. `open` asks for a font file, offered when a search finds nothing.
 */
export function fontList(store: Store, catalog: Catalog, open: () => void): { readonly el: HTMLElement; readonly byPicture: (picture?: File) => void } {
  const search = h("input", { class: "field", type: "search", placeholder: t("fonts.search", { n: __FONTS__ }), "aria-label": t("fonts.searchLabel") });
  const keys = h("p", { class: "meta font-keys" }, t("fonts.keys"));
  // The filters are in a list of their own behind the button beside the search; a font has to pass each one ticked.
  const picked = new Set<FontFilter>();
  const FILTER_NAME: Readonly<Record<FontFilter, Key>> = { sell: "download.licenseFree", wdth: "axis.wdth", opsz: "axis.opsz", slnt: "axis.slnt", own: "fonts.ownAxes" };
  const filters = menuButton("font-filters", t("fonts.filter"), [h("span", { class: "icon icon-filter", "aria-hidden": "true" })], [
    h("fieldset", { class: "menu-options" }, h("legend", { class: "visually-hidden" }, t("fonts.filter")), ...FONT_FILTERS.map((f) => {
      const box = h("input", { type: "checkbox", value: f, onchange: () => {
        if (!picked.delete(f)) picked.add(f);
        filterButton.classList.toggle("is-on", picked.size > 0);
        narrow();
      } });
      return h("label", { class: "menu-option" }, box, t(FILTER_NAME[f]));
    }))], "icon-button filter-button");
  const filterButton = filters.firstElementChild as HTMLButtonElement;
  filterButton.title = t("fonts.filter");
  filterButton.setAttribute("aria-label", t("fonts.filter"));
  const list = h("div", { class: "font-groups" });
  const emptyText = h("p", { class: "label" });
  const empty = h("div", { class: "empty", hidden: true }, emptyText);

  const match = matchBox(store, catalog);

  const buttons = new Map<string, HTMLButtonElement>();
  /** The cells whose "Ag" is still to come; the user's word may stand in for it meanwhile. */
  const coming = new Map<string, Element>();
  const item = (font: CatalogFont) => {
    // A cell: "Ag" in the font, or the user's word (ui/cellWord), its name under it in the interface's (design 19.12, Kasa).
    const sample = font.cell ? cellLetters(font.cell.width, font.cell.path) : font.own ? cellLetters(1, "") : h("span", { class: "font-cell-sample", "aria-hidden": "true" }, "Ag");
    const button = h("button", { class: "font-item", type: "button", "data-family": fold(font.family), "data-filters": fontFilters(font).join(" "), onclick: () => store.update((s) => selectFont(s, font)) },
      sample, h("span", { class: "font-cell-name" }, font.family));
    buttons.set(font.id, button);
    if (font.own && !font.cell) coming.set(font.id, sample);
    // "Ag" shows in the interface font until the font's own kilobyte arrives; the blank alphabet would draw empty boxes.
    const { nameFile } = font;
    if (nameFile && font.local?.sha256 !== BLANK_SHA256) loadName({ ...font, nameFile }).then(() => { sample.style.fontFamily = `"${nameFamily(font)}", "Recursive Text", sans-serif`; }, () => {});
    return h("li", {}, button);
  };
  const folded = new Set<string>((() => { try { const v: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } })());
  /** A section's title, the button that folds it. */
  const title = (id: string, name: string, cells: HTMLElement) => {
    cells.id = `fonts-${id}`;
    const button = h("button", { class: "fold-button", type: "button", "aria-controls": cells.id, "aria-expanded": "true", onclick: () => {
      if (!folded.delete(id)) folded.add(id);
      try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded])); } catch { /* kept until the page closes */ }
      narrow();
    } }, name);
    return h("h3", { class: "meta" }, button);
  };
  const shelves = ["own" as const, ...CATEGORIES, "other" as const].map((id) => {
    const cells = h("ul", {}, ...catalog.fonts.filter((f) => sectionOf(f) === id).map(item));
    // Its place is kept while the library is on its way, so the sections under it stay where they are.
    const more = h("button", { class: "text-button show-all is-coming", type: "button", hidden: true, "aria-expanded": "false", onclick: () => {
      shelf.open = !shelf.open;
      narrow();
      // Folded from its far end, the section would leave the drawer somewhere below it.
      if (!shelf.open) shelf.el.scrollIntoView({ block: "nearest" });
    } });
    const name = `category.${id}` as Key, el = h("section", { class: "font-group", "data-section": id }, title(id, t(name), cells), cells, more);
    el.hidden = cells.childElementCount === 0;
    const shelf = { id, cells, more, el, names: [t(name), english(name)].map(fold), open: false };
    return shelf;
  });
  list.append(...shelves.map((s) => s.el));
  // The library's cells, folded under each section's own until asked for, as most of Fontbend's own are.
  const later = new Set<HTMLButtonElement>();
  const own = shelves.find((s) => s.id === "own")!, ours = catalog.fonts.filter((f) => f.own);
  for (const f of ours.slice(OWN_SHOWN)) later.add(buttons.get(f.id)!);
  own.more.dataset.count = String(ours.length);
  own.more.classList.remove("is-coming");
  const addLibrary = (fonts: readonly CatalogFont[]) => {
    for (const { id, cells, more } of shelves) {
      const own = fonts.filter((f) => sectionOf(f) === id);
      if (own.length === 0) continue;
      cells.append(...own.map(item));
      for (const f of own) later.add(buttons.get(f.id)!);
      more.dataset.count = String(cells.childElementCount);
    }
    for (const { more } of shelves) more.classList.remove("is-coming");
    mark();
    narrow();
  };
  // Opened files come first, in a section of their own that appears with the first one.
  const openedList = h("ul", {});
  const openedGroup = h("section", { class: "font-group", hidden: true, "data-section": "opened" }, title("opened", t("fonts.opened"), openedList), openedList);
  list.prepend(openedGroup);
  onOpened((font) => {
    openedList.append(item(font));
    // Opened files of one family are told apart by their file names.
    const same = openedFonts().filter((f) => f.family === font.family);
    if (same.length > 1) for (const f of same) {
      const button = buttons.get(f.id)!;
      if (!button.querySelector(".font-file")) button.append(h("span", { class: "meta font-file" }, f.local!.fileName));
    }
    mark();
    narrow();
  });

  const narrow = () => {
    const q = fold(search.value.trim()), looking = q !== "" || picked.size > 0;
    let shown = 0;
    list.classList.toggle("is-looking", looking);
    for (const group of list.children as HTMLCollectionOf<HTMLElement>) {
      const shelf = shelves.find((s) => s.el === group);
      let inGroup = 0;
      const shut = !looking && folded.has(group.dataset.section!), fold = group.querySelector<HTMLButtonElement>(".fold-button")!;
      // A search looks into every section, so none folds then.
      fold.setAttribute("aria-expanded", String(!shut));
      fold.disabled = looking;
      // "serif" or "handwriting" finds the whole section, and so does "handwritten"; three letters are still the start of a font's name.
      const ofKind = q.length > 3 && !!shelf?.names.some((n) => n.includes(q) || (q.length > 6 && n.startsWith(q.slice(0, 6))));
      for (const button of group.querySelectorAll<HTMLButtonElement>(".font-item")) {
        const match = (ofKind || button.dataset.family!.includes(q)) && [...picked].every((f) => button.dataset.filters!.split(" ").includes(f));
        // One of those waits behind its section's button, but for the one in use.
        const waits = shut || (!looking && !shelf?.open && later.has(button) && !button.hasAttribute("aria-current"));
        button.parentElement!.hidden = !match || waits;
        inGroup += Number(match && !waits);
      }
      const more = shelf?.more, all = more?.dataset.count;
      if (more && all) {
        more.hidden = looking || shut;
        more.textContent = shelf.open ? t("fonts.showFewer") : t("fonts.showAll", { n: Number(all) });
        more.setAttribute("aria-expanded", String(shelf.open));
      }
      group.querySelector("ul")!.hidden = shut;
      group.hidden = shut ? !group.querySelector("li") : inGroup === 0 && (more?.hidden ?? true);
      shown += inGroup;
    }
    empty.hidden = shown > 0 || !looking;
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
  narrow();
  store.subscribe((now, before) => { if (now.font !== before.font) { mark(); narrow(); } });
  const showWord = cellWord(store, list, () => [...openedFonts(), ...catalog.fonts, ...libraryFonts()].flatMap((font) => { const button = buttons.get(font.id); return button ? [[font, button] as const] : []; }));
  onOpened(showWord);
  // The library comes after the page's own work, and a search typed meanwhile is made again over it.
  const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 200));
  idle(() => import("../ownCells.json").then(({ default: cells }) => {
    for (const [id, [width, path]] of Object.entries(cells as unknown as Record<string, [number, string]>)) {
      const cell = coming.get(id), letters = cellLetters(width, path);
      cell?.setAttribute("viewBox", letters.getAttribute("viewBox")!);
      cell?.replaceChildren(...letters.childNodes);
    }
    coming.clear();
  }, (e: unknown) => console.warn("Fontbend couldn't load the letters of its fonts' cells:", e)));
  idle(() => loadLibrary(catalog).then((fonts) => { addLibrary(fonts); showWord(); }, (e: unknown) => console.warn("Fontbend couldn't load its library of fonts:", e)));

  // Under the list, a font of the user's own (design 19.12): the same as New font › From a file in My fonts.
  const openOwn = h("button", { class: "secondary-button open-own", type: "button", onclick: open }, h("span", { class: "icon icon-file", "aria-hidden": "true" }), t("fonts.openFile"));
  const el = h("nav", { class: "drawer", id: "drawer-fonts", role: "tabpanel", "aria-label": t("drawer.fonts") }, h("div", { class: "font-search" }, search, filters), match.button, match.box, keys, list, empty, openOwn);
  return { el, byPicture: match.start };
}
