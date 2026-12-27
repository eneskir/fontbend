/** Alphabets the font lacks (core/scripts), a section of the Adjust panel: each on or off, and the font its letters come from. */
import { BLANK_SHA256 } from "../core/blank";
import type { CatalogFont } from "../core/catalog";
import { setScript } from "../core/editor";
import { uprightFont } from "../core/italic";
import { baseFont } from "../core/mixing";
import type { SampleId } from "../core/samples";
import { SCRIPT_IDS, scriptDonors, scriptOffers, type Script } from "../core/scripts";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { drawnSettings } from "./drawn";
import { fontBytes, sampleFamilies } from "./faces";
import { once } from "./jobs";

const offered = new Map<string, Promise<ReturnType<typeof scriptOffers>>>();
const offersOf = (font: CatalogFont) => once(offered, font.id, () => fontBytes(font.files.upright).then(scriptOffers));
/** Words with letters that come from the other font, and the sample that shows more of them. */
const WORDS: Readonly<Record<Script, { readonly lang: string; readonly line: string; readonly sample: SampleId }>> = {
  cyrillic: { lang: "ru", line: "Жизнь Любовь Яблоки", sample: "russian" }, greek: { lang: "el", line: "Θάλασσα Ψυχή Ξένος", sample: "greek" },
};

/** Why the section has no alphabet to add to the font: it writes them all, or it has no Latin letters to fit them to; null where it has one. */
export const noScripts = async (font: CatalogFont): Promise<"has" | "needsLatin" | null> => {
  const base = uprightFont(baseFont(font)), offer = base.local?.sha256 === BLANK_SHA256 ? null : await offersOf(base).catch(() => null);
  return !offer?.fits ? "needsLatin" : offer.lacks.length ? null : "has";
};

export function scriptsSection(store: Store, catalog: readonly CatalogFont[]): HTMLElement {
  const count = h("span", { class: "count" });
  // The font picked for an alphabet, kept while the alphabet is off.
  const rows = SCRIPT_IDS.map((id) => {
    const on = h("input", { type: "checkbox", class: "check", onchange: () => put(on.checked) }) as HTMLInputElement;
    const from = h("select", { class: "input", id: `scripts-${id}`, onchange: () => put(true) }) as HTMLSelectElement;
    const put = (use: boolean) => store.update((s) => setScript(s, id, use ? from.value : null, catalog));
    const line = h("p", { class: "scripts-look", lang: WORDS[id].lang }, WORDS[id].line);
    const show = h("button", { class: "text-button", type: "button", onclick: () => store.update((s) => ({ ...s, sample: WORDS[id].sample, text: null })) }, t("scripts.show"));
    const more = h("div", { class: "scripts-more" }, line, h("label", { class: "scripts-from", for: from.id }, h("span", { class: "meta" }, t("scripts.from")), from), show);
    return { id, on, from, line, more, el: h("div", { class: "scripts-row" }, h("label", { class: "coding-all" }, on, t(`scripts.${id}`)), more) };
  });
  const el = h("div", { class: "scripts", hidden: true },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("scripts.title"), count)),
    ...rows.map((r) => r.el), h("p", { class: "meta options-note" }, t("scripts.note")));

  let shownFor: CatalogFont | null = null;
  const sync = () => {
    const state = store.get(), { scripts } = state.settings, base = uprightFont(baseFont(state.font));
    if (shownFor !== base) {
      shownFor = base;
      el.hidden = true;
      if (base.local?.sha256 !== BLANK_SHA256) void offersOf(base).catch(() => null).then((offers) => {
        if (shownFor !== base || !offers) return;
        for (const { id, from, el: row } of rows) {
          row.hidden = !offers.lacks.includes(id);
          from.replaceChildren(...scriptDonors(base, id, catalog, offers.serif).map((f) => h("option", { value: f.id }, f.family)));
        }
        el.hidden = !offers.lacks.length;
        sync();
      });
    }
    const family = sampleFamilies(state), axes = drawnSettings(state);
    for (const { id, on, from, line, more } of rows) {
      on.checked = !!scripts[id];
      more.hidden = !scripts[id];
      if (scripts[id]) from.value = scripts[id];
      line.style.fontFamily = family; line.style.fontVariationSettings = axes;
    }
    const n = Object.keys(scripts).length;
    count.textContent = n ? String(n) : "";
  };
  sync();
  store.subscribe((now, before) => { if (now.font !== before.font || now.settings !== before.settings) sync(); });
  return el;
}
