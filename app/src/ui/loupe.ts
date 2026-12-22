import { featureSettings, variationSettings, type EditorState } from "../core/editor";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { typing } from "./undo";
import { drawnSettings } from "./drawn";
import { fontChars, sampleFamilies } from "./faces";

const SVG = "http://www.w3.org/2000/svg";
const FILTER = "fb-loupe-changed";
const OPEN_KEY = "fontbend.closeUp";

/**
 * Turns the difference of two white layers on black into blue where they differ and clear elsewhere:
 * luminance becomes alpha, a faint difference (the edge of a letter moved by a fraction of a pixel) drops
 * out, then the blue fills only that alpha.
 */
function changedFilter(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "loupe-defs");
  svg.setAttribute("aria-hidden", "true");
  const filter = document.createElementNS(SVG, "filter");
  filter.id = FILTER;
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const toAlpha = document.createElementNS(SVG, "feColorMatrix");
  toAlpha.setAttribute("type", "luminanceToAlpha");
  const firm = document.createElementNS(SVG, "feComponentTransfer");
  const ramp = document.createElementNS(SVG, "feFuncA");
  ramp.setAttribute("type", "linear");
  ramp.setAttribute("slope", "4");
  ramp.setAttribute("intercept", "-2");
  firm.append(ramp);
  firm.setAttribute("result", "where");
  const blue = document.createElementNS(SVG, "feFlood");
  blue.setAttribute("style", "flood-color: var(--changed)");
  const only = document.createElementNS(SVG, "feComposite");
  only.setAttribute("in2", "where");
  only.setAttribute("operator", "in");
  filter.append(toAlpha, firm, blue, only);
  svg.append(filter);
  return svg;
}

/**
 * The letters that show each axis best, first choice first: Softness rounds corners (E), the dot axes move the
 * dots of ö and i, Serifs grow at the feet of n. An axis not listed shows on a.
 */
const SHOWS: Readonly<Record<string, string>> = {
  SERF: "nH", SOFT: "EkH", DOTP: "öi", DOTG: "öi", DOTZ: "öi", DOTS: "öi",
  wght: "a", wdth: "o", opsz: "a", slnt: "n", ital: "a", GRAD: "a", XOPQ: "H", YOPQ: "e", XTRA: "o",
  YTUC: "H", YTLC: "x", YTAS: "h", YTDE: "p", YTFI: "4", CASL: "a", MONO: "m", CRSV: "a",
};

/** The axes whose values differ between two states of one font, a slider set back to its start included. */
export function movedAxes(before: EditorState, now: EditorState): string[] {
  const tags = new Set([...Object.keys(before.settings.axes), ...Object.keys(now.settings.axes)]);
  return [...tags].filter((tag) => now.settings.axes[tag] !== before.settings.axes[tag]);
}

/**
 * Two letters the font draws that show the newest changes best: the newest change's first choice, then the next
 * letter in line, so one letter's blind spot is the other's view (design 20.12).
 */
export function letterFor(axes: readonly string[], draws: (char: string) => boolean): string {
  const picked: string[] = [];
  for (const c of [...axes.flatMap((tag) => [...(SHOWS[tag] ?? "a")]), ..."aHno"]) {
    if (!picked.includes(c) && draws(c)) picked.push(c);
    if (picked.length === 2) break;
  }
  return picked.join("") || "a";
}

/**
 * The close-up (design S4 V6, a window since 19.12): one letter large, the font as made over the font as it
 * ships, blue where the two differ. The user types the letter, or it follows the newest change. Opened by a
 * button in the top bar or the L key, it floats over the sample and can be dragged by its head; not on a phone.
 */
export function loupe(store: Store): HTMLButtonElement {
  const layer = (cls: string) => h("p", { class: `loupe-layer ${cls}` });
  const mine = layer("is-made"), original = layer("is-original"), mineMask = layer("is-made"), originalMask = layer("is-original");
  const layers = [mine, original, mineMask, originalMask];
  const view = h("div", { class: "loupe-view", "aria-hidden": "true" }, mine, original, h("div", { class: "loupe-diff" }, mineMask, originalMask));
  const letter = h("input", { class: "loupe-letter", type: "text", maxlength: "3", spellcheck: "false", autocomplete: "off",
    placeholder: t("closeUp.auto"), "aria-label": t("closeUp.letter"), title: t("closeUp.letter"), oninput: () => fill() }) as HTMLInputElement;
  const close = h("button", { class: "icon-button", type: "button", "aria-label": t("closeUp.close"), onclick: () => setOpen(false) },
    h("span", { class: "icon icon-close", "aria-hidden": "true" }));
  const head = h("div", { class: "loupe-head" }, h("span", { class: "loupe-title" }, t("closeUp.title")), letter, close);
  const win = h("div", { class: "loupe", role: "dialog", "aria-label": t("closeUp.title"), hidden: true },
    head, view, h("p", { class: "meta loupe-note" }, t("closeUp.note")), changedFilter());

  const toggle = h("button", { class: "text-button loupe-toggle", type: "button", "aria-pressed": "false", "aria-keyshortcuts": "L", title: `${t("closeUp.title")} (L)`, onclick: () => setOpen(!open) },
    h("span", { class: "icon icon-loupe", "aria-hidden": "true" }), h("span", { class: "bar-word" }, t("closeUp.title")));
  document.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() !== "l" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(document.activeElement) || !toggle.offsetParent) return;
    e.preventDefault();
    setOpen(!open);
  });

  let open = false;
  const setOpen = (on: boolean) => {
    open = on;
    toggle.setAttribute("aria-pressed", String(on));
    win.hidden = !on;
    try { localStorage.setItem(OPEN_KEY, on ? "1" : "0"); } catch { /* private mode: the choice lasts this visit */ }
    if (!on) return;
    if (!win.isConnected) document.body.append(win);
    // Until dragged, at the foot of the sample beside the panel it was opened from.
    if (!win.style.left) {
      const panel = document.querySelector(".panel")?.getBoundingClientRect();
      if (panel) win.style.right = `${Math.max(16, innerWidth - panel.left + 16)}px`;
    }
    fill();
  };

  // Dragged by its head, kept inside the window.
  head.addEventListener("pointerdown", (e) => {
    if (e.target !== head && !(e.target as HTMLElement).classList.contains("loupe-title")) return;
    const r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      win.style.left = `${Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx))}px`;
      win.style.top = `${Math.max(0, Math.min(innerHeight - r.height, m.clientY - dy))}px`;
      win.style.right = win.style.bottom = "auto";
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("lostpointercapture", () => head.removeEventListener("pointermove", move), { once: true });
  });

  let chars: Set<number> | null = null, auto = "a", turn = 0;
  const fill = () => {
    if (!open) return;
    const s = store.get(), now = ++turn;
    const text = letter.value.trim() || auto;
    // The field shows the letters on view, so it reads as the place to type others.
    letter.placeholder = auto;
    view.style.fontFamily = sampleFamilies(s.font);
    view.style.fontFeatureSettings = featureSettings(s);
    for (const l of [mine, mineMask]) { l.style.fontFamily = `var(--fx, "fb-none"), ${sampleFamilies(s.font)}`; l.style.fontVariationSettings = drawnSettings(s); }
    const shipped = variationSettings(s, Object.fromEntries(s.font.axes.map((a) => [a.tag, a.default])));
    for (const l of [original, originalMask]) { l.style.fontVariationSettings = shipped; l.style.fontFeatureSettings = "normal"; }
    for (const l of layers) { l.textContent = text; l.style.fontSize = ""; }
    // The letters as large as the box holds them, the baseline 72 px above its foot, room for a descender.
    requestAnimationFrame(() => {
      if (now !== turn) return;
      const room = view.clientWidth - 32, wide = Math.max(mine.offsetWidth, original.offsetWidth);
      if (wide > room) {
        const size = `${Math.floor(parseFloat(getComputedStyle(mine).fontSize) * room / wide)}px`;
        for (const l of layers) l.style.fontSize = size;
      }
      // Centred across the box, so two narrow letters do not hug its left side.
      const left = `${Math.max(16, (view.clientWidth - Math.max(mine.offsetWidth, original.offsetWidth)) / 2)}px`;
      for (const l of layers) l.style.left = left;
      const probe = h("span", { class: "loupe-baseline" });
      mine.append(probe);
      view.style.setProperty("--loupe-top", `${view.clientHeight - 72 - probe.offsetTop}px`);
      probe.remove();
    });
  };
  // The axes in the order they were last moved. A change that moves no axis (a drawn axis arriving, a letter
  // option) keeps the letters on view: they used to fall back to the first axis set and jump between letters.
  let order: string[] = [];
  const pick = (before: EditorState | null) => {
    const s = store.get();
    if (!before || before.font !== s.font) order = Object.keys(s.settings.axes);
    else {
      const moved = movedAxes(before, s);
      if (moved.length === 0) return;
      order = [...moved, ...order.filter((tag) => !moved.includes(tag))];
    }
    auto = letterFor(order, (c) => chars === null || chars.has(c.codePointAt(0)!));
  };
  const learn = () => {
    const font = store.get().font;
    chars = null;
    fontChars(font).then((c) => { if (store.get().font === font) { chars = c; auto = letterFor(order, (x) => c.has(x.codePointAt(0)!)); fill(); } }, () => { /* every letter is tried */ });
  };
  // Like the sample's smaller lines, the close-up catches up once a slider rests.
  let rest = 0;
  store.subscribe((now, before) => {
    if (now.font !== before.font) learn();
    if (now.font === before.font && now.settings === before.settings) return;
    pick(before);
    clearTimeout(rest);
    rest = window.setTimeout(fill, 150);
  });
  learn();
  pick(null);
  let saved: string | null = null;
  try { saved = localStorage.getItem(OPEN_KEY); } catch { /* no storage: closed */ }
  if (saved === "1") queueMicrotask(() => setOpen(true));
  return toggle;
}
