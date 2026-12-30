import { hasChanges } from "../core/summary";
import { featureSettings, variationSettings, type EditorState } from "../core/editor";
import { t, type Key } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { typing } from "./undo";
import { drawnSettings } from "./drawn";
import { fontChars, sampleFamilies } from "./faces";

const SVG = "http://www.w3.org/2000/svg";
/** The letters' size and the room under their baseline, as shares of the view's height. */
const SIZE = 0.94, FOOT = 0.225;
const MOST = 12;
const LEAST = { width: 320, height: 240 } as const;
const OPEN_KEY = "fontbend.closeUp", SIZE_KEY = "fontbend.closeUpSize", PLACE_KEY = "fontbend.closeUpPlace";

/** How far its head is pulled before it breaks loose from its corner, and how much of that it gives. */
const HOLD = 36, GIVE = 0.3;
/** How near its corner it settles there again. */
const NEAR = 24;
const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";
/** The 12 px let the curves beside it show; below the canvas's foot nothing does. */
const SEATED = { translate: "0 0", clipPath: "inset(-12px 0 0 -12px)" }, BELOW = { translate: "0 100%", clipPath: "inset(-12px 0 100% -12px)" };
const EDGES = ["n", "s", "w", "e", "nw", "ne", "sw", "se"] as const;

/** Turns filled letters into a blue line 2 px wide along their edge. A filter, not a text stroke: a variable font's strokes overlap, and a text stroke would draw every overlap inside the letter. */
export function outlineFilter(id: string): SVGSVGElement {
  const make = (name: string, attributes: Record<string, string>) => {
    const el = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  };
  const svg = make("svg", { class: "loupe-defs", "aria-hidden": "true" }) as SVGSVGElement;
  const filter = make("filter", { id, "color-interpolation-filters": "sRGB" });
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

export type Look = { readonly zoom: number; readonly x: number; readonly y: number };
export const WHOLE: Look = { zoom: 1, x: 0, y: 0 };

/** `look` with the point at (x, y) held in its place while the zoom changes `by`, and moved by (dx, dy); never past the edge of the whole view. */
export function lookFrom(look: Look, view: { readonly width: number; readonly height: number }, by: number, x: number, y: number, dx = 0, dy = 0): Look {
  const zoom = Math.min(MOST, Math.max(1, look.zoom * by)), k = zoom / look.zoom;
  const kept = (at: number, moved: number, room: number) => Math.min(0, Math.max(room * (1 - zoom), at + moved));
  return { zoom, x: kept(x - (x - look.x) * k, dx, view.width), y: kept(y - (y - look.y) * k, dy, view.height) };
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
 * them, with the font as it ships as a blue line over them (design 24.12). The user types the letter, or it follows the newest change. Opened by the
 * button in the canvas's corner or the L key, it opens over that button and closes at the same spot (design 28.12). It is dragged by its head, sized
 * by its edges, and zoomed with the wheel or its buttons; not on a phone.
 */
export function loupe(store: Store): HTMLButtonElement {
  const mine = h("p", { class: "loupe-layer is-made" }), natural = h("p", { class: "loupe-layer is-measure" });
  const original = h("div", { class: "loupe-original" });
  const view = h("div", { class: "loupe-view", "aria-hidden": "true" }, mine, natural, original);
  const letter = h("input", { class: "loupe-letter", type: "text", maxlength: "3", spellcheck: "false", autocomplete: "off",
    placeholder: t("closeUp.auto"), "aria-label": t("closeUp.letter"), title: t("closeUp.letter"), oninput: () => fill() }) as HTMLInputElement;
  const zoomButton = (key: Key, icon: string, by: () => void) => h("button", { class: "icon-button", type: "button", title: t(key), "aria-label": t(key), onclick: by }, h("span", { class: `icon icon-${icon}`, "aria-hidden": "true" }));
  const middle = (by: number) => look(lookFrom(at, room(), by, view.clientWidth / 2, view.clientHeight / 2));
  const zooms = [zoomButton("desk.zoomOut", "minus", () => middle(1 / 1.5)), zoomButton("desk.zoomIn", "plus", () => middle(1.5)), zoomButton("desk.fit", "fit", () => look(WHOLE))];
  const close = h("button", { class: "icon-button", type: "button", "aria-label": t("closeUp.close"), onclick: () => setOpen(false) },
    h("span", { class: "icon icon-close", "aria-hidden": "true" }));
  const head = h("div", { class: "loupe-head" }, h("span", { class: "loupe-title" }, t("closeUp.title")), letter, ...zooms);
  const win = h("div", { class: "loupe", role: "dialog", "aria-label": t("closeUp.title"), hidden: true },
    head, view, h("div", { class: "loupe-foot" }, h("p", { class: "meta" }, t("closeUp.note")), close), outlineFilter("fb-loupe-outline"),
    ...EDGES.map((edge) => h("span", { class: `loupe-edge is-${edge}`, "aria-hidden": "true", onpointerdown: (e) => size(e as PointerEvent, edge) })));

  const toggle = h("button", { class: "chip loupe-toggle", type: "button", "aria-pressed": "false", "aria-keyshortcuts": "L", title: `${t("closeUp.title")} (L)`, onclick: () => setOpen(!open) }, t("closeUp.title"));
  document.addEventListener("keydown", (e) => {
    // A dialog closes on Escape, as the menus do.
    if (open && win.getClientRects().length && e.key === "Escape" && !e.defaultPrevented && !document.querySelector(":popover-open")) {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key.toLowerCase() !== "l" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(document.activeElement) || !toggle.offsetParent || toggle.closest("[inert]")) return;
    // In a list the key picks the entry that starts with it.
    if ((e.target as HTMLElement).closest?.("select")) return;
    e.preventDefault();
    setOpen(!open);
  });

  let open = false;
  const setOpen = (on: boolean) => {
    open = on;
    toggle.setAttribute("aria-pressed", String(on));
    const focused = win.contains(document.activeElement), pressed = document.activeElement === toggle;
    win.inert = !on;
    try { localStorage.setItem(OPEN_KEY, on ? "1" : "0"); } catch { /* private mode: the choice lasts this visit */ }
    if (!on) {
      if (focused) toggle.focus();
      slide?.cancel();
      slide = win.animate(free ? { opacity: [1, 0], scale: [1, 0.97] } : [SEATED, BELOW], { duration: pace(free ? 120 : 240), easing: EASE, fill: "forwards" });
      slide.onfinish = () => { win.hidden = true; };
      return;
    }
    slide?.cancel();
    win.hidden = false;
    if (!win.isConnected) document.body.append(win);
    seat();
    if (toggle.offsetParent) slide = free ? win.animate({ opacity: [0, 1], scale: [0.97, 1] }, { duration: pace(120), easing: EASE }) : win.animate([BELOW, SEATED], { duration: pace(240), easing: EASE });
    if (pressed) close.focus();
    fill();
  };

  // It rises out of the canvas's foot and goes back into it, as the drawer slides.
  let slide: Animation | null = null;
  const pace = (ms: number) => (matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms);

  // Until dragged it stands in the canvas's corner, over the button that opened it, whatever opens or folds beside the canvas.
  let free = false;
  const loose = (on: boolean) => { free = on; win.classList.toggle("is-free", on); if (on) win.style.maxWidth = win.style.maxHeight = ""; };
  const seat = () => {
    const box = toggle.closest(".canvas")?.getBoundingClientRect();
    // Below the window's narrowest and beside the drawing screen it is not shown, and has no place to correct.
    if (!open || !win.getClientRects().length) return;
    // Where it was left, as far as the page still reaches there.
    if (free) return place(Math.max(0, Math.min(innerWidth - win.offsetWidth, win.offsetLeft)), Math.max(0, Math.min(innerHeight - win.offsetHeight, win.offsetTop)));
    if (!box?.width) return;
    win.style.maxWidth = `${box.right}px`;
    win.style.maxHeight = `${box.bottom}px`;
    win.style.left = win.style.top = "auto";
    win.style.right = `${innerWidth - box.right}px`;
    win.style.bottom = `${innerHeight - box.bottom}px`;
  };
  const place = (left: number, top: number) => {
    win.style.left = `${left}px`;
    win.style.top = `${top}px`;
    win.style.right = win.style.bottom = "auto";
  };
  const follow = (e: PointerEvent, move: (m: PointerEvent) => void, done?: () => void) => {
    // A second finger neither moves it nor lets it go.
    if (!e.isPrimary) return;
    const on = e.currentTarget as HTMLElement;
    const go = (m: PointerEvent) => { if (m.pointerId === e.pointerId) move(m); };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      on.removeEventListener("pointermove", go);
      on.removeEventListener("lostpointercapture", end);
      done?.();
    };
    on.setPointerCapture(e.pointerId);
    on.addEventListener("pointermove", go);
    on.addEventListener("lostpointercapture", end);
  };
  /** Its size, and its place once it is off its corner, are there on the next visit too. */
  const keep = () => {
    try {
      localStorage.setItem(SIZE_KEY, `${win.offsetWidth} ${win.offsetHeight}`);
      if (free) localStorage.setItem(PLACE_KEY, `${win.offsetLeft} ${win.offsetTop}`);
      else localStorage.removeItem(PLACE_KEY);
    } catch { /* kept until the page closes */ }
  };
  const size = (e: PointerEvent, edge: (typeof EDGES)[number]) => {
    e.preventDefault();
    const r = win.getBoundingClientRect(), x = e.clientX, y = e.clientY, [up, down, left, right] = ["n", "s", "w", "e"].map((side) => edge.includes(side));
    follow(e, (m) => {
      const l = left ? Math.max(0, Math.min(r.right - LEAST.width, r.left + m.clientX - x)) : r.left, to = right ? Math.min(innerWidth, Math.max(r.left + LEAST.width, r.right + m.clientX - x)) : r.right;
      const top = up ? Math.max(0, Math.min(r.bottom - LEAST.height, r.top + m.clientY - y)) : r.top, foot = down ? Math.min(innerHeight, Math.max(r.top + LEAST.height, r.bottom + m.clientY - y)) : r.bottom;
      win.style.width = `${to - l}px`;
      win.style.height = `${foot - top}px`;
      if (free) place(l, top);
    }, keep);
  };
  try {
    const [width, height] = (localStorage.getItem(SIZE_KEY) ?? "").split(" ").map(Number);
    if (width! >= LEAST.width && height! >= LEAST.height) { win.style.width = `${width}px`; win.style.height = `${height}px`; }
    const [left, top] = (localStorage.getItem(PLACE_KEY) ?? "-").split(" ").map(Number);
    if (left! >= 0 && top! >= 0) { loose(true); place(left!, top!); }
  } catch { /* its first size */ }

  // The wheel zooms where it points; a zoomed view is dragged about.
  let at = WHOLE;
  const room = () => ({ width: view.clientWidth, height: view.clientHeight });
  const look = (next: Look) => {
    at = next;
    zooms[0]!.toggleAttribute("disabled", at.zoom <= 1);
    zooms[1]!.toggleAttribute("disabled", at.zoom >= MOST);
    view.classList.toggle("is-zoomed", at.zoom > 1);
    draw();
  };
  view.addEventListener("wheel", (e) => {
    e.preventDefault();
    const box = view.getBoundingClientRect(), lines = e.deltaMode === 1 ? 33 : 1;
    look(lookFrom(at, room(), Math.exp(-Math.max(-200, Math.min(200, e.deltaY * lines)) / 400), e.clientX - box.left, e.clientY - box.top));
  }, { passive: false });
  view.addEventListener("pointerdown", (e) => {
    let x = e.clientX, y = e.clientY;
    // Step by step, so that the wheel can zoom meanwhile.
    if (e.button === 0 && at.zoom > 1) follow(e, (m) => { look(lookFrom(at, room(), 1, 0, 0, m.clientX - x, m.clientY - y)); x = m.clientX; y = m.clientY; });
  });

  // Dragged by its head, kept inside the window. Seated, it holds on to its corner and gives a little, then breaks loose;
  // let go very near the corner, it settles there again; anywhere else it stays, also for the next time it opens.
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target !== head && !(e.target as HTMLElement).classList.contains("loupe-title"))) return;
    slide?.finish();
    const r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const pull = (x: number, y: number) => { win.style.translate = `${x}px ${y}px`; win.style.boxShadow = `${-x}px ${-y}px 0 var(--surface)`; };
    const rest = () => { win.style.translate = win.style.boxShadow = ""; };
    let breaking: Animation | null = null;
    follow(e, (m) => {
      const x = m.clientX - e.clientX, y = m.clientY - e.clientY, far = Math.hypot(x, y);
      if (!free && far < HOLD) return pull(x * GIVE, y * GIVE);
      const left = Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx)), top = Math.max(0, Math.min(innerHeight - r.height, m.clientY - dy));
      if (!free) {
        const from = win.getBoundingClientRect();
        rest();
        loose(true);
        breaking = win.animate({ translate: [`${from.left - left}px ${from.top - top}px`, "0 0"], scale: [1, 1.015, 1] }, { duration: pace(200), easing: "cubic-bezier(0.2, 0.9, 0.3, 1.2)" });
      }
      place(left, top);
    }, () => {
      // Let go at once, it is measured where it will stand.
      breaking?.finish();
      const box = toggle.closest(".canvas")?.getBoundingClientRect(), now = win.getBoundingClientRect();
      if (!free) {
        const from = win.style.translate;
        rest();
        if (from) win.animate({ translate: [from, "0 0"] }, { duration: pace(200), easing: EASE });
      } else if (box?.width && Math.hypot(now.right - box.right, now.bottom - box.bottom) < NEAR) {
        loose(false);
        seat();
        const to = win.getBoundingClientRect();
        win.animate({ translate: [`${now.left - to.left}px ${now.top - to.top}px`, "0 0"] }, { duration: pace(200), easing: EASE });
      }
      keep();
    });
  });

  // Where the letters stand in the whole view, and how they are drawn from there for the part looked at.
  let laid: { readonly size: number; readonly line: number; readonly rise: number; readonly made: number; readonly original: readonly number[] } | null = null;
  const draw = () => {
    if (!laid) return;
    const { size, line, rise, made, original: lefts } = laid, on = (x: number) => `${at.x + x * at.zoom}px`;
    view.style.setProperty("--loupe-size", `${size * at.zoom}px`);
    view.style.setProperty("--loupe-top", `${at.y + (line - rise * size) * at.zoom}px`);
    mine.style.left = on(made);
    [...original.children].forEach((el, i) => { (el as HTMLElement).style.left = on(lefts[i]!); });
  };

  let chars: Set<number> | null = null, auto = "a", turn = 0;
  const fill = () => {
    if (!open) return;
    const s = store.get(), now = ++turn;
    const text = letter.value.trim() || auto;
    // The field shows the letters on view, so it reads as the place to type others.
    letter.placeholder = auto;
    const letters = [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);
    view.style.fontFamily = sampleFamilies(s);
    mine.style.fontFamily = `var(--fx, "fb-none"), ${sampleFamilies(s)}`;
    mine.style.fontVariationSettings = drawnSettings(s);
    mine.style.fontFeatureSettings = featureSettings(s);
    const shipped = variationSettings(s, Object.fromEntries(s.font.axes.map((a) => [a.tag, a.default])));
    for (const el of [natural, original]) el.style.fontVariationSettings = shipped;
    mine.textContent = natural.textContent = text;
    mine.style.letterSpacing = "";
    const whole = view.clientHeight * SIZE;
    view.style.setProperty("--loupe-size", `${whole}px`);
    original.replaceChildren(...letters.map((c) => h("p", { class: "loupe-layer" }, c)));
    // Unchanged, the line would only trace the letter.
    original.hidden = !hasChanges(s) && !s.settings.options.length;
    requestAnimationFrame(() => {
      if (now !== turn) return;
      const { scale, apart, made, original: lefts } = layOut(boxes(mine, letters), boxes(natural, letters), view.clientWidth), probe = h("span", { class: "loupe-baseline" });
      mine.append(probe);
      laid = { size: whole * scale, line: view.clientHeight * (1 - FOOT), rise: probe.offsetTop / whole, made, original: lefts };
      probe.remove();
      mine.style.letterSpacing = `${apart / whole}em`;
      look(lookFrom(at, room(), 1, 0, 0));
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
  new ResizeObserver(() => { seat(); fill(); }).observe(view);
  addEventListener("resize", seat);
  queueMicrotask(() => { const canvas = toggle.closest(".canvas"); if (canvas) new ResizeObserver(seat).observe(canvas); });
  let saved: string | null = null;
  try { saved = localStorage.getItem(OPEN_KEY); } catch { /* no storage: closed */ }
  if (saved === "1") queueMicrotask(() => setOpen(true));
  return toggle;
}
