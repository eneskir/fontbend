import { t, type Key } from "../i18n";
import { h } from "./dom";

/** A row of buttons of which one is on: each pick's id and its name. */
export function choice(label: Key, picks: readonly (readonly [string, Key])[], pick: (id: string) => void): { el: HTMLElement; set: (on: string | null) => void } {
  const buttons = picks.map(([id, key]) => h("button", { class: "choice-button", type: "button", "aria-pressed": "false", onclick: () => pick(id) }, t(key)));
  return { el: h("div", { class: "choice", role: "group", "aria-label": t(label) }, ...buttons), set: (on) => buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(picks[i]![0] === on))) };
}
