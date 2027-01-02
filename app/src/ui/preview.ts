import { codeName, glyphList } from "../core/glyphs";
import { arrival } from "../core/arrival";
import type { CatalogFont } from "../core/catalog";
import { drawingNote, NOT_DRAWN, stepDrawing, type Drawing } from "../core/drawing";
import { axisValue, drawnMoved, drawnNow, featureSettings, movesDrawn, resetAxes, setKern, sizeFor, spacingStyle, type EditorState } from "../core/editor";
import { guideNames, lineReach, previewSize } from "./previewLayout";
import { afterPause } from "./pause";
import { begunEmpty, lackedLetters } from "../core/fromBlank";
import { KERN_RANGE, kernRoom, pairChars } from "../core/kern";
import { breakNotice, breakText } from "../core/summary";
import { heightsOf, withDrawn, type Heights } from "../core/metrics";
import { firstLookDraws, missingLetters, oneLine, SAMPLES, SAMPLE_IDS, SIZES, WATERFALL, type SampleId } from "../core/samples";
import { shownValue } from "../core/sliders";
import { num, t, type Key } from "../i18n";
import { BLANK_SHA256 } from "../core/blank";
import { baseFont } from "../core/mixing";
import type { Store } from "../store";
import type { Opened } from "./asOpened";
import type { DrawView } from "./drawView";
import { compareMenu, fieldMenu, type Compare } from "./compare";
import { dragGuides, type Drawn } from "./dragGuides";
import { caretPair } from "./gapNote";
import { outlineFilter } from "./loupe";
import { byTouch, gridCols, gridStep, h, firstLine, typedText } from "./dom";
import { drawnSettings, drawnValues, loadStems } from "./drawn";
import { stretchedFont } from "./faces";
import { effectFace } from "./effectFace";
import { drawnFamily, firstLookFamily, fontChars, fontTaken, letGoWithFont, loadDrawn, loadFirstLook, loadPreview, loadStretched, onArrival, previewFamily, standsInColumns, StretchError, stretchedFamily } from "./faces";

/** The first row of the list of samples. */
const OWN = "own";

/** The centre: the sample at the chosen size, smaller sizes under it, then a paragraph. `banner` sits over the sample. */
/** The canvas, its controls for the app's top bar, and its status line for the bar at the foot. */
export function preview(store: Store, opened: Opened, banner: HTMLElement, desk: DrawView, viewed: (draw: boolean) => void, pick: (char: string) => void): { readonly canvas: HTMLElement; /** The large line the user types in. */ readonly line: HTMLElement; readonly toolbar: HTMLElement; readonly status: HTMLElement; readonly guides: HTMLElement; readonly openDraw: () => void; readonly closeDraw: () => void } {
  // The sample the font could not draw, named in the status line until the user picks a sample or a font has its letters.
  let fellBack: SampleId | null = null;
  // The characters of the font on show, once read.
  let chars: ReadonlySet<number> | null = null;
  // The user's own text, which the list brings back after a sample.
  let ownText: string | null = store.get().text;
  const sampleSelect = h("select", { class: "select", "aria-label": t("preview.sampleLabel"), onchange: () => {
    fellBack = null;
    // The line fills only while nobody types in it, and Safari leaves the cursor there when the list is pressed.
    main.blur();
    if (view === "glyphs") setView("sample");
    if (sampleSelect.value !== OWN) return store.update((s) => ({ ...s, sample: sampleSelect.value as SampleId, text: null }));
    // What the user typed last, else the line as it is, picked whole so the first key replaces it.
    store.update((s) => ({ ...s, text: ownText ?? lineText() }));
    // Beside a drawing there is a field for it; elsewhere only the sample's line can be typed in.
    const field = view === "draw" ? desk.el.querySelector<HTMLInputElement>(".draw-typed") : null;
    if (field) { field.value = store.get().text ?? ""; field.focus(); return field.select(); }
    if (view !== "sample") setView("sample");
    main.focus();
    getSelection()?.selectAllChildren(main);
  } },
    h("option", { value: OWN }, t("sample.own")),
    ...SAMPLE_IDS.map((id) => h("option", { value: id }, t(`sample.${id}`))));
  const sizeSelect = h("select", { class: "select", "aria-label": t("preview.size"), onchange: () => store.update((s) => ({ ...s, size: Number(sizeSelect.value) || null })) },
    ...SIZES.map((px) => h("option", { value: px }, t("preview.px", { n: px }))));
  // Phones and tablets start in Auto. A selected size survives a change in layout.
  const fitted = h("option", { value: "" }, t("closeUp.auto")), compact = window.matchMedia("(max-width: 1024px)");
  sizeSelect.prepend(fitted);

  // Drawn by the page, a list's field is only as wide as its choice: it keeps the room of its longest, so nothing beside it moves.
  const widest = () => { for (const s of [sampleSelect, sizeSelect]) { s.style.cssText = "appearance: none; width: auto; max-width: none; flex: none"; const { width } = s.getBoundingClientRect(); s.style.cssText = width ? `--widest: ${Math.ceil(width)}px` : ""; } };
  void document.fonts?.ready.then(widest);

  const main = h("p", { class: "line is-main", contenteditable: "true", spellcheck: "false", "aria-label": t("preview.textLabel") });
  // Plain text alone: Enter puts in a line break, and what is pasted leaves its look behind. A browser without it edits as before.
  try { main.contentEditable = "plaintext-only"; } catch { /* "true" stays */ }
  // Chrome leaves a plaintext-only field out of the Tab order unless it is given a tab stop.
  main.tabIndex = 0;
  main.addEventListener("input", () => store.update((s) => ({ ...s, text: typedText(main) })));
  // Emptied and left, the line has nothing to show: the sample comes back.
  main.addEventListener("blur", () => { if (store.get().text?.trim() === "") store.update((s) => ({ ...s, text: null })); });
  // Alt with ← or → at the caret between two characters: their room 10 units narrower or wider, 50 with Shift (core/kern).
  let kernDraft: { pair: string; room: number } | null = null;
  const kerning = afterPause(store, 150);
  main.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const pair = caretPair(main)?.pair;
    // Alt with an arrow is also the browser's Back and Forward, which nobody typing here asks for.
    if (getSelection()?.isCollapsed) e.preventDefault();
    if (!pair) return;
    const step = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 50 : 10);
    if (kernDraft?.pair !== pair || !kerning.waiting) { kerning.now(); kernDraft = null; }
    const room = (kernDraft?.pair === pair ? kernDraft.room : kernRoom(store.get().settings.kerns, store.get().settings.pairing.accents, ...pairChars(pair)!)) + step;
    kernDraft = { pair, room: Math.min(KERN_RANGE.max, Math.max(KERN_RANGE.min, room)) };
    const d = kernDraft;
    kerning.later((s) => { kernDraft = null; return setKern(s, d.pair, d.room); });
  });
  // The size's number, then a mark with no size of its own that sits on the main line's first baseline (the row
  // lines its cells up by baseline): where the metric guides are drawn from.
  const sizeNumber = h("span", {});
  const baselineMark = h("span", { class: "baseline-mark" });
  const mainSize = h("span", { class: "size meta" }, sizeNumber, baselineMark);
  const waterfall = WATERFALL.map((px) => h("p", { class: "line", style: `font-size: ${px}px` }));
  const paragraph = h("p", { class: "paragraph" });
  const source = h("p", { class: "source meta" });
  const status = h("p", { class: "status", role: "status" });
  const result = h("span", { class: "status-result" });
  const breaks = h("span", {});
  const fallbackNote = h("span", {});
  // Loading the font wins, then drawing the sliders the font lacks. Otherwise: what the changes did (or how to
  // type while there are none), then where letters start to break if a value has passed that point.
  let loadMessage = "";
  // The drawn sliders of the font on show (core/drawing).
  let drawing: Drawing = NOT_DRAWN;
  /** The letters of the user's own text the font has no shape for, which the sample shows as boxes or in another font. */
  const lostLetters = (s: EditorState): string[] => {
    return s.text === null || !chars ? [] : lackedLetters(s, s.text, chars);
  };
  const lostNote = h("span", { class: "status-lost" });
  const setStatus = (message = loadMessage) => {
    loadMessage = message;
    status.classList.remove("is-warning");
    if (view === "draw") return status.replaceChildren(desk.line);
    const s = store.get();
    const note = drawingNote(drawing, movesDrawn(s));
    const drawMessage = note ? t(note === "drawing" ? "preview.drawing" : "preview.noDraw", { family: s.font.family }) : "";
    if (loadMessage || drawMessage) { status.textContent = loadMessage || drawMessage; return; }
    if (compare === "original") { status.textContent = originalName(); return; }
    if (compare === "ghost") { status.textContent = t("closeUp.note"); return; }
    const broken = breakNotice(s);
    // Only the sample's own line can be typed into.
    result.textContent = s.text === null && view === "sample" ? t(byTouch() ? "preview.typeHint.touch" : "preview.typeHint") : "";
    breaks.textContent = broken ? ` ${breakText(broken)}` : "";
    const lost = lostLetters(s), blank = begunEmpty(s);
    lostNote.textContent = lost.length ? ` ${t(blank ? "preview.notDrawn" : "preview.notInFont", { letters: lost.slice(0, 12).join(" ") + (lost.length > 12 ? " …" : "") })}` : "";
    fallbackNote.textContent = fellBack ? ` ${t("preview.sampleFallback", { family: s.font.family, sample: t(`sample.${fellBack}`) })}` : "";
    status.classList.toggle("is-warning", !!broken || !!fellBack || lost.length > 0);
    status.replaceChildren(result, breaks, fallbackNote, lostNote);
  };
  // A sample in letters the font lacks would show in another font: the English one takes its place, and the status line says why.
  // A later font that has the letters brings the sample back.
  const fitSample = () => {
    const s = store.get();
    if (!chars || s.text !== null) return;
    // After the current round of listeners, so none of them gets the older state after the newer one.
    const swap = (from: SampleId, to: SampleId) => queueMicrotask(() => store.update((now) => (now.sample === from && now.text === null ? { ...now, sample: to } : now)));
    if (fellBack && s.sample === "pangram" && missingLetters(fellBack, chars).length === 0) {
      const back = fellBack;
      fellBack = null;
      swap("pangram", back);
    } else if (s.sample !== "pangram" && missingLetters(s.sample, chars).length > 0) {
      fellBack = s.sample;
      swap(s.sample, "pangram");
    }
  };
  // Fills while a font loads (loadingStatus).
  const bar = h("div", { class: "load-bar", hidden: true, "aria-hidden": "true" });
  const retry = h("button", { class: "text-button", type: "button", hidden: true, onclick: () => show() }, t("common.tryAgain"));
  const statusRow = h("div", { class: "status-row" }, status, retry);

  // Glyphs: every character the font draws, in its settings, in place of the sample lines; a click copies one.
  const glyphGrid = h("div", { class: "glyph-grid" });
  const glyphsHint = () => t(byTouch() ? "preview.glyphsHint.touch" : "preview.glyphsHint");
  const glyphNote = h("p", { class: "meta glyph-note", role: "status" }, glyphsHint());
  // A dot marks each character that comes from another font (core/mixing), with the font named in its label.
  const takenNote = h("p", { class: "meta glyph-note is-taken", hidden: true }, t("preview.glyphsTaken"));
  const glyphBox = h("div", { class: "glyphs", hidden: true }, glyphNote, takenNote, glyphGrid);
  let gridOf: ReadonlySet<number> | null = null;
  const fillGlyphs = () => {
    if (glyphBox.hidden || !chars || gridOf === chars) return;
    gridOf = chars;
    const s = store.get(), blank = begunEmpty(s);
    glyphGrid.replaceChildren(...glyphList(chars).map((c, i) => {
      const ch = String.fromCodePoint(c);
      return h("button", { class: blank && !(ch in s.settings.drawings) ? "glyph is-undrawn" : "glyph", type: "button", title: codeName(c), "aria-label": `${ch} ${codeName(c)}`, tabindex: i === 0 ? 0 : -1 }, ch);
    }));
    takenNote.hidden = true;
    const font = store.get().font, grid = chars;
    fontTaken(font).then((taken) => {
      if (gridOf !== grid || !taken.size) return;
      takenNote.hidden = false;
      for (const cell of glyphGrid.children) {
        const ch = cell.textContent ?? "", from = taken.get(ch.codePointAt(0)!);
        if (from === undefined) continue;
        cell.classList.add("is-taken");
        cell.setAttribute("aria-label", `${cell.getAttribute("aria-label")}, ${font.mixed?.families[from] ?? from}`);
      }
    }, () => { /* unread: the grid stays unmarked */ });
  };
  let copied: HTMLElement | null = null;
  const markGlyph = (to: HTMLElement) => {
    for (const cell of glyphGrid.querySelectorAll<HTMLElement>(".glyph")) cell.tabIndex = cell === to ? 0 : -1;
  };
  glyphGrid.addEventListener("focusin", (e) => {
    const cell = (e.target as Element).closest<HTMLElement>(".glyph");
    if (cell) markGlyph(cell);
  });
  glyphGrid.addEventListener("keydown", (e) => {
    const all = [...glyphGrid.querySelectorAll<HTMLElement>(".glyph")], i = all.indexOf(document.activeElement as HTMLElement);
    const next = i < 0 ? null : gridStep(e.key, i, all.length, gridCols(glyphGrid));
    if (next === null) return;
    e.preventDefault();
    markGlyph(all[next]!);
    all[next]!.focus();
  });
  glyphGrid.addEventListener("click", (e) => {
    const cell = (e.target as Element).closest<HTMLElement>(".glyph");
    if (!cell) return;
    pick(cell.textContent ?? "");
    copied = cell;
    void navigator.clipboard.writeText(cell.textContent ?? "").then(() => {
      if (copied === cell) glyphNote.textContent = t("preview.glyphCopied", { char: cell.textContent ?? "", code: cell.title });
    // The browser refused the clipboard: no word that the last one was copied stays.
    }, () => { if (copied === cell) glyphNote.textContent = glyphsHint(); });
  });
  // In use: the sample's line and paragraph set as a poster, an article and an interface, at sizes such work uses.
  const posterWord = h("p", { class: "use-poster-word" });
  const posterLine = h("p", { class: "use-poster-line" });
  const articleTitle = h("p", { class: "use-article-title" });
  const articleBody = h("p", { class: "use-article-body" });
  const uiButton = h("span", { class: "use-ui-button" });
  const uiLabel = h("span", { class: "use-ui-label" });
  const uiText = h("p", { class: "use-ui-text" });
  const useCard = (label: Key, ...body: HTMLElement[]) => h("figure", { class: "use-card" }, h("figcaption", { class: "meta" }, t(label)), ...body);
  const usageBox = h("div", { class: "usage", hidden: true },
    useCard("preview.usePoster", h("div", { class: "use-poster" }, posterWord, posterLine)),
    useCard("preview.useArticle", articleTitle, articleBody),
    useCard("preview.useInterface", h("div", { class: "use-ui" }, uiLabel, uiText, uiButton)));
  const fillUsage = () => {
    const line = lineText(), words = line.split(/\s+/).filter(Boolean), paragraph = SAMPLES[store.get().sample].paragraph;
    posterWord.textContent = words[0] ?? line;
    posterLine.textContent = line;
    articleTitle.textContent = line;
    articleBody.textContent = paragraph;
    uiLabel.textContent = words.slice(0, 2).join(" ");
    uiText.textContent = paragraph.split(/(?<=[.!?])\s/)[0] ?? paragraph;
    uiButton.textContent = words.at(-1)?.replace(/[.,:;!?¡¿]/g, "") ?? line;
    // The poster's word stays whole: at most 72 px, as large as fits the poster's width.
    posterWord.style.fontSize = "";
    requestAnimationFrame(() => {
      const room = posterWord.clientWidth, need = posterWord.scrollWidth;
      if (need > room && room > 0) posterWord.style.fontSize = `${Math.floor((72 * room) / need)}px`;
    });
  };
  // Compare: the font as designed and the user's, the same line at the same sizes, side by side or, where there is no
  // room for two columns, one under the other (styles.css). Both in one colour: a paler original looks lighter than it is.
  const originalLabels: HTMLElement[] = [], originalLines: HTMLElement[] = [], yourLines: HTMLElement[] = [];
  const compareCell = (side: "original" | "yours", px: number | null) => {
    const label = h("p", { class: "compare-label meta" }, side === "yours" ? t("preview.yours") : "");
    const line = h("p", { class: `line${px ? "" : " is-large"}`, style: px ? `font-size: ${px}px` : "" });
    if (side === "original") originalLabels.push(label);
    (side === "original" ? originalLines : yourLines).push(line);
    return h("div", { class: `compare-cell is-${side}` }, label, line);
  };
  const compareGrid = h("div", { class: "compare-grid" }, ...[null, 32, 20].flatMap((px) => [compareCell("original", px), compareCell("yours", px)]));
  const compareBox = h("div", { class: "compare", hidden: true }, compareGrid);
  // The large line in the size the user picked, or as large as keeps the longest word of both whole. One under the
  // other it is 40 px at most, so a phone shows both at once.
  const fitCompare = () => {
    if (compareBox.hidden) return;
    const [first, second] = compareGrid.children as unknown as HTMLElement[];
    const stacked = !!first && !!second && second.offsetTop > first.offsetTop;
    const size = Math.min(stacked ? 40 : Infinity, sizeFor(store.get().size, shortWindow.matches));
    compareGrid.style.setProperty("--size", `${size}px`);
    const share = Math.min(1, ...[originalLines[0], yourLines[0]].map((l) => (l && l.scrollWidth > l.clientWidth ? l.clientWidth / l.scrollWidth : 1)));
    if (share < 1) compareGrid.style.setProperty("--size", `${Math.floor(size * share)}px`);
  };
  // The font without the letters, drawings and pairs the user changed, which are in the font file itself; an alphabet of
  // their own as they opened it.
  const isOwn = () => baseFont(store.get().font).local?.sha256 === BLANK_SHA256;
  const designed = () => (isOwn() ? opened.get() : resetAxes(store.get()));
  const originalName = () => (isOwn() ? t("preview.opened") : t("preview.original", { family: designed().font.family }));
  let compare: Compare = "off";
  const fillCompare = () => {
    if (compare === "off") return;
    const original = designed();
    for (const line of [...originalLines, ...yourLines]) line.textContent = lineText();
    for (const label of originalLabels) label.textContent = originalName();
    sample.style.setProperty("--original-family", `"${stretchedFamily(original.font)}", "${previewFamily(original.font)}"`);
    sample.style.setProperty("--original-axes", drawnSettings(original));
    fitCompare();
    // Never another font under the original's name: its letters wait for it.
    sample.classList.add("is-waiting");
    loadPreview(original.font).then(() => {
      if (designed().font.id !== original.font.id) return;
      sample.classList.remove("is-waiting");
      fitCompare();
      drawGhost();
    }, () => { /* the status line says the font did not load */ });
  };
  // Ghost: a line around each letter of the main line as it was, centred on the user's letter, so one letter's new
  // width does not push the next one's line aside.
  const ghost = h("div", { class: "ghost", "aria-hidden": "true", hidden: true });
  const ghostDefs = outlineFilter("fb-ghost-outline");
  const drawGhost = () => {
    ghost.hidden = compare !== "ghost" || view !== "sample" || sample.classList.contains("is-waiting");
    if (ghost.hidden) return ghost.replaceChildren();
    const row = mainRow.getBoundingClientRect(), range = document.createRange(), letters: { c: string; x: number; y: number }[] = [];
    const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      for (const { segment, index } of new Intl.Segmenter().segment(node.nodeValue ?? "")) {
        if (!segment.trim()) continue;
        range.setStart(node, index);
        range.setEnd(node, index + segment.length);
        const box = range.getBoundingClientRect();
        letters.push({ c: segment, x: box.left + box.width / 2 - row.left, y: box.top - row.top });
      }
    }
    ghost.style.fontSize = getComputedStyle(main).fontSize;
    const same = ghost.children.length === letters.length && letters.every(({ c }, i) => ghost.children[i]!.textContent === c);
    if (!same) ghost.replaceChildren(...letters.map(({ c }) => h("span", {}, c)));
    const spans = [...ghost.children] as HTMLElement[], sizes = spans.map((el) => {
      range.selectNodeContents(el);
      return { width: el.offsetWidth, above: range.getBoundingClientRect().top - el.getBoundingClientRect().top };
    });
    spans.forEach((el, i) => {
      el.style.left = `${(letters[i]!.x - sizes[i]!.width / 2).toFixed(2)}px`;
      el.style.top = `${(letters[i]!.y - sizes[i]!.above).toFixed(2)}px`;
    });
  };
  // The effect drawn on the letters on show, or on every letter for the glyph grid; the rest of the page shows the
  // font in --fx too (Download, the close-up).
  const effect = effectFace((family) => {
    const root = document.documentElement.style;
    if (family) root.setProperty("--fx", `"${family}"`); else root.removeProperty("--fx");
    setStatus();
    fitCompare();
  });
  const PLAIN = String.fromCodePoint(...Array.from({ length: 95 }, (_, i) => 32 + i));
  const fillEffect = () => {
    const s = store.get();
    effect(s.settings.effect ? { state: s, text: view === "glyphs" ? null : [...new Set(PLAIN + sampleText())].join("") } : null);
  };
  // The sample, Draw, Glyphs, In use or the two columns of Compare; a view's button pressed again goes back to the sample.
  type View = "sample" | "draw" | "glyphs" | "usage" | "compare";
  let view: View = "sample";
  const setView = (next: View) => {
    // The two columns and the line over the letters are ways to see the sample's own text.
    if (compare !== "original" || next === "draw") setCompare("off");
    go(view === next ? "sample" : next);
  };
  const setCompare = (to: Compare) => {
    if (compare === to) return;
    compare = to;
    compares.show(to);
    sample.classList.toggle("is-original", to === "original");
    if (to === "beside") go("compare");
    else if (view === "compare" || view === "draw" || to === "ghost") go("sample");
    fillCompare();
    drawGhost();
    setStatus();
  };
  const compares = compareMenu(setCompare);
  const go = (next: View) => {
    const from = view;
    view = next;
    desk.show(view === "draw");
    stage.classList.toggle("is-draw", view === "draw");
    drawButton.setAttribute("aria-pressed", String(view === "draw"));
    glyphBox.hidden = view !== "glyphs";
    usageBox.hidden = view !== "usage";
    compareBox.hidden = view !== "compare";
    sample.classList.toggle("is-glyphs", view !== "sample");
    glyphsButton.setAttribute("aria-pressed", String(view === "glyphs"));
    usageButton.setAttribute("aria-pressed", String(view === "usage"));
    textButton.setAttribute("aria-pressed", String(view === "sample" || view === "compare"));
    glyphNote.textContent = glyphsHint();
    fillGlyphs();
    if (view === "usage") fillUsage();
    fillEffect();
    guidesControl.hidden = view !== "sample";
    linesMenu.button.disabled = view !== "sample" && view !== "draw";
    drawGuides();
    drawGhost();
    if ((from === "draw") !== (view === "draw")) viewed(view === "draw");
    setStatus();
  };
  // Each has an icon for a top bar too short for its word (ui/appBar.ts).
  const viewButton = (to: Exclude<View, "compare">, label: Key) => h("button", { class: "text-button", type: "button", title: t(label), "aria-pressed": String(to === "sample"), onclick: () => (to === "sample" && view === "sample" ? undefined : setView(to)) },
    h("span", { class: `icon icon-${to}`, "aria-hidden": "true" }), h("span", { class: "view-word" }, t(label)));
  const textButton = viewButton("sample", "preview.viewText");
  const drawButton = viewButton("draw", "preview.draw");
  const glyphsButton = viewButton("glyphs", "preview.glyphs");
  const usageButton = viewButton("usage", "preview.inUse");

  // Metric guides: lines on the main line where its letters reach (core/metrics), always there and following every
  // change; how strongly they show is the user's (0 hides them), kept between visits (design 19.12).
  const guides = h("div", { class: "guides", "aria-hidden": "true", hidden: true });
  const heights = letGoWithFont(new Map<string, ((values: Readonly<Record<string, number>>) => Heights) | null>());
  const GUIDES = [
    ["ascender", "axis.YTAS"], ["capHeight", "axis.YTUC"], ["xHeight", "axis.YTLC"], ["baseline", "preview.baseline"], ["descender", "axis.YTDE"],
  ] as const;
  const GUIDE_KEY = "fontbend.guideOpacity";
  let opacity = (() => { try { const v = Number(localStorage.getItem(GUIDE_KEY) ?? 50); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 50; } catch { return 50; } })();
  const opacityInput = h("input", { type: "range", class: "guide-opacity", min: "0", max: "100", step: "5", value: String(opacity), "aria-label": t("preview.guidesOpacity"), title: t("preview.guidesOpacity"),
    oninput: () => {
      opacity = Number(opacityInput.value);
      showGuides();
      try { localStorage.setItem(GUIDE_KEY, String(opacity)); } catch { /* kept until the page closes */ }
      drawGuides();
    } }) as HTMLInputElement;
  // The sample and the Draw view read them from the canvas.
  const showGuides = () => { document.documentElement.style.setProperty("--guides", String(opacity / 100)); document.documentElement.toggleAttribute("data-no-names", !named); };
  const NAMES_KEY = "fontbend.guideNames";
  let savedNames: string | null = null;
  try { savedNames = localStorage.getItem(NAMES_KEY); } catch { /* use the screen default */ }
  let named = guideNames(savedNames, compact.matches);
  const namesInput = h("input", { type: "checkbox", onchange: () => {
    named = namesInput.checked;
    showGuides();
    savedNames = named ? "on" : "off";
    try { localStorage.setItem(NAMES_KEY, savedNames); } catch { /* kept until the page closes */ }
    drawGuides();
  } }) as HTMLInputElement;
  namesInput.checked = named;
  const linesMenu = fieldMenu("lines-menu", "preview.guides", "lines", [
    h("div", { class: "menu-options" }, h("label", { class: "menu-range" }, t("preview.guides"), opacityInput), h("label", { class: "menu-option" }, namesInput, t("preview.guideNames")))]);
  // The step in the canvas's corner: Close up, right below the card it opens (design 24.12).
  const guidesControl = h("div", { class: "guide-control" });
  // Every name always shows at the right end over its line, behind the text: a letter covers a name, never the
  // other way round. Names of lines closer than a name's height are pushed apart, in line order.
  const NAME = 16;
  showGuides();
  let drawnGuides: Drawn | null = null, heldLine: { readonly key: string | null; readonly held: boolean } = { key: null, held: false };
  const pen = document.createElement("canvas").getContext("2d");
  /** Room over the main line for letters that reach past it (made bigger, raised, heightened), which the top of the page would cut off. */
  const makeRoom = () => {
    if (!pen || view !== "sample") return;
    const s = store.get(), at = heights.get(s.font.id), style = getComputedStyle(main), px = parseFloat(style.fontSize);
    pen.font = `${px}px ${style.fontFamily}`;
    // The canvas draws the font at its own heights; the sliders' come on top.
    const line = firstLine(main), values = drawnValues(s), ascender = [at?.({}).ascender ?? 0, at?.(values).ascender ?? 0] as const;
    const reach = lineReach(pen.measureText(line).actualBoundingBoxAscent, line, px, ascender, values);
    const over = reach - (baselineMark.getBoundingClientRect().bottom - mainRow.getBoundingClientRect().top);
    mainRow.style.marginTop = over > 0 ? `${Math.ceil(over)}px` : "";
  };
  const drawGuides = () => {
    makeRoom();
    const s = store.get(), at = heights.get(s.font.id);
    guides.hidden = opacity === 0 || !at || view !== "sample";
    drawnGuides = null;
    if (guides.hidden || !at) return;
    const hs = at(drawnValues(s)), px = parseFloat(getComputedStyle(main).fontSize);
    const row = mainRow.getBoundingClientRect(), base = baselineMark.getBoundingClientRect().bottom - row.top;
    const box = main.getBoundingClientRect();
    guides.style.left = `${box.left - row.left}px`;
    let taken = -Infinity;
    const levels = GUIDES.flatMap(([key, label]) => {
      const units = key === "baseline" ? 0 : hs[key];
      return units === null ? [] : [{ key, label, y: base - (units / hs.em) * px }];
    }).sort((a, b) => a.y - b.y).map((l) => ({ ...l, top: named ? (taken = Math.max(l.y, taken + NAME)) - NAME : null }));
    const on = (key: string) => (key === heldLine.key ? " is-near" : "");
    const moved = (label: string) => { const a = heldLine.held ? s.font.axes.find((b) => `axis.${b.tag}` === label) : undefined; return a ? ` ${shownValue(axisValue(s, a.tag), a, a.synthetic ? "%" : "")}` : ""; };
    guides.replaceChildren(
      ...levels.map(({ key, y }) => h("div", { class: `guide${on(key)}`, style: `top: ${y.toFixed(1)}px` })),
      ...levels.flatMap(({ key, label, top }) => (top === null ? [] : [h("span", { class: `guide-name meta${on(key)}`, "data-key": key, style: `top: ${top.toFixed(1)}px` }, t(label), on(key) && moved(label))])));
    drawnGuides = { levels: levels.flatMap(({ key, label, y, top }) => (key === "baseline" ? [] : [{ key, tag: label.slice(5), y, top }])), base, px, heights: at, values: drawnValues(s) };
  };
  const guideFont = (font: CatalogFont) => {
    if (heights.has(font.id)) return drawGuides();
    heights.set(font.id, null);
    stretchedFont(font).then((b) => { const own = heightsOf(new Uint8Array(b)); heights.set(font.id, own && withDrawn(own, font.axes)); drawGuides(); }, () => { /* no guides for a font that would not stretch */ });
  };
  // A min-content line measures the longest word in the current face, even after the visible line shrinks.
  const measure = h("span", { class: "line measure-word" });
  const probe = h("div", { class: "word-probe", "aria-hidden": "true" }, measure);
  const mainRow = h("div", { class: "row is-main-row" }, mainSize, main, guides, ghost, ghostDefs, probe);
  dragGuides(mainRow, main, store, () => drawnGuides, (key, held) => { heldLine = { key, held }; drawGuides(); });

  const sample = h("div", { class: "sample" },
    mainRow,
    ...waterfall.map((line, i) => h("div", { class: "row" }, h("span", { class: "size meta" }, String(WATERFALL[i])), line)),
    h("div", { class: "row" }, h("span", { class: "size meta" }, "16"), h("div", {}, paragraph, source)),
    glyphBox,
    usageBox,
    compareBox);

  const toolbar = h("div", { class: "toolbar" },
    h("label", { class: "field-group" }, h("span", { class: "meta" }, t("preview.sample")), sampleSelect),
    h("label", { class: "field-group" }, h("span", { class: "meta" }, t("preview.size")), sizeSelect),
    compares.el, linesMenu.el,
    h("span", { class: "view-group" }, textButton, drawButton, glyphsButton, usageButton));
  const stage = h("div", { class: "stage" }, bar, sample, desk.el);
  const canvas = h("main", { class: "canvas" }, banner, stage, guidesControl);

  const lineText = () => store.get().text ?? SAMPLES[store.get().sample].line;
  const sampleText = () => oneLine(store.get()) + SAMPLES[store.get().sample].paragraph;
  const fillText = () => {
    const s = store.get();
    const text = lineText();
    if (document.activeElement !== main && main.textContent !== text) main.textContent = text;
    measure.textContent = text;
    for (const line of waterfall) line.textContent = text;
    paragraph.textContent = SAMPLES[s.sample].paragraph;
    source.textContent = SAMPLES[s.sample].source;
    source.hidden = !SAMPLES[s.sample].source;
    // The language picks the font's own Turkish rules (dotted i, fi without the ligature).
    sample.lang = SAMPLES[s.sample].lang;
    if (s.text) ownText = s.text;
    sampleSelect.value = s.text === null ? s.sample : OWN;
    if (view === "usage") fillUsage();
    fillCompare();
  };
  // Two lines of 96 px need 211 px under the bars (214 px, and the fixed slider strip's 127 px up to 760 px wide).
  const shortWindow = window.matchMedia("(max-width: 760px) and (max-height: 551px), (min-width: 761px) and (max-height: 375px)");
  const fitMain = () => {
    const chosen = store.get().size, base = sizeFor(null, shortWindow.matches);
    const size = previewSize(chosen, base, main.clientWidth, measure.scrollWidth);
    main.style.setProperty("--size", `${size}px`);
  };
  const fillSize = () => {
    const chosen = store.get().size, auto = chosen === null && compact.matches;
    main.classList.toggle("is-fitted", auto);
    probe.hidden = !auto;
    measure.style.fontSize = `${sizeFor(null, shortWindow.matches)}px`;
    fitted.hidden = fitted.disabled = !compact.matches;
    sizeSelect.value = auto ? "" : String(sizeFor(chosen, shortWindow.matches));
    fitMain();
    showSize();
    fitCompare();
  };
  // On a phone Auto draws the line smaller (styles.css); the number says what shows.
  const showSize = () => { sizeNumber.textContent = String(Math.round(parseFloat(getComputedStyle(main).fontSize)) || sizeFor(store.get().size, shortWindow.matches)); };
  const fit = new ResizeObserver(fitMain);
  fit.observe(probe);
  fit.observe(measure);
  new ResizeObserver(showSize).observe(mainRow);
  // Each new axis value makes the browser lay out every line again, once per size: about 13 ms
  // for the whole sample against 5 ms for the main line (measured 22.11 on Roboto Flex and Fraunces).
  // While a slider moves, the main line follows every value and the smaller lines catch up
  // once it rests, so a drag stays inside one 60 fps frame.
  let rest = 0;
  const fillAxes = (now: boolean) => {
    const axes = drawnSettings(store.get());
    sample.style.setProperty("--features", featureSettings(store.get()));
    const { letterSpacing, wordSpacing, lineHeight } = spacingStyle(store.get(), standsInColumns(store.get().font));
    sample.style.setProperty("--tracking", letterSpacing);
    sample.style.setProperty("--word-spacing", wordSpacing);
    if (lineHeight) sample.style.setProperty("--leading", lineHeight);
    else sample.style.removeProperty("--leading");
    clearTimeout(rest);
    if (now) {
      main.style.removeProperty("--axes-moving");
      sample.style.setProperty("--axes", axes);
      setStatus();
      fitCompare();
    } else {
      main.style.setProperty("--axes-moving", axes);
      // Compare draws few lines, so they follow every value too.
      if (view === "compare") sample.style.setProperty("--axes", axes);
      rest = window.setTimeout(() => fillAxes(true), 150);
    }
  };

  // Each font on the way to the one that draws everything: the first look, the shipped file, the stretched
  // one, then those with axes of Fontbend's drawn. A later one never gives way to an earlier one.
  let shown = 0;
  const DRAWN = 4; // a font with other axes drawn takes the place of one
  const showFamily = (font: CatalogFont, rank: number, family: string) => {
    if (store.get().font !== font || rank < shown || (rank === shown && rank < DRAWN)) return false;
    shown = rank;
    sample.style.setProperty("--family", `"${family}"`);
    // Another font's letters stand at another height in a line that keeps its own, which no resize tells of.
    requestAnimationFrame(drawGuides);
    return true;
  };
  // Asked for once an axis Fontbend draws moves, as drawing takes seconds (core/previewFont); other axes start over.
  let drawnOn = "";
  const draw = (moved: boolean) => {
    const s = store.get(), font = s.font, tags = drawnNow(s), family = drawnFamily(font, tags);
    if (tags.length && family !== drawnOn) { drawnOn = family; drawing = NOT_DRAWN; }
    const next = stepDrawing(drawing, { type: "settings", wanted: tags.length > 0, drawnMoved: moved });
    if (next === drawing) return;
    const started = drawing = next;
    setStatus();
    loadDrawn(font, tags).then(() => {
      if (drawing !== started) return;
      drawing = stepDrawing(drawing, { type: "done" });
      if (showFamily(font, DRAWN, family)) fillAxes(true);
      setStatus();
    }, (e: unknown) => {
      if (drawing !== started) return;
      drawing = stepDrawing(drawing, { type: "failed", final: e instanceof StretchError });
      setStatus();
    });
  };

  // A font can take half a minute on a slow line, so while it comes a bar over the sample fills and the status
  // says how many megabytes have come and, once the speed can be told, about how long the rest takes (design S9 V3).
  // The first look and the font itself come one after the other and count as one wait. The time left is told from
  // the speed of the font itself, as the first look shares the line with the page's own files (told 112 s where
  // 36 s were left at 50 KB/s, measured 11.12).
  let share: number | null = null, since: number | null = null, from = 0;
  const got = { first: 0, firstSize: 0, whole: 0 };
  const loadingStatus = (font: CatalogFont) => {
    bar.hidden = share === null || shown > 1;
    if (share === null) return shown === 1 ? t("preview.firstLook") : t("preview.loading", { family: font.family });
    bar.style.setProperty("--share", String(share));
    const a = arrival(got.firstSize + font.files.upright.bytes, share, from, since === null ? 0 : performance.now() - since);
    const vars = { family: font.family, got: num(a.got, 1, 1), total: num(a.total, 1, 1),
      left: a.secondsLeft === null ? "" : a.secondsLeft >= 120 ? t("preview.minutes", { n: a.secondsLeft / 60 }) : t("preview.seconds", { n: a.secondsLeft }) };
    if (shown === 1) return t(a.secondsLeft === null ? "preview.firstLookShare" : "preview.firstLookLeft", vars);
    return t(a.secondsLeft === null ? "preview.loadingShare" : "preview.loadingLeft", vars);
  };
  let stops: (() => void)[] = [];
  let turns = 0;
  // Each whole percent more is told.
  const heard = (font: CatalogFont, turn: number) => {
    if (turn !== turns || shown > 1) return;
    const now = (got.first + got.whole) / (got.firstSize + font.files.upright.bytes);
    if (since === null && got.whole > 0) { since = performance.now(); from = now; }
    if (share !== null && Math.floor(now * 100) === Math.floor(share * 100)) return;
    share = now;
    setStatus(loadingStatus(font));
  };
  // Shown only while the sample waits and its text is all in the first look's letters.
  const showFirstLook = (font: CatalogFont & { firstLook: { path: string } }, turn: number) => {
    const loaded = loadFirstLook(font);
    stops.push(onArrival(font.firstLook.path, (n, size) => {
      got.first = n;
      got.firstSize = size;
      heard(font, turn);
    }));
    return loaded.then(() => {
      if (turn !== turns || !canvas.classList.contains("is-loading") || !firstLookDraws(font, sampleText()) || !showFamily(font, 1, firstLookFamily(font))) return;
      canvas.classList.remove("is-loading");
      setStatus(loadingStatus(font));
    });
  };
  // The sample stays hidden until its font has arrived, so a fallback font is never shown as the user's font.
  function show() {
    const font = store.get().font, turn = ++turns;
    shown = 0;
    share = since = null;
    got.first = got.firstSize = got.whole = 0;
    drawing = NOT_DRAWN;
    chars = null;
    canvas.classList.add("is-loading");
    canvas.classList.remove("is-failed");
    setStatus(loadingStatus(font));
    retry.hidden = true;
    stops.forEach((stop) => stop());
    stops = [];
    // The first look, the letters of the samples, comes first and alone, so it does not share a slow line with
    // the font itself; it shows only when it draws every letter of the text.
    const first = firstLookDraws(font, sampleText()) ? showFirstLook(font, turn).catch(() => { /* the font itself still comes */ }) : Promise.resolve();
    void first.then(() => {
      if (turn === turns) whole(font, turn);
    });
    draw(false);
  }
  // The font itself, as it ships, then stretched.
  function whole(font: CatalogFont, turn: number) {
    const loaded = loadPreview(font);
    stops.push(onArrival(font.files.upright.path, (n) => {
      got.whole = n;
      heard(font, turn);
    }));
    loaded.then(() => {
      if (store.get().font !== font) return;
      // Back on a font whose Serifs or Softness were drawn before, those letters are here first and stay.
      showFamily(font, 2, previewFamily(font));
      canvas.classList.remove("is-loading");
      bar.hidden = true;
      setStatus("");
      fontChars(font).then((c) => {
        if (store.get().font !== font) return;
        chars = c;
        fitSample();
        fillGlyphs();
        // Only now is it known whether the font's space keeps its width.
        if (store.get().settings.wordSpacing) fillAxes(true);
      }, () => { /* unread: the sample stays as it is */ });
      // The shipped font shows at once; the stretched one, which can also draw values past the
      // font's own range and Width and Slant the font lacks, takes its place when ready (0.7 s
      // for Fraunces, 4 s for Recursive, measured 23.11).
      Promise.all([loadStretched(font), loadStems(font)]).then(() => {
        if (store.get().font !== font) return;
        showFamily(font, 3, stretchedFamily(font));
        // Width the font lacks is balanced by weight once H can be read (ui/drawn.ts).
        fillAxes(true);
      }, () => {
        if (store.get().font === font) setStatus(t("preview.noStretch", { family: font.family }));
      });
    }, () => {
      if (store.get().font !== font) return;
      canvas.classList.replace("is-loading", "is-failed");
      bar.hidden = true;
      setStatus(t("preview.loadFailed", { family: font.family }));
      retry.hidden = false;
    });
  }

  fillText(); fillSize(); fillAxes(true); show(); fillEffect();
  shortWindow.addEventListener("change", fillSize);
  compact.addEventListener("change", () => {
    named = namesInput.checked = guideNames(savedNames, compact.matches);
    showGuides();
    fillSize();
    drawGuides();
  });
  store.subscribe((now, before) => {
    if (now.font !== before.font) show();
    if (now.sample !== before.sample || now.text !== before.text) {
      fillText();
      // A letter the first look lacks would show in another font: the sample waits for the font itself, and the
      // first look comes back once the text is all in its letters again.
      if (shown === 1 && !firstLookDraws(now.font, sampleText())) {
        shown = 0;
        canvas.classList.add("is-loading");
        setStatus(loadingStatus(now.font));
      } else {
        if (shown === 0 && firstLookDraws(now.font, sampleText())) void showFirstLook(now.font, turns).catch(() => { /* the font itself still comes */ });
        setStatus();
      }
    }
    if (now.sample !== before.sample) fitSample();
    if (now.size !== before.size) fillSize();
    if ((now.settings.effect || before.settings.effect) && (now.font !== before.font || now.settings !== before.settings || now.sample !== before.sample || now.text !== before.text)) fillEffect();
    if (now.font !== before.font) fillAxes(true);
    else if (now.settings !== before.settings) fillAxes(false);
    if (now.font === before.font && now.settings !== before.settings) draw(drawnMoved(before, now));
    if (now.font !== before.font) guideFont(now.font);
    // A slider moved with only the original on show would seem to do nothing.
    if (compare === "original" && (now.font !== before.font || now.settings !== before.settings)) setCompare("off");
    if (now !== before) requestAnimationFrame(() => { drawGuides(); drawGhost(); });
    // The poster's word fits again once the letters change width.
    if (now.font !== before.font) fillCompare();
    if (view === "usage" && (now.font !== before.font || now.settings !== before.settings)) fillUsage();
  });
  guideFont(store.get().font);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => { drawGuides(); drawGhost(); }).observe(mainRow);
    new ResizeObserver(() => fitCompare()).observe(compareBox);
    new ResizeObserver(() => stage.style.setProperty("--step-width", `${guidesControl.offsetWidth}px`)).observe(guidesControl);
  }
  return { canvas, line: main, toolbar, status: statusRow, guides: guidesControl, openDraw: () => { if (view !== "draw") setView("draw"); }, closeDraw: () => { if (view === "draw") setView("sample"); } };
}
