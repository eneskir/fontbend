/** Letters that change as they repeat (core/living), a section of the Adjust panel: by hand, or one in every few from another font. */
import type { Catalog, CatalogFont } from "../core/catalog";
import { setLiving } from "../core/editor";
import { uprightFont } from "../core/italic";
import { AMOUNT, EVERY, type Living } from "../core/living";
import { baseFont } from "../core/mixing";
import { t } from "../i18n";
import type { Store } from "../store";
import { choice } from "./choice";
import { h } from "./dom";
import { fontSteps } from "./fontSteps";
import { donorFonts, donorOptions, onLibrary } from "./library";
import { slider } from "./slider";

export function livingSection(store: Store, catalog: Catalog): HTMLElement {
  const count = h("span", { class: "count" });
  const from = h("select", { class: "input", id: "living-from", "aria-label": t("living.from"), onchange: () => put({ kind: "font", from: from.value, every: lastEvery }) }) as HTMLSelectElement;
  // Turned off and on again, a kind comes back at the values it had.
  let lastAmount: number = AMOUNT.default, lastEvery: number = EVERY.default;
  const put = (living: Living | null) => store.update((s) => setLiving(s, living, donorFonts(catalog)));
  const kinds = choice("living.title", [["off", "living.off"], ["hand", "living.hand"], ["font", "living.font"]], (id) =>
    put(id === "hand" ? { kind: id, amount: lastAmount } : id === "font" ? { kind: id, from: from.value, every: lastEvery } : null));
  const steps = fontSteps<Living>(store, (s, living) => (s.settings.living?.kind === living.kind ? setLiving(s, living, donorFonts(catalog)) : s));
  const amount = slider({ label: t("living.amount"), axis: { tag: "living-amount", ...AMOUNT, synthetic: "drawn" as const }, unit: "%", showRange: true, onInput: (v) => steps({ kind: "hand", amount: Math.round(v) }) });
  const every = slider({ label: t("living.every"), axis: { tag: "living-every", ...EVERY, synthetic: "drawn" as const }, showRange: true, onInput: (v) => steps({ kind: "font", from: from.value, every: Math.round(v) }) });
  const byHand = h("div", { class: "axis-list" }, amount.el), byFont = h("div", { class: "living-font" }, from, h("div", { class: "axis-list" }, every.el));
  const el = h("div", { class: "living" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("living.title"), count)),
    kinds.el, byHand, byFont, h("p", { class: "meta options-note" }, t("living.note")));

  let listFor: CatalogFont | null = null;
  const sync = () => {
    const { font, settings: { living } } = store.get(), base = uprightFont(baseFont(font));
    if (listFor !== base) {
      const keep = from.value;
      from.replaceChildren(...donorOptions(catalog, base));
      if (keep && keep !== base.id) from.value = keep;
      listFor = base;
    }
    kinds.set(living?.kind ?? "off");
    byHand.hidden = living?.kind !== "hand"; byFont.hidden = living?.kind !== "font";
    count.textContent = living ? t(`living.${living.kind}`) : "";
    if (living?.kind === "hand") amount.set(lastAmount = living.amount);
    if (living?.kind === "font") { from.value = living.from; every.set(lastEvery = living.every); }
  };
  sync();
  onLibrary(() => { listFor = null; sync(); });
  store.subscribe((now, before) => { if (now.font !== before.font || now.settings.living !== before.settings.living) sync(); });
  return el;
}
