/** A button and the menu it opens beside it: Help, Theme and language at the foot of the drawer, New font in My fonts. */
import { h } from "./dom";

export function menuButton(id: string, label: string, buttonContent: readonly (Node | string)[], content: readonly Node[], buttonClass = "foot-button"): HTMLElement {
  const menu = h("div", { class: "menu", id, popover: "auto", role: "dialog", "aria-label": label }, ...content);
  // A button of the strip shows its icon alone, so its name is in the tip.
  const button = h("button", { class: buttonClass, type: "button", ...(buttonClass === "foot-button" && { title: label }), popovertarget: id, "aria-haspopup": "dialog", "aria-expanded": "false" }, ...buttonContent);
  // The menu opens above the button, its left edge on the button's, moved left where that would cross the
  // screen's right edge. On a phone the foot sits mid-screen and a long menu (eight languages) ran off the
  // top, out of reach: it opens on the side with more room and scrolls inside it.
  menu.addEventListener("beforetoggle", (e) => {
    if ((e as ToggleEvent).newState !== "open") return;
    const r = button.getBoundingClientRect();
    const gap = 4, edge = 8;
    const above = r.top - gap - edge, below = window.innerHeight - r.bottom - gap - edge;
    const up = above >= below;
    // 0 for a menu as wide as its words, which are known once it shows; such a one is narrow.
    const width = parseFloat(getComputedStyle(menu).width) || 0;
    // The lines' names are right under their button, so that menu opens beside it.
    const left = id === "lines-menu" && r.left >= width + edge + gap ? r.left - width - gap : r.left;
    menu.style.left = `${Math.max(edge, Math.min(left, document.documentElement.clientWidth - width - edge))}px`;
    menu.style.top = up ? "auto" : `${r.bottom + gap}px`;
    menu.style.bottom = up ? `${window.innerHeight - r.top + gap}px` : "auto";
    menu.style.maxHeight = `${Math.max(0, up ? above : below)}px`;
  });
  menu.addEventListener("toggle", (e) => {
    const open = (e as ToggleEvent).newState === "open";
    button.setAttribute("aria-expanded", String(open));
    // The keyboard starts on the choice made, so the arrow keys work from the first press.
    if (open) (menu.querySelector<HTMLElement>("input:checked") ?? menu.querySelector<HTMLElement>("input, button, a"))?.focus({ preventScroll: true });
  });
  // Going on with Tab leaves the menu, so it doesn't stay open over what has the keyboard then.
  const group = h("div", { class: "foot-item" }, button, menu);
  group.addEventListener("focusout", (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && !group.contains(to) && menu.matches(":popover-open")) menu.hidePopover();
  });
  return group;
}
