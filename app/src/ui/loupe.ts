import { hasChanges } from "../core/summary";
import { featureSettings, variationSettings, type EditorState } from "../core/editor";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { typing } from "./undo";
import { drawnSettings } from "./drawn";
import { fontChars, sampleFamilies } from "./faces";

const SVG = "http://www.w3.org/2000/svg";
const FILTER = "fb-loupe-outline", SIZE = 300;
const OPEN_KEY = "fontbend.closeUp";

/** Turns filled letters into a blue line 2 px wide along their edge. A filter, not a text stroke: a variable font's strokes overlap, and a text stroke would draw every overlap inside the letter. */
function outlineFilter(): SVGSVGElement {
  const make = (name: string, attributes: Record<string, string>) => {
    const el = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  };
  const svg = make("svg", { class: "loupe-defs", "aria-hidden": "true" }) as SVGSVGElement;
  const filter = make("filter", { id: FILTER, "color-interpolation-filters": "sRGB" });
  filter.append(
    make("feMorphology", { in: "SourceAlpha", operator: "dilate", radius: "1", result: "wide" }),
    make("feMorphology", { in: "SourceAlpha", operator: "erode", radius: "1", result: "narrow" }),
    make("feComposite", { in: "wide", in2: "narrow", operator: "out", result: "edge" }),
    make("feFlood", { style: "flood-color: var(--changed)" }),
    make("feComposite", { in2: "edge", operator: "in" }),
  );
  svg.append(filter);
  return svg;
}

type Box = { readonly center: number; readonly width: number };

/**
 * Where the letters go, from each letter's box in the two fonts: every original letter is centred on yours, so one
 * letter's new width does not push the next one's outline aside. Your letters move apart where the original's stand
 * further from each other, and all shrink together to fit the room.
 */
export function layOut(made: readonly Box[], original: readonly Box[], view: number, margin = 16): { scale: number; apart: number; made: number; original: number[] } {
  const gaps = (boxes: readonly Box[]) => boxes.slice(1).map((b, i) => b.center - boxes[i]!.center);
  const wanted = gaps(original);
  const apart = Math.max(0, ...gaps(made).map((gap, i) => (wanted[i] ?? gap) - gap));
  const centers = made.map((b, i) => b.center + i * apart);
  const half = made.map((b, i) => Math.max(b.width, original[i]?.width ?? 0) / 2);
  const start = Math.min(...centers.map((c, i) => c - half[i]!)), end = Math.max(...centers.map((c, i) => c + half[i]!));
  const scale = Math.min(1, (view - 2 * margin) / (end - start));
  const left = (view - (end - start) * scale) / 2 - start * scale;
  return { scale, apart, made: left, original: centers.map((c, i) => left + (c - (original[i]?.width ?? 0) / 2) * scale) };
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
 * The close-up (design S4 V6, a window since 19.12): two letters large, filled as the font makes
 * them, with the font as it ships as a blue line over them (design 24.12). The user types the letter, or it follows the newest change. Opened by a
 * button in the top bar or the L key, it floats over the sample and can be dragged by its head; not on a phone.
 */
export function loupe(store: Store): HTMLButtonElement {
  const mine = h("p", { class: "loupe-layer is-made" }), natural = h("p", { class: "loupe-layer is-measure" });
  const original = h("div", { class: "loupe-original" });
  const view = h("div", { class: "loupe-view", "aria-hidden": "true" }, mine, natural, original);
  const letter = h("input", { class: "loupe-letter", type: "text", maxlength: "3", spellcheck: "false", autocomplete: "off",
    placeholder: t("closeUp.auto"), "aria-label": t("closeUp.letter"), title: t("closeUp.letter"), oninput: () => fill() }) as HTMLInputElement;
  const close = h("button", { class: "icon-button", type: "button", "aria-label": t("closeUp.close"), onclick: () => setOpen(false) },
    h("span", { class: "icon icon-close", "aria-hidden": "true" }));
  const head = h("div", { class: "loupe-head" }, h("span", { class: "loupe-title" }, t("closeUp.title")), letter, close);
  const win = h("div", { class: "loupe", role: "dialog", "aria-label": t("closeUp.title"), hidden: true },
    head, view, h("p", { class: "meta loupe-note" }, t("closeUp.note")), outlineFilter());

  const toggle = h("button", { class: "chip loupe-toggle", type: "button", "aria-pressed": "false", "aria-keyshortcuts": "L", title: `${t("closeUp.title")} (L)`, onclick: () => setOpen(!open) }, t("closeUp.title"));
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
      const panel = document.querySelector(".panel:not([hidden])")?.getBoundingClientRect();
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
    const letters = [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);
    view.style.fontFamily = sampleFamilies(s.font);
    mine.style.fontFamily = `var(--fx, "fb-none"), ${sampleFamilies(s.font)}`;
    mine.style.fontVariationSettings = drawnSettings(s);
    mine.style.fontFeatureSettings = featureSettings(s);
    const shipped = variationSettings(s, Object.fromEntries(s.font.axes.map((a) => [a.tag, a.default])));
    for (const el of [natural, original]) el.style.fontVariationSettings = shipped;
    mine.textContent = natural.textContent = text;
    mine.style.letterSpacing = "";
    view.style.setProperty("--loupe-size", `${SIZE}px`);
    original.replaceChildren(...letters.map((c) => h("p", { class: "loupe-layer" }, c)));
    // Unchanged, the line would only trace the letter.
    original.hidden = !hasChanges(s);
    requestAnimationFrame(() => {
      if (now !== turn) return;
      const at = layOut(boxes(mine, letters), boxes(natural, letters), view.clientWidth);
      view.style.setProperty("--loupe-size", `${SIZE * at.scale}px`);
      mine.style.letterSpacing = `${at.apart / SIZE}em`;
      mine.style.left = `${at.made}px`;
      [...original.children].forEach((el, i) => { (el as HTMLElement).style.left = `${at.original[i]}px`; });
      // The baseline stands 72 px above the box's foot, room for a descender.
      const probe = h("span", { class: "loupe-baseline" });
      mine.append(probe);
      view.style.setProperty("--loupe-top", `${view.clientHeight - 72 - probe.offsetTop}px`);
      probe.remove();
    });
  };
  // Each letter's box in a line, from the line's start.
  const boxes = (line: HTMLElement, letters: readonly string[]): Box[] => {
    const from = line.getBoundingClientRect().left, range = document.createRange();
    let end = 0;
    return letters.map((c) => {
      range.setStart(line.firstChild!, end);
      range.setEnd(line.firstChild!, end += c.length);
      const { left, width } = range.getBoundingClientRect();
      return { center: left - from + width / 2, width };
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
