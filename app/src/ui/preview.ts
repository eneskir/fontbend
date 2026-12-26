import { codeName, glyphList } from "../core/glyphs";
import { arrival } from "../core/arrival";
import type { CatalogFont } from "../core/catalog";
import { drawingNote, NOT_DRAWN, stepDrawing, type Drawing } from "../core/drawing";
import { drawnMoved, featureSettings, movesDrawn, resetAxes, setKern, sizeFor, spacingStyle, type EditorState } from "../core/editor";
import { KERN_RANGE, kernRoom, pairChars } from "../core/kern";
import { breakNotice, breakText, changeList, hasChanges, measuredLabels, stemWidth } from "../core/summary";
import { heightsOf, type Heights } from "../core/metrics";
import { firstLookDraws, missingLetters, oneLine, SAMPLES, SAMPLE_IDS, SIZES, WATERFALL, type SampleId } from "../core/samples";
import { num, t, type Key } from "../i18n";
import { BLANK_SHA256 } from "../core/blank";
import { baseFont } from "../core/mixing";
import type { Store } from "../store";
import type { Opened } from "./asOpened";
import type { DrawView } from "./drawView";
import { compareButton, compareLearned, comparing, onCompare } from "./compare";
import { h, typedText } from "./dom";
import { drawnSettings, drawnValues, letterH, loadStems } from "./drawn";
import { stretchedFont } from "./faces";
import { effectFace } from "./effectFace";
import { drawnFamily, firstLookFamily, fontChars, fontTaken, loadDrawn, loadFirstLook, loadPreview, loadStretched, onArrival, previewFamily, standsInColumns, StretchError, stretchedFamily } from "./faces";

/** The first row of the list of samples. */
const OWN = "own";

/** The centre: the sample at the chosen size, smaller sizes under it, then a paragraph. `banner` sits over the sample. */
/** The canvas, its controls for the app's top bar, and its status line for the bar at the foot. */
export function preview(store: Store, opened: Opened, banner: HTMLElement, desk: DrawView, viewed: (draw: boolean) => void, pick: (char: string) => void): { readonly canvas: HTMLElement; readonly toolbar: HTMLElement; readonly status: HTMLElement; readonly guides: HTMLElement; readonly openDraw: () => void; readonly closeDraw: () => void } {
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
    if (sampleSelect.value !== OWN) return store.update((s) => ({ ...s, sample: sampleSelect.value as SampleId, text: null }));
    // What the user typed last, else the line as it is, picked whole so the first key replaces it.
    store.update((s) => ({ ...s, text: ownText ?? lineText() }));
    // Only the sample's line can be typed in.
    if (view !== "sample") setView("sample");
    main.focus();
    getSelection()?.selectAllChildren(main);
  } },
    h("option", { value: OWN }, t("sample.own")),
    ...SAMPLE_IDS.map((id) => h("option", { value: id }, t(`sample.${id}`))));
  const sizeSelect = h("select", { class: "select", "aria-label": t("preview.size"), onchange: () => store.update((s) => ({ ...s, size: Number(sizeSelect.value) })) },
    ...SIZES.map((px) => h("option", { value: px }, t("preview.px", { n: px }))));

  const main = h("p", { class: "line is-main", contenteditable: "true", spellcheck: "false", "aria-label": t("preview.textLabel") });
  // Plain text alone: Enter puts in a line break, and what is pasted leaves its look behind. A browser without it edits as before.
  try { main.contentEditable = "plaintext-only"; } catch { /* "true" stays */ }
  main.addEventListener("input", () => store.update((s) => ({ ...s, text: typedText(main) })));
  // Alt with ← or → at the caret between two characters: their room 10 units narrower or wider, 50 with Shift (core/kern).
  let kernDraft: { pair: string; room: number } | null = null, kernTimer = 0;
  main.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const sel = getSelection();
    if (!sel?.isCollapsed || !sel.anchorNode || !main.contains(sel.anchorNode)) return;
    const range = document.createRange();
    range.setStart(main, 0);
    range.setEnd(sel.anchorNode, sel.anchorOffset);
    const before = [...range.toString()], after = [...(main.textContent ?? "").slice(range.toString().length)];
    const pair = (before.at(-1) ?? "") + (after[0] ?? "");
    if (!pairChars(pair)) return;
    // Alt with an arrow is also the browser's Back and Forward.
    e.preventDefault();
    const step = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 50 : 10);
    const room = (kernDraft?.pair === pair ? kernDraft.room : kernRoom(store.get().settings.kerns, store.get().settings.pairing.accents, ...pairChars(pair)!)) + step;
    kernDraft = { pair, room: Math.min(KERN_RANGE.max, Math.max(KERN_RANGE.min, room)) };
    clearTimeout(kernTimer);
    const d = kernDraft;
    kernTimer = window.setTimeout(() => { kernDraft = null; store.update((s) => setKern(s, d.pair, d.room)); }, 150);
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
  // The two measured labels after the list of changes (design S5 V7).
  const labels = h("span", { class: "status-labels" });
  const breaks = h("span", {});
  const fallbackNote = h("span", {});
  // How to use the compare button (design S1 V3), which has no words of its own. Until it has been held once the hint
  // stands where the measured labels go, so the row does not grow and the sample does not move.
  const compareHint = h("span", { class: "status-hint" }, t("preview.compareHint"));
  // The sample line once more at 64 px, in the user's values and the original's, to compare their widths.
  const yours = h("span", {}), original = h("span", {});
  const measure = h("div", { class: "measure", "aria-hidden": "true" }, yours, original);
  // H as the stretched font draws it: its stem says how thick the strokes got.
  const strokeRatio = (s: ReturnType<Store["get"]>) => {
    const H = letterH(s.font);
    if (!H) return null;
    const before = stemWidth(H({})), after = stemWidth(H(drawnValues(s)));
    return before && after && after > 0 ? after / before : null;
  };

  // Loading the font wins, then drawing Serifs and Softness. Otherwise: what the changes did (or a
  // hint while there are none), then where letters start to break if a value has passed that point.
  let loadMessage = "";
  // Serifs and Softness of the font on show (core/drawing).
  let drawing: Drawing = NOT_DRAWN;
  /** A blank alphabet has a box for every letter; only the drawn ones are there. */
  const undrawn = (s: EditorState) => !s.settings.kit && baseFont(s.font).local?.sha256 === BLANK_SHA256;
  /** The letters of the user's own text the font has no shape for, which the sample shows as boxes or in another font. */
  const lostLetters = (s: EditorState): string[] => {
    const has = chars, blank = undrawn(s);
    return s.text === null || !has ? [] : [...new Set(s.text)].filter((c) => /\S/u.test(c) && !(blank ? c in s.settings.drawings : has.has(c.codePointAt(0)!)));
  };
  const lostNote = h("span", { class: "status-lost" });
  const setStatus = (message = loadMessage) => {
    loadMessage = message;
    if (view === "draw") return status.replaceChildren(desk.line);
    const s = store.get();
    const note = drawingNote(drawing, movesDrawn(s));
    const drawMessage = note ? t(note === "drawing" ? "preview.drawing" : "preview.noDraw", { family: s.font.family }) : "";
    if (loadMessage || drawMessage) { status.textContent = loadMessage || drawMessage; return; }
    if (comparing()) { status.textContent = t("preview.comparing", { family: s.font.family }); return; }
    const broken = breakNotice(s);
    labels.replaceChildren();
    // Only the sample's own line can be typed into, and an alphabet made from sliders has no original to go back to.
    const kit = !!s.settings.kit;
    if (!hasChanges(s)) result.textContent = t("preview.asDesigned", { family: s.font.family }) + (view === "sample" ? ` ${t("preview.typeHint")}` : "");
    else {
      result.textContent = changeList(s);
      original.style.fontVariationSettings = s.font.axes.map((a) => `"${a.tag}" ${a.default}`).join(", ");
      const base = original.getBoundingClientRect().width;
      const ratio = base > 0 ? yours.getBoundingClientRect().width / base : 1;
      // Past a break point the stem of H may be one of the strokes that turned inside out.
      // A space before each label, so a screen reader says them apart from the list and each other.
      if (compareLearned() && !kit) labels.replaceChildren(...measuredLabels(ratio, broken ? null : strokeRatio(s)).flatMap((text) => [" ", h("span", { class: "status-label" }, text)]));
    }
    breaks.textContent = broken ? ` ${breakText(broken)}` : "";
    const lost = lostLetters(s), blank = undrawn(s);
    lostNote.textContent = lost.length ? ` ${t(blank ? "preview.notDrawn" : "preview.notInFont", { letters: lost.slice(0, 12).join(" ") + (lost.length > 12 ? " …" : "") })}` : "";
    fallbackNote.textContent = fellBack ? ` ${t("preview.sampleFallback", { family: s.font.family, sample: t(`sample.${fellBack}`) })}` : "";
    const hint = hasChanges(s) && !compareLearned() && !kit;
    status.replaceChildren(result, ...(hint ? [" ", compareHint] : [labels]), breaks, fallbackNote, lostNote);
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
  // While held the row keeps the height it had, so the sample stays put and only its letters change.
  const statusRow = h("div", { class: "status-row" }, status, retry);
  onCompare((on) => {
    statusRow.style.minHeight = on ? `${statusRow.getBoundingClientRect().height}px` : "";
    setStatus();
  });

  // Glyphs: every character the font draws, in its settings, in place of the sample lines; a click copies one.
  const glyphGrid = h("div", { class: "glyph-grid" });
  const glyphNote = h("p", { class: "meta glyph-note" }, t("preview.glyphsHint"));
  // A dot marks each character that comes from another font (core/mixing), with the font named in its label.
  const takenNote = h("p", { class: "meta glyph-note is-taken", hidden: true }, t("preview.glyphsTaken"));
  const glyphBox = h("div", { class: "glyphs", hidden: true }, glyphNote, takenNote, glyphGrid);
  let gridOf: ReadonlySet<number> | null = null;
  const fillGlyphs = () => {
    if (glyphBox.hidden || !chars || gridOf === chars) return;
    gridOf = chars;
    const s = store.get(), blank = undrawn(s);
    glyphGrid.replaceChildren(...glyphList(chars).map((c) => {
      const ch = String.fromCodePoint(c);
      return h("button", { class: blank && !(ch in s.settings.drawings) ? "glyph is-undrawn" : "glyph", type: "button", title: codeName(c), "aria-label": `${ch} ${codeName(c)}` }, ch);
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
  glyphGrid.addEventListener("click", (e) => {
    const cell = (e.target as Element).closest<HTMLElement>(".glyph");
    if (!cell) return;
    pick(cell.textContent ?? "");
    void navigator.clipboard.writeText(cell.textContent ?? "").then(() => {
      glyphNote.textContent = t("preview.glyphCopied", { char: cell.textContent ?? "", code: cell.title });
    }, () => { /* the browser refused the clipboard: nothing was copied */ });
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
  const fillCompare = () => {
    if (compareBox.hidden) return;
    // The font without the letters, drawings and pairs the user changed, which are in the font file itself.
    const own = baseFont(store.get().font).local?.sha256 === BLANK_SHA256, designed = () => (own ? opened.get() : resetAxes(store.get())), original = designed();
    for (const line of [...originalLines, ...yourLines]) line.textContent = lineText();
    for (const label of originalLabels) label.textContent = own ? t("preview.opened") : t("preview.original", { family: original.font.family });
    compareGrid.style.setProperty("--original-family", `"${stretchedFamily(original.font)}", "${previewFamily(original.font)}"`);
    compareGrid.style.setProperty("--original-axes", drawnSettings(original));
    fitCompare();
    // Never another font under the original's name: its lines wait for it.
    compareGrid.classList.add("is-waiting");
    loadPreview(original.font).then(() => {
      if (designed().font.id !== original.font.id) return;
      compareGrid.classList.remove("is-waiting");
      fitCompare();
    }, () => { /* the status line says the font did not load */ });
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
  // The sample, Draw, Glyphs, In use or Compare; a view's button pressed again goes back to the sample.
  type View = "sample" | "draw" | "glyphs" | "usage" | "compare";
  let view: View = "sample";
  const setView = (next: View) => {
    const from = view;
    view = view === next ? "sample" : next;
    desk.show(view === "draw");
    stage.classList.toggle("is-draw", view === "draw");
    drawButton.setAttribute("aria-pressed", String(view === "draw"));
    glyphBox.hidden = view !== "glyphs";
    usageBox.hidden = view !== "usage";
    compareBox.hidden = view !== "compare";
    sample.classList.toggle("is-glyphs", view !== "sample");
    glyphsButton.setAttribute("aria-pressed", String(view === "glyphs"));
    usageButton.setAttribute("aria-pressed", String(view === "usage"));
    compareViewButton.setAttribute("aria-pressed", String(view === "compare"));
    glyphNote.textContent = t("preview.glyphsHint");
    fillGlyphs();
    if (view === "usage") fillUsage();
    fillCompare();
    fillEffect();
    guidesControl.hidden = view !== "sample" && view !== "draw";
    drawGuides();
    if ((from === "draw") !== (view === "draw")) viewed(view === "draw");
    setStatus();
  };
  // Each has an icon for a top bar too short for its word (ui/appBar.ts).
  const viewButton = (to: Exclude<View, "sample">, label: Key) => h("button", { class: "text-button", type: "button", title: t(label), "aria-pressed": "false", onclick: () => setView(to) },
    h("span", { class: `icon icon-${to}`, "aria-hidden": "true" }), h("span", { class: "view-word" }, t(label)));
  const drawButton = viewButton("draw", "preview.draw");
  const glyphsButton = viewButton("glyphs", "preview.glyphs");
  const usageButton = viewButton("usage", "preview.inUse");
  const compareViewButton = viewButton("compare", "preview.compareView");

  // Metric guides: lines on the main line where its letters reach (core/metrics), always there and following every
  // change; how strongly they show is the user's (0 hides them), kept between visits (design 19.12).
  const guides = h("div", { class: "guides", "aria-hidden": "true", hidden: true });
  const heights = new Map<string, ((values: Readonly<Record<string, number>>) => Heights) | null>();
  const GUIDES = [
    ["ascender", "axis.YTAS"], ["capHeight", "axis.YTUC"], ["xHeight", "axis.YTLC"], ["baseline", "preview.baseline"], ["descender", "axis.YTDE"],
  ] as const;
  const GUIDE_KEY = "fontbend.guideOpacity";
  let opacity = (() => { try { const v = Number(localStorage.getItem(GUIDE_KEY) ?? 50); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 50; } catch { return 50; } })();
  const opacityInput = h("input", { type: "range", class: "guide-opacity", min: "0", max: "100", step: "5", value: String(opacity), "aria-label": t("preview.guidesOpacity"),
    oninput: () => {
      opacity = Number(opacityInput.value);
      showGuides();
      try { localStorage.setItem(GUIDE_KEY, String(opacity)); } catch { /* kept until the page closes */ }
      drawGuides();
    } }) as HTMLInputElement;
  // The sample and the Draw view read them from the canvas.
  const showGuides = () => { document.documentElement.style.setProperty("--guides", String(opacity / 100)); document.documentElement.toggleAttribute("data-no-names", !named); };
  // The line names have a switch of their own beside the slider, kept between visits too (design 20.12).
  const NAMES_KEY = "fontbend.guideNames";
  let named = (() => { try { return localStorage.getItem(NAMES_KEY) !== "off"; } catch { return true; } })();
  const namesButton = h("button", { class: "chip guide-names", type: "button", "aria-pressed": String(named),
    onclick: () => {
      named = !named;
      namesButton.setAttribute("aria-pressed", String(named));
      showGuides();
      try { localStorage.setItem(NAMES_KEY, named ? "on" : "off"); } catch { /* kept until the page closes */ }
      drawGuides();
    } }, t("preview.guideNames"));
  const guideRow = h("div", { class: "guide-row" },
    h("label", { class: "guide-strength", title: t("preview.guidesOpacity") }, h("span", { class: "meta" }, t("preview.guides")), opacityInput), namesButton);
  const guidesControl = h("div", { class: "guide-control" }, h("div", { class: "guide-slide" }, guideRow));
  // Folded, the step in the canvas's corner is its arrow alone; open on the first visit, then as it was left (design 24.12).
  const FOLD_KEY = "fontbend.viewOptions";
  let folded = (() => { try { return localStorage.getItem(FOLD_KEY) === "off"; } catch { return false; } })();
  const foldButton = h("button", { class: "guide-grip", type: "button", onclick: () => {
    folded = !folded;
    try { localStorage.setItem(FOLD_KEY, folded ? "off" : "on"); } catch { /* kept until the page closes */ }
    showFold();
  } });
  const showFold = () => {
    const label = t(folded ? "preview.optionsShow" : "preview.optionsHide");
    guidesControl.classList.toggle("is-folded", folded);
    foldButton.title = label;
    foldButton.setAttribute("aria-label", label);
  };
  guidesControl.append(foldButton);
  showFold();
  // Every name always shows at the right end over its line, behind the text: a letter covers a name, never the
  // other way round. Names of lines closer than a name's height are pushed apart, in line order.
  const NAME = 16;
  showGuides();
  const drawGuides = () => {
    const s = store.get(), at = heights.get(s.font.id);
    guides.hidden = opacity === 0 || !at || view !== "sample";
    if (guides.hidden || !at) return;
    const hs = at(drawnValues(s)), px = parseFloat(getComputedStyle(main).fontSize);
    const row = mainRow.getBoundingClientRect(), base = baselineMark.getBoundingClientRect().bottom - row.top;
    const box = main.getBoundingClientRect();
    guides.style.left = `${box.left - row.left}px`;
    const levels = GUIDES.flatMap(([key, label]) => {
      const units = key === "baseline" ? 0 : hs[key];
      return units === null ? [] : [{ y: base - (units / hs.em) * px, label }];
    }).sort((a, b) => a.y - b.y);
    let taken = -Infinity;
    const names = named ? levels.map(({ y, label }) => {
      taken = Math.max(y, taken + NAME);
      return h("span", { class: "guide-name meta", style: `top: ${(taken - NAME).toFixed(1)}px` }, t(label));
    }) : [];
    guides.replaceChildren(...levels.map(({ y }) => h("div", { class: "guide", style: `top: ${y.toFixed(1)}px` })), ...names);
  };
  const guideFont = (font: CatalogFont) => {
    if (heights.has(font.id)) return drawGuides();
    heights.set(font.id, null);
    stretchedFont(font).then((b) => { heights.set(font.id, heightsOf(new Uint8Array(b))); drawGuides(); }, () => { /* no guides for a font that would not stretch */ });
  };
  const mainRow = h("div", { class: "row is-main-row" }, mainSize, main, guides);

  const sample = h("div", { class: "sample" },
    mainRow,
    ...waterfall.map((line, i) => h("div", { class: "row" }, h("span", { class: "size meta" }, String(WATERFALL[i])), line)),
    h("div", { class: "row" }, h("span", { class: "size meta" }, "16"), h("div", {}, paragraph, source)),
    glyphBox,
    usageBox,
    compareBox,
    measure);

  const toolbar = h("div", { class: "toolbar" },
    h("label", { class: "field-group" }, h("span", { class: "meta" }, t("preview.sample")), sampleSelect),
    h("label", { class: "field-group" }, h("span", { class: "meta" }, t("preview.size")), sizeSelect),
    h("span", { class: "view-group" }, drawButton, glyphsButton, usageButton, compareViewButton),
    compareButton(store));
  const stage = h("div", { class: "stage" }, bar, sample, desk.el);
  const canvas = h("main", { class: "canvas" }, banner, stage, guidesControl);

  const lineText = () => store.get().text ?? SAMPLES[store.get().sample].line;
  const sampleText = () => oneLine(store.get()) + SAMPLES[store.get().sample].paragraph;
  const fillText = () => {
    const s = store.get();
    const text = lineText();
    if (document.activeElement !== main && main.textContent !== text) main.textContent = text;
    for (const line of waterfall) line.textContent = text;
    yours.textContent = original.textContent = text;
    paragraph.textContent = SAMPLES[s.sample].paragraph;
    source.textContent = SAMPLES[s.sample].source;
    source.hidden = !SAMPLES[s.sample].source;
    // The language picks the font's own Turkish rules (dotted i, fi without the ligature).
    sample.lang = SAMPLES[s.sample].lang;
    if (s.text !== null) ownText = s.text;
    sampleSelect.value = s.text === null ? s.sample : OWN;
    if (view === "usage") fillUsage();
    fillCompare();
  };
  // Two lines of 96 px need 211 px under the bars (214 px, and the fixed slider strip's 127 px up to 760 px wide).
  const shortWindow = window.matchMedia("(max-width: 760px) and (max-height: 551px), (min-width: 761px) and (max-height: 375px)");
  const fillSize = () => {
    const size = sizeFor(store.get().size, shortWindow.matches);
    main.style.setProperty("--size", `${size}px`);
    sizeNumber.textContent = String(size);
    sizeSelect.value = String(size);
    fitCompare();
  };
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
  // one, then the one with Serifs and Softness drawn. A later one never gives way to an earlier one.
  let shown = 0;
  const showFamily = (font: CatalogFont, rank: number, family: string) => {
    if (store.get().font !== font || rank <= shown) return false;
    shown = rank;
    sample.style.setProperty("--family", `"${family}"`);
    // Another font's letters stand at another height in a line that keeps its own, which no resize tells of.
    requestAnimationFrame(drawGuides);
    return true;
  };
  // Asked for once Serifs or Softness moves, as drawing them takes seconds (core/previewFont).
  const draw = (moved: boolean) => {
    const s = store.get(), font = s.font;
    const next = stepDrawing(drawing, { type: "settings", wanted: movesDrawn(s), drawnMoved: moved });
    if (next === drawing) return;
    const started = drawing = next;
    setStatus();
    loadDrawn(font).then(() => {
      if (drawing !== started) return;
      drawing = stepDrawing(drawing, { type: "done" });
      if (showFamily(font, 4, drawnFamily(font))) fillAxes(true);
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
    if (now.settings.effect || before.settings.effect) fillEffect();
    if (now.font !== before.font) fillAxes(true);
    else if (now.settings !== before.settings) fillAxes(false);
    if (now.font === before.font && now.settings !== before.settings) draw(drawnMoved(before, now));
    if (now.font !== before.font) guideFont(now.font); else if (now.settings !== before.settings || now.size !== before.size) requestAnimationFrame(drawGuides);
    // The poster's word fits again once the letters change width.
    if (now.font !== before.font) fillCompare();
    if (view === "usage" && (now.font !== before.font || now.settings !== before.settings)) fillUsage();
  });
  guideFont(store.get().font);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(() => drawGuides()).observe(mainRow);
    new ResizeObserver(() => fitCompare()).observe(compareBox);
    new ResizeObserver(() => stage.style.setProperty("--step-width", `${guidesControl.offsetWidth}px`)).observe(guidesControl);
  }
  return { canvas, toolbar, status: statusRow, guides: guideRow, openDraw: () => { if (view !== "draw") setView("draw"); }, closeDraw: () => { if (view === "draw") setView("sample"); } };
}
