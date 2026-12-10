import { resetAxes } from "../core/editor";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { drawnSettings } from "./drawn";

// The status line says what is on show while a compare button is held; there are two buttons (toolbar, phone tab row).
const holdListeners = new Set<(on: boolean) => void>();
export function onCompare(listener: (on: boolean) => void): void { holdListeners.add(listener); }
export const comparing = (): boolean => document.documentElement.hasAttribute("data-original");

// Held once, the button is known: its hint gives the status line back to the measured labels, for good.
const LEARNED_KEY = "fontbend.compareLearned";
let learned = (() => { try { return localStorage.getItem(LEARNED_KEY) === "1"; } catch { return false; } })();
export const compareLearned = (): boolean => learned;

/** Shows or stops showing the sample at the font's original values, in the same font file (styles.css). */
function show(store: Store, on: boolean): void {
  const root = document.documentElement;
  if (on === comparing()) return;
  if (on) root.style.setProperty("--original", drawnSettings(resetAxes(store.get())));
  root.toggleAttribute("data-original", on);
  if (on && !learned) {
    learned = true;
    try { localStorage.setItem(LEARNED_KEY, "1"); } catch { /* the hint comes back on the next visit */ }
  }
  for (const listener of holdListeners) listener(on);
}

/**
 * «Compare with original»: held down by pointer or key, the whole sample shows the font as it was designed, so a
 * small change such as rounded corners shows as it comes and goes. Off while no slider has moved.
 */
export function compareButton(store: Store): HTMLButtonElement {
  const label = t("preview.compare");
  const button = h("button", { class: "text-button compare-button", type: "button", "aria-label": label, title: label, "aria-pressed": "false" });
  const hold = (on: boolean) => {
    if (on && button.disabled) return;
    show(store, on);
    button.setAttribute("aria-pressed", String(on));
  };
  button.addEventListener("pointerdown", (e) => { button.setPointerCapture(e.pointerId); hold(true); });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) button.addEventListener(end, () => hold(false));
  button.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); hold(true); } });
  button.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") hold(false); });
  // A long press on a phone would open the menu for the button.
  button.addEventListener("contextmenu", (e) => e.preventDefault());
  const fill = () => {
    button.disabled = Object.keys(store.get().settings.axes).length === 0;
    if (button.disabled && button.getAttribute("aria-pressed") === "true") hold(false);
  };
  fill();
  store.subscribe((now, before) => {
    if (now.font !== before.font && button.getAttribute("aria-pressed") === "true") hold(false);
    if (now.settings !== before.settings) fill();
  });
  return button;
}
