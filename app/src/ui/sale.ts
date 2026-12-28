import type { Catalog, CatalogFont } from "../core/catalog";
import { saleOf } from "../core/download";
import { sellable } from "../core/twins";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { cellLetters } from "./fontList";

/** The outline of an own font's "Ag": the first of them have it in the list, the rest in a file of their own. */
const cellOf = async (font: CatalogFont): Promise<SVGElement> => {
  if (font.cell) return cellLetters(font.cell.width, font.cell.path);
  const [width, path] = ((await import("../ownCells.json")).default as unknown as Record<string, [number, string]>)[font.id]!;
  return cellLetters(width, path);
};

const kindOf = (font: CatalogFont) => { const sale = saleOf(font); return sale.may ? "yes" : sale.why === "ofl" ? "no" : "ask"; };

/** The same in a few words beside the status line, from the moment a font is chosen; it opens Download, which says why. */
export function saleSign(store: Store, open: () => void): HTMLElement {
  const word = h("span", {}), el = h("button", { class: "sale-sign", type: "button", onclick: open }, h("span", { class: "icon icon-money", "aria-hidden": "true" }), word);
  const show = () => { const kind = kindOf(store.get().font); el.dataset.sale = kind; word.textContent = t(kind === "ask" ? "sale.askShort" : `sale.${kind}`); };
  show();
  store.subscribe((now, before) => { if (now.font !== before.font) show(); });
  return el;
}

/** Whether the made font may be sold, said over the Download button; if not, why, and a font like it that may. */
export function saleRow(store: Store, catalog: Catalog, moved: () => void): HTMLElement {
  const icon = h("span", { class: "icon icon-money", "aria-hidden": "true" }), title = h("p", { class: "label" }), why = h("p", { class: "meta" });
  const sample = h("span", { class: "sale-sample", "aria-hidden": "true" }), name = h("span", { class: "label" }), note = h("span", { class: "meta" });
  const change = h("button", { class: "sale-change", type: "button", hidden: true, onclick: () => {
    store.update((s) => sellable(s, catalog.fonts)?.state ?? s);
    moved();
  } }, sample, h("span", { class: "sale-words" }, name, note));
  const el = h("div", { class: "sale" }, icon, h("div", { class: "sale-words" }, title, why), change);
  let shown = "";
  const show = () => {
    const s = store.get(), sale = saleOf(s.font), other = sellable(s, catalog.fonts);
    const kind = kindOf(s.font);
    el.dataset.sale = kind;
    title.textContent = t(`sale.${kind}`);
    why.textContent = sale.may ? "" : sale.why === "ofl" ? t("sale.ofl", { families: sale.families.join(", ") }) : t(`sale.${sale.why}`);
    why.hidden = sale.may;
    change.hidden = !other;
    if (!other) return;
    name.textContent = t(other.letters ? "sale.letters" : "sale.switch", { family: other.font.family });
    note.textContent = t(other.partly ? (other.loses ? "sale.similarLess" : "sale.similarPartly") : other.loses ? "sale.similarDrawn" : "sale.similar");
    if (shown === other.font.id) return;
    const id = shown = other.font.id;
    sample.replaceChildren();
    cellOf(other.font).then((svg) => { if (shown === id) sample.replaceChildren(svg); }, () => {});
  };
  show();
  store.subscribe((now, before) => { if (now.font !== before.font || now.settings !== before.settings) show(); });
  return el;
}
