/**
 * Explore: nine surprises side by side (core/surprise), each a line of the sample in its own values; a
 * click takes one, and Undo takes it back. The sliders Surprise keeps stay as they are, and so do Serifs
 * and Softness, whose drawing takes a while to arrive.
 */
import type { EditorState } from "../core/editor";
import { featureSettings } from "../core/editor";
import { surprise } from "../core/surprise";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { drawnSettings } from "./drawn";
import { sampleFamilies } from "./faces";
import { menuButton } from "./menu";

const COUNT = 9;

/** `kept`: the tags Surprise leaves where they are; `sample`: the element whose font and words the tiles show. */
export function exploreMenu(store: Store, kept: () => ReadonlySet<string>, sample: () => HTMLElement | null): HTMLElement {
  const grid = h("div", { class: "explore-grid" });
  let picks: EditorState[] = [];
  const fill = () => {
    const s = store.get(), line = sample();
    const fixed = new Set([...kept(), ...s.font.axes.filter((a) => a.synthetic === "drawn").map((a) => a.tag)]);
    const words = [...(line?.textContent?.trim() || "Hamburgefonstiv")].slice(0, 14).join("");
    picks = Array.from({ length: COUNT }, () => surprise(s, Math.random, fixed));
    grid.replaceChildren(...picks.map((p, i) => h("button", {
      class: "explore-tile", type: "button", "aria-label": t("explore.pick", { n: i + 1 }),
      style: `font-family: ${sampleFamilies(s.font).replaceAll('"', "'")}; font-variation-settings: ${drawnSettings(p)}; font-feature-settings: ${featureSettings(p) || "normal"}`,
      onclick: (e: Event) => { (e.currentTarget as HTMLElement).closest<HTMLElement>("[popover]")?.hidePopover(); store.update(() => p); },
    }, words)));
  };
  const again = h("button", { class: "text-button", type: "button", onclick: fill }, t("explore.again"));
  const menu = menuButton("explore-menu", t("adjust.explore"), [t("adjust.explore")],
    [h("p", { class: "meta menu-note" }, t("explore.note")), grid, again], "text-button");
  menu.querySelector(".menu")!.classList.add("explore");
  menu.querySelector(".menu")!.addEventListener("beforetoggle", (e) => { if ((e as ToggleEvent).newState === "open") fill(); });
  return menu;
}
