/**
 * The font's name in the top bar, the one the Download window writes into the font. Pressed, it becomes a field in
 * the same place: Enter or leaving it keeps what was typed, Escape the name it had, and an empty one the suggestion.
 * A phone shows only the font's (or the given) name, as «My Roboto Flex» did not fit (design S8 V5).
 */
import { defaultFamily, FAMILY_MAX, madeNames } from "../core/download";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";

export function docName(store: Store): HTMLElement {
  const full = h("span", { class: "doc-name-full" }), short = h("span", { class: "doc-name-short", "aria-hidden": "true" });
  const button = h("button", { class: "doc-name-button", type: "button", onclick: () => edit() }, full, short);
  const field = h("input", { class: "doc-name-field", type: "text", hidden: true, maxlength: FAMILY_MAX, autocomplete: "off", spellcheck: "false", "aria-label": t("download.fontName") });
  const el = h("h1", { class: "doc-name" }, button, field);
  const show = () => {
    const s = store.get(), family = madeNames(s.font, s.name ?? "", s.font.axes, s.settings.axes).family;
    full.textContent = family;
    short.textContent = s.name?.trim() ? family : s.font.family;
    button.title = t("name.rename", { name: family });
  };
  let was = "";
  const edit = () => {
    field.value = was = full.textContent ?? "";
    el.classList.add("is-editing");
    field.hidden = false;
    field.focus();
    field.select();
  };
  const leave = (keep: boolean, back: boolean) => {
    if (field.hidden) return;
    const typed = field.value.trim().replace(/\s+/g, " ");
    // Hidden first: the focus going back to the button leaves the field too.
    field.hidden = true;
    el.classList.remove("is-editing");
    if (back) button.focus();
    if (keep && typed !== was) store.update((s) => ({ ...s, name: typed && typed !== defaultFamily(s.font) ? typed : null }));
    show();
  };
  // The hidden words under the field keep the tab as wide as what is typed.
  field.addEventListener("input", () => { full.textContent = field.value || " "; });
  field.addEventListener("keydown", (e) => {
    if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
    e.preventDefault();
    e.stopPropagation();
    leave(e.key === "Enter", true);
  });
  field.addEventListener("blur", () => leave(true, false));
  show();
  store.subscribe((now, before) => { if (field.hidden && (now.font !== before.font || now.name !== before.name)) show(); });
  return el;
}
