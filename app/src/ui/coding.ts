/** What a font for code needs (core/coding), a section of the Adjust panel: signs that join, a zero told from an O, and the lines and marks of a terminal. */
import type { CatalogFont } from "../core/catalog";
import { codingOffers, type Coding, type Zero } from "../core/coding";
import { setCoding } from "../core/editor";
import { uprightFont } from "../core/italic";
import { baseFont, withOwn } from "../core/mixing";
import { SIGN_GROUPS, SIGNS } from "../core/signs";
import { t } from "../i18n";
import type { Store } from "../store";
import { choice } from "./choice";
import { h } from "./dom";
import { drawnSettings } from "./drawn";
import { fontBytes, sampleFamilies } from "./faces";
import { once } from "./jobs";

const offered = new Map<string, Promise<ReturnType<typeof codingOffers>>>();
const offersOf = (font: CatalogFont) => once(offered, font.id, () => fontBytes(font.files.upright).then(codingOffers));
const NOTHING: Coding = { signs: null, zero: null, terminal: false };
const ALL = SIGNS.map((s) => s.text);

export function codingSection(store: Store): HTMLElement {
  const count = h("span", { class: "count" });
  const put = (change: (now: Coding) => Partial<Coding>) => store.update((s) => { const now = s.settings.coding ?? NOTHING; return setCoding(s, { ...now, ...change(now) }); });
  // Turned off and on again, the signs come back as they were picked.
  let last: readonly string[] = ALL;
  const joins = choice("coding.signs", [["own", "coding.own"], ["picked", "coding.picked"]], (id) => put(() => ({ signs: id === "picked" ? last : null })));
  /** The picked signs with some added or taken out, in the order of core/signs. */
  const turn = (texts: readonly string[], on: boolean) => put(({ signs }) => ({ signs: ALL.filter((x) => (texts.includes(x) ? on : !!signs?.includes(x))) }));
  const groups = SIGN_GROUPS.map((id) => {
    const texts = SIGNS.filter((s) => s.group === id).map((s) => s.text);
    const all = h("input", { type: "checkbox", class: "check", onchange: () => turn(texts, all.checked) }) as HTMLInputElement;
    const chips = texts.map((text) => h("button", { class: "chip", type: "button", "aria-pressed": "false", onclick: () => turn([text], !store.get().settings.coding?.signs?.includes(text)) }, text));
    return { texts, all, chips, el: h("div", { class: "coding-group" }, h("label", { class: "coding-all" }, all, t(`coding.group.${id}`)), h("div", { class: "chips" }, ...chips)) };
  });
  const picked = h("div", {}, ...groups.map((g) => g.el));
  const zeros = choice("coding.zero", [["own", "coding.own"], ["slash", "coding.slash"], ["dot", "coding.dot"]], (id) => put(() => ({ zero: id === "own" ? null : id as Zero })));
  const zero = h("div", { class: "coding-row" }, h("p", { class: "meta" }, t("coding.zero")), zeros.el);
  const terminal = h("input", { type: "checkbox", class: "check", onchange: () => put(() => ({ terminal: terminal.checked })) }) as HTMLInputElement, much = h("span", { class: "meta" });
  const look = h("p", { class: "coding-look", "aria-hidden": "true" }, "┌─┬─╮ ▁▃▅█ ░▒▓ ❯");
  const marks = h("label", { class: "coding-row coding-all" }, terminal, h("span", {}, t("coding.terminal"), much));
  const el = h("div", { class: "coding", hidden: true },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("coding.title"), count)),
    joins.el, picked, zero, marks, look, h("p", { class: "meta options-note" }, t("coding.note")));

  let shownFor: CatalogFont | null = null;
  const sync = () => {
    const state = store.get(), { coding } = state.settings, signs = coding?.signs ?? null, plain = uprightFont(baseFont(state.font)), base = state.settings.oneWidth ? withOwn(plain, { oneWidth: true }) : plain;
    if (shownFor !== base) {
      shownFor = base;
      el.hidden = true;
      void offersOf(base).catch(() => null).then((offers) => {
        if (shownFor !== base || !offers) return;
        zero.hidden = !offers.zero; marks.hidden = !offers.lacks;
        much.textContent = t("coding.marks", { n: String(offers.lacks) });
        el.hidden = false;
      });
    }
    if (signs) last = signs.length ? signs : ALL;
    joins.set(signs ? "picked" : "own"); zeros.set(coding?.zero ?? "own");
    picked.hidden = !signs; terminal.checked = !!coding?.terminal; look.hidden = !terminal.checked;
    count.textContent = signs?.length ? String(signs.length) : "";
    // Each chip shows its sign as the made font sets it: joined while it is on.
    const family = sampleFamilies(state.font), axes = drawnSettings(state);
    look.style.fontFamily = family; look.style.fontVariationSettings = axes;
    for (const { texts, all, chips } of groups) {
      const on = texts.filter((x) => signs?.includes(x)).length;
      all.checked = on === texts.length; all.indeterminate = on > 0 && on < texts.length;
      chips.forEach((chip, i) => { chip.setAttribute("aria-pressed", String(!!signs?.includes(texts[i]!))); chip.style.fontFamily = family; chip.style.fontVariationSettings = axes; });
    }
  };
  sync();
  store.subscribe((now, before) => { if (now.font !== before.font || now.settings !== before.settings) sync(); });
  return el;
}
