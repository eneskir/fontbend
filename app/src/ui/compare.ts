import { t, type Key } from "../i18n";
import { h } from "./dom";
import { menuButton } from "./menu";

/** How the font as it was stands against the user's: in a column of its own, as a line over their letters, or in their place. */
export const COMPARE = ["off", "beside", "ghost", "original"] as const;
export type Compare = (typeof COMPARE)[number];

/** A top bar button that opens a list, in the look of the Sample and Size fields. `icon`: what a short bar keeps of it (ui/appBar.ts). */
export function fieldMenu(id: string, label: Key, icon: string, content: readonly Node[]): { readonly el: HTMLElement; readonly button: HTMLButtonElement; readonly menu: HTMLElement } {
  const el = menuButton(id, t(label), [h("span", { class: `icon icon-${icon}`, "aria-hidden": "true" }), h("span", { class: "view-word" }, t(label))], content, "field-group field-menu");
  const [button, menu] = el.children as unknown as [HTMLButtonElement, HTMLElement];
  button.title = t(label);
  return { el, button, menu };
}

/** The Compare list; `show` ticks a row without picking it. */
export function compareMenu(pick: (to: Compare) => void): { readonly el: HTMLElement; readonly show: (now: Compare) => void } {
  const inputs = COMPARE.map((value) => h("input", { type: "radio", name: "compare", value, onchange: () => pick(value) }) as HTMLInputElement);
  const { el, button, menu } = fieldMenu("compare-menu", "preview.compareView", "compare", [
    h("fieldset", { class: "menu-options" }, h("legend", { class: "meta" }, t("preview.compare")),
      ...COMPARE.map((value, i) => h("label", { class: "menu-option" }, inputs[i]!, t(`compare.${value}`))))]);
  // A pointer's pick shows what it did at once; the arrow keys go through the rows with the list open.
  menu.addEventListener("click", (e) => { if (e.detail > 0 && (e.target as Element).closest(".menu-option")) menu.hidePopover(); });
  const show = (now: Compare) => {
    for (const input of inputs) input.checked = input.value === now;
    button.classList.toggle("is-on", now !== "off");
  };
  show("off");
  return { el, show };
}
