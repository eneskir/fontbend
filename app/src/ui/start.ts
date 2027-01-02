/**
 * The start screen (design 27.12, B): what Fontbend can do, each task's word set in what it does, and under them the tools for a font file. A first visit opens on
 * it; once a task is picked or it is closed, this browser remembers, and the button at the strip's foot brings it back.
 */
import { currentLang, t, type Key, type Lang } from "../i18n";
import { h } from "./dom";

declare const __FONTS__: number;

const KEY = "fontbend.start";
/** Whether this browser has seen the start screen; a browser that keeps nothing counts as one that has not. */
export const startSeen = (): boolean => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };

type Task = "change" | "ask" | "draw" | "write" | "find" | "open";
const TASKS: readonly [Task, title: Key, note: Key][] = [
  ["change", "start.change", "start.changeNote"],
  ["ask", "start.ask", "start.askNote"],
  ["draw", "start.draw", "start.drawNote"],
  ["write", "start.write", "start.writeNote"],
  ["find", "start.find", "start.findNote"],
  ["open", "start.open", "start.openNote"],
];
/** What is done with a font file, once it is chosen. */
const TOOLS = ["check", "convert", "specimen", "css", "scripts"] as const;
export type Tool = (typeof TOOLS)[number];

/** A task's word as outlines, in thousandths of an em, and what is drawn over it (scripts/build-start.py). */
type Word = { readonly w: number; readonly d: string; readonly arms?: string; readonly off?: string; readonly on?: string; readonly frames?: string };
const words = import.meta.glob<Record<Task, Word>>("../start/*.json", { import: "default" });
/** The fonts have no letters of Chinese, Japanese or Korean, so those start screens draw the English words. */
const wordsOf = (lang: Lang) => (words[`../start/${lang}.json`] ?? words["../start/en.json"]!)();
const SVG = "http://www.w3.org/2000/svg", CAP = 700;

function drawn(word: Word): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  // As tall as a capital: what goes past it hangs over, so the words stand on their rows alike.
  svg.setAttribute("viewBox", `0 ${-CAP} ${word.w} ${CAP}`);
  svg.setAttribute("aria-hidden", "true");
  svg.style.setProperty("--w", String(word.w / 1000));
  for (const [part, d] of [["letters", word.d], ["arms", word.arms], ["off", word.off], ["on", word.on], ["frames", word.frames]] as const) {
    if (!d) continue;
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("class", part === "letters" && word.on ? "welcome-letters has-points" : `welcome-${part}`);
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/**
 * The screen and the button that brings it back. `tasks` runs the picked one, which closes the screen when it is ready and
 * hears whether the keyboard picked it; one that this browser can't do is left out. `tool` runs a tool of the row.
 * `shown` hears each time it opens or closes, so the page can put aside what it covers.
 */
export function startScreen(tasks: Readonly<Record<Task, ((keys: boolean) => void | Promise<void>) | null>>, tool: (id: Tool) => void, shown: (on: boolean) => void): {
  readonly el: HTMLElement; readonly button: HTMLElement; readonly show: () => void; readonly hide: () => void; readonly open: () => boolean;
} {
  const offered = TASKS.filter(([id]) => tasks[id]), pictures = offered.map(() => h("span", { class: "welcome-word" }));
  const rows = h("div", { class: "welcome-rows" }, ...offered.map(([id, title, note], i) =>
    h("button", { class: "welcome-row", type: "button", "data-task": id, onclick: (e: Event) => void run(id, (e as MouseEvent).detail === 0) }, pictures[i]!,
      h("span", { class: "welcome-text" }, h("span", { class: "welcome-title" }, t(title)), h("span", { class: "welcome-note" }, t(note, { n: __FONTS__ }))))));
  rows.style.setProperty("--rows", String(offered.length));
  const tools = h("div", { class: "welcome-tools", role: "group", "aria-labelledby": "welcome-tools" }, h("h3", { class: "label", id: "welcome-tools" }, t("start.tools")),
    ...TOOLS.map((id) => h("button", { class: "text-button", type: "button", onclick: () => tool(id) }, t(`start.tool.${id}`))));
  const close = h("button", { class: "icon-button", type: "button", "aria-label": t("common.close"), title: t("common.close"), onclick: () => leave() }, h("span", { class: "icon icon-close", "aria-hidden": "true" }));
  const el = h("section", { class: "welcome", id: "welcome", hidden: true, "aria-labelledby": "welcome-title" },
    h("div", { class: "welcome-head" }, h("span", { class: "welcome-name" }, "Fontbend"), close),
    h("div", { class: "welcome-sheet" }, h("h2", { class: "welcome-question", id: "welcome-title" }, t("start.question")), rows, tools),
    h("p", { class: "welcome-foot" }, t("start.drop")));
  const button = h("button", { class: "foot-button start-button", type: "button", title: t("start.title"), "aria-label": t("start.title"), "aria-expanded": "false", "aria-controls": "welcome", onclick: () => { if (on) leave(); else { show(); (rows.firstElementChild as HTMLElement).focus(); } } },
    h("span", { class: "icon icon-start", "aria-hidden": "true" }));

  let on = false, filled = false, running = false, hiddenAt = -Infinity;
  // One press, one task: pressed twice, a row would start two blank alphabets.
  const run = async (id: Task, keys: boolean) => {
    if (!on || running) return;
    running = true;
    try { await tasks[id]?.(keys); } finally { running = false; }
  };
  // The second press of a double press falls on the app under the screen that has just left; it was not meant for it.
  for (const type of ["mousedown", "click"] as const) document.addEventListener(type, (e) => {
    if (e.detail > 1 && performance.now() - hiddenAt < 600) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  const mark = () => { button.setAttribute("aria-expanded", String(on)); shown(on); };
  const fill = async () => {
    filled = true;
    const all = await wordsOf(currentLang());
    rows.style.setProperty("--widest", String(Math.max(...offered.map(([id]) => all[id].w)) / 1000));
    offered.forEach(([id], i) => pictures[i]!.replaceChildren(drawn(all[id])));
  };
  const show = () => {
    if (!filled) void fill().catch(() => { filled = false; });
    on = true;
    el.classList.remove("is-leaving");
    el.hidden = false;
    mark();
  };
  const hide = () => {
    if (!on) return;
    on = false;
    hiddenAt = performance.now();
    try { localStorage.setItem(KEY, "seen"); } catch { /* it opens again next time */ }
    // It fades, so the app under it does not jump in; without the fade it goes at once.
    el.classList.add("is-leaving");
    const gone = () => { if (!on) { el.hidden = true; el.classList.remove("is-leaving"); } };
    const fades = el.getAnimations?.() ?? [];
    if (fades.length) void Promise.allSettled(fades.map((a) => a.finished)).then(gone); else gone();
    mark();
  };
  /** Closed by hand: the keyboard goes to the button that brings it back; on a phone that stands at the page's foot, and the page stays at the sample. */
  const leave = () => { hide(); button.focus({ preventScroll: true }); };
  document.addEventListener("keydown", (e) => { if (on && e.key === "Escape" && !e.defaultPrevented && !document.querySelector(":popover-open")) { e.preventDefault(); leave(); } });
  return { el, button, show, hide, open: () => on };
}
