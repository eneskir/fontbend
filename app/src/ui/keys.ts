/** What a keyboard user needs to get around: a link past the font list, and a mark that tells the page keys are in use. */
import { t } from "../i18n";
import { h } from "./dom";

const MOVING = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

/**
 * Marks the page while the keys that move the focus are in use, until the next click or touch: the lines
 * that say what the arrow keys do show only then (styles.css, [data-input="keys"]).
 */
export function watchKeys(): void {
  const root = document.documentElement;
  document.addEventListener("keydown", (e) => { if (MOVING.has(e.key)) root.dataset.input = "keys"; }, true);
  document.addEventListener("pointerdown", () => { delete root.dataset.input; }, true);
}

/** The page's first Tab stop, out of sight until it has the focus: it takes the focus to the sliders. */
export function skipLink(focusSliders: () => void): HTMLElement {
  return h("a", { class: "skip-link", href: "#adjust-title", onclick: (e) => { e.preventDefault(); focusSliders(); } }, t("skip.sliders"));
}
