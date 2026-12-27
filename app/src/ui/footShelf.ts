import { t } from "../i18n";
import { h } from "./dom";

const FOLD_KEY = "fontbend.drawerFoot";

/** The buttons under the drawer's list, with an arrow over them that slides them away and back; as it was left on the last visit. `unfold` brings them back. */
export function footShelf(...buttons: Node[]): { readonly el: HTMLElement; readonly unfold: () => void } {
  let folded = (() => { try { return localStorage.getItem(FOLD_KEY) === "off"; } catch { return false; } })();
  const slide = h("div", { class: "foot-slide" }, h("div", { class: "foot-buttons" }, ...buttons));
  const grip = h("button", { class: "foot-grip", type: "button", onclick: () => {
    folded = !folded;
    try { localStorage.setItem(FOLD_KEY, folded ? "off" : "on"); } catch { /* kept until the page closes */ }
    show();
  } });
  const el = h("div", { class: "foot-shelf" }, grip, slide);
  const show = () => {
    const label = t(folded ? "drawer.buttonsShow" : "drawer.buttonsHide");
    el.classList.toggle("is-folded", folded);
    slide.inert = folded;
    grip.title = label;
    grip.setAttribute("aria-label", label);
  };
  show();
  return { el, unfold: () => { if (folded) grip.click(); } };
}
