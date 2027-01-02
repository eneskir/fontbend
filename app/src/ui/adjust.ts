import { DOTG, DOTP, DOTS, DOTZ } from "../core/axis";
import type { Catalog } from "../core/catalog";
import { applyStart, startOf, startsFor, type StartId } from "../core/starts";
import { linkText } from "../core/link";
import { LETTERS_NAMED } from "../core/summary";
import { surprise, surpriseAxes } from "../core/surprise";
import { exploreMenu } from "./explore";
import { handwritingRow } from "./handwriting";
import { menuButton } from "./menu";
import { axisValue, isOwnAlphabet, keepFontOptions, resetSettings, sameWork, setAxis, setItalic, setLeading, setDrawing, setEffect, setFigures, setKern, setOneWidth, setMix, setOption, setPairing, setTracking, setTweak, setWordSpacing, featureSettings, pictured, spacingStyle, wordSpacingShare, type EditorState } from "../core/editor";
import { drawable, PRIVATE_USE, PRIVATE_USE_END, charName, charOfFile, composed, type Drawings } from "../core/draw";
import { BLANK_CHARS, BLANK_SHA256 } from "../core/blank";
import { TEXT } from "../core/colour";
import { type Effect, EFFECT_IDS, type EffectId, EFFECTS, inColours, leastOf, STARTING_COLOURS, startingEffect } from "../core/effects";
import { fitOutline } from "../core/svg";
import { KERN_RANGE, kernRoom, pairChars, type Pairing } from "../core/kern";
import { heightsOf } from "../core/metrics";
import { begunEmpty, lackedLetters } from "../core/fromBlank";
import { NO_TWEAK, TWEAKABLE, TWEAK_RANGE, type Tweak } from "../core/tweak";
import { MIXABLE, baseFont, withOwn } from "../core/mixing";
import { uprightFont } from "../core/italic";
import { LEADING, TRACKING, WORD_SPACING, fontLeading, inColumns } from "../core/spacing";
import { readTables } from "../core/sfnt";
import { letterOptions, type LetterOption } from "../core/options";
import { figureOffer } from "../core/figures";
import { oneWidthOffer } from "../core/oneWidth";
import { axisCode, axisLabel, bigSliders, cardAxis, fontAxes, heightAxes } from "../core/sliders";
import { num, t, tn, type Key } from "../i18n";
import type { Store } from "../store";
import { alphabetSection } from "./alphabet";
import { h, tabArrows } from "./dom";
import { afterPause } from "./pause";
import { slider, type Slider } from "./slider";
import { drawnSettings, loadStems } from "./drawn";
import { effectFace } from "./effectFace";
import { codingSection } from "./coding";
import { noScripts, scriptsSection } from "./scripts";
import { donorFonts, donorOptions, onLibrary } from "./library";
import { livingSection } from "./living";
import { fontBytes, fontChars, fontPaired, fontUneven, hasLetterDots, loadPreview, previewFamily, sampleFamilies } from "./faces";
import { unevenList } from "./uneven";

const FOLDS_KEY = "fontbend.openSections";

/**
 * The panel's lower sections fold to their title (design 19.12), so the big sliders and their legend stay in view;
 * which ones are open is kept between visits. A section's title becomes the button that opens it. The quick starts are
 * for a first visit, so they start open; closed by the user, their name is kept with a minus.
 */
const OPEN_AT_FIRST = new Set(["starts", "alphabet"]);
function foldable(sections: readonly (readonly [HTMLElement, string])[]): HTMLElement[] {
  const open = new Set<string>((() => { try { const v: unknown = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } })());
  return sections.map(([box, name]) => {
    const title = box.querySelector<HTMLElement>(".panel-head.is-sub > h3")!;
    const body = `section-${name}`;
    const button = h("button", { class: "fold-button", type: "button", "aria-controls": body }, ...title.childNodes);
    title.replaceChildren(button);
    const rest = h("div", { class: "fold-body", id: body }, ...[...box.children].filter((c) => !c.contains(title)));
    box.append(rest);
    box.classList.add("section");
    const key = OPEN_AT_FIRST.has(name) ? `-${name}` : name;
    const show = () => {
      const on = open.has(key) !== OPEN_AT_FIRST.has(name);
      rest.hidden = !on;
      button.setAttribute("aria-expanded", String(on));
    };
    button.addEventListener("click", () => {
      if (open.has(key)) open.delete(key); else open.add(key);
      try { localStorage.setItem(FOLDS_KEY, JSON.stringify([...open])); } catch { /* kept until the page closes */ }
      show();
    });
    show();
    return box;
  });
}

/** The right panel: the big sliders (core/sliders), then the font's other axes. */
export function adjustPanel(store: Store, catalog: Catalog): { el: HTMLElement; focusSliders: () => void; openScripts(): Promise<"has" | "needsLatin" | null> } {
  const reset = h("button", { class: "text-button", type: "button", onclick: () => store.update(resetSettings) });
  // New values inside the range where no letter breaks (core/surprise); Undo takes them back.
  // The sliders Surprise leaves where they are, by tag, kept across fonts and visits; chosen in a menu beside it.
  const KEPT_KEY = "fontbend.surpriseKept";
  const kept = new Set<string>((() => { try { const v: unknown = JSON.parse(localStorage.getItem(KEPT_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } })());
  const surpriseButton = h("button", { class: "text-button", type: "button", onclick: () => store.update((s) => surprise(s, Math.random, kept)) }, t("adjust.surprise"));
  const keptList = h("fieldset", { class: "menu-options" });
  const fillKept = () => {
    const s = store.get(), axes = surpriseAxes(s);
    surpriseButton.disabled = axes.every((a) => kept.has(a.tag));
    keptList.replaceChildren(h("legend", { class: "menu-legend meta" }, t("adjust.surpriseMoves")),
      ...axes.map((a) => h("label", { class: "menu-option" },
        h("input", { type: "checkbox", checked: !kept.has(a.tag), onchange: (e) => {
          if ((e.currentTarget as HTMLInputElement).checked) kept.delete(a.tag); else kept.add(a.tag);
          try { localStorage.setItem(KEPT_KEY, JSON.stringify([...kept])); } catch { /* kept until the page closes */ }
          surpriseButton.disabled = axes.every((x) => kept.has(x.tag));
        } }),
        h("span", { class: "menu-name" }, axisLabel(a.tag)))));
  };
  const surpriseMenu = menuButton("surprise-menu", t("adjust.surpriseMoves"),
    [h("span", { class: "visually-hidden" }, t("adjust.surpriseMoves"))], [keptList], "text-button has-caret is-caret-only");
  surpriseMenu.querySelector(".menu")!.addEventListener("beforetoggle", fillKept);
  const explore = exploreMenu(store, () => kept, () => document.querySelector<HTMLElement>(".line.is-main"));
  // The font's own italic file, for the fonts that ship one (core/italic).
  const italicBox = h("input", { type: "checkbox", class: "check", onchange: () => store.update((s) => setItalic(s, italicBox.checked)) }) as HTMLInputElement;
  const italicRow = h("label", { class: "option-row italic-row" }, italicBox, h("span", { class: "option-name" }, t("adjust.ownItalic")));
  const showItalic = () => {
    const s = store.get();
    italicRow.hidden = !uprightFont(baseFont(s.font)).files.italic;
    italicBox.checked = s.settings.italic;
  };
  // Quick starts (core/starts), each a tile with a few letters at its values, over the sliders it sets (design 22.12).
  const startsState = h("span", { class: "count" });
  const startGrid = h("div", { class: "start-grid" });
  const startsBox = h("div", { class: "starts" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("adjust.starts"), startsState)), startGrid);
  let startTiles: { id: StartId; tile: HTMLElement; letters: HTMLElement }[] = [];
  const buildStarts = () => {
    // The blank alphabet has its own (ui/alphabet.ts).
    startsBox.hidden = baseFont(store.get().font).local?.sha256 === BLANK_SHA256;
    if (startsBox.hidden) return;
    startTiles = startsFor(store.get()).map((id) => {
      const letters = h("span", { class: "start-letters", "aria-hidden": "true" }, "Agra");
      return { id, letters, tile: h("button", { class: "start", type: "button", onclick: () => store.update((s) => applyStart(s, id)) }, letters, h("span", { class: "start-name" }, t(`start.${id}`))) };
    });
    startGrid.replaceChildren(...startTiles.map(({ tile }) => tile));
    styleStarts();
    // A width the font lacks is balanced by weight once its letters can be measured (ui/drawn.ts).
    const { font } = store.get();
    loadStems(font).then(() => { if (store.get().font === font) styleStarts(); }, () => { /* the tiles stay unbalanced */ });
  };
  const styleStarts = () => {
    const s = store.get();
    for (const { id, letters } of startTiles) {
      const at = applyStart(s, id);
      letters.style.fontFamily = sampleFamilies(s);
      letters.style.fontVariationSettings = drawnSettings(at);
      letters.style.fontFeatureSettings = featureSettings(at) || "normal";
      letters.style.letterSpacing = spacingStyle(at).letterSpacing;
    }
  };
  const syncStarts = () => {
    const on = startOf(store.get());
    for (const { id, tile } of startTiles) tile.setAttribute("aria-pressed", String(id === on));
    startsState.textContent = on ? t(`start.${on}`) : "";
  };
  const big = h("div", { class: "big-sliders" });
  const axesCount = h("span", { class: "count" });
  const axesOwner = h("span", { class: "owner" });
  const axesTitle = h("h3", { class: "label" }, t("adjust.fontAxes"), axesCount);
  const axesHead = h("div", { class: "panel-head is-sub" }, axesTitle, axesOwner);
  const expert = h("div", { class: "axis-list" });
  const axesBox = h("div", { class: "own-axes" }, axesHead, expert);
  const heightList = h("div", { class: "axis-list" });
  const heightsBox = h("div", { class: "heights" }, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("adjust.heights"))), heightList);
  // What the ruler's marks mean; the red one only where a big slider has it.
  const mark = (cls: string, key: Key) => h("span", {}, h("i", { class: cls, "aria-hidden": "true" }), t(key));
  const breaks = mark("legend-break", "adjust.legendBreaks");
  const legend = h("p", { class: "slider-legend" }, mark("legend-original", "adjust.legendOriginal"), mark("legend-beyond", "adjust.legendBeyond"), breaks);
  // The legend waits behind an info button beside Surprise me, so a first look at the panel meets the sliders alone (design 20.12).
  const legendMenu = menuButton("legend-menu", t("adjust.legendTitle"),
    [h("span", { class: "icon icon-info", "aria-hidden": "true" }), h("span", { class: "visually-hidden" }, t("adjust.legendTitle"))],
    [h("p", { class: "meta menu-legend" }, t("adjust.legendTitle")), legend], "text-button info-button");
  legendMenu.querySelector("button")!.title = t("adjust.legendTitle");
  // Ctrl with an arrow key belongs to macOS there; Option does the same here (ui/slider.ts).
  const keys = h("p", { class: "meta slider-keys", id: "slider-keys" }, t("adjust.keys", { key: t(/Mac|iPhone|iPad/.test(navigator.platform) ? "key.option" : "key.ctrl") }));
  // Letter dots kept clear of their letter (core/dots): on by default.
  const dotsBox = h("input", { type: "checkbox", class: "check",
    onchange: () => store.update((st) => setAxis(st, DOTP.tag, dotsBox.checked ? 1 : 0)) }) as HTMLInputElement;
  // Dot height and size (core/dots), shown once the font in hand is known to have dots of their own.
  const dotSliders = [{ axis: DOTG, label: "adjust.dotGap" as const, unit: "" }, { axis: DOTZ, label: "adjust.dotSize" as const, unit: "%" }, { axis: DOTS, label: "adjust.dotSquare" as const, unit: "%" }].map((d) =>
    ({ tag: d.axis.tag, s: slider({ label: t(d.label), axis: d.axis, unit: d.unit, showRange: true, onInput: (v) => store.update((st) => setAxis(st, d.axis.tag, v)) }) }));
  const dotList = h("div", { class: "axis-list dot-sliders", hidden: true }, ...dotSliders.map((d) => d.s.el));
  const dotsState = h("span", { class: "count" });
  const dots = h("div", { class: "dots" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("adjust.dotsTitle"), dotsState)),
    h("label", { class: "dots-label" }, dotsBox, h("span", {}, t("adjust.dots"))),
    dotList);
  let dotsFor: object | null = null;
  const buildDots = () => {
    const font = store.get().font;
    if (dotsFor === font) return;
    dotsFor = font;
    dotList.hidden = true;
    hasLetterDots(font).then((has) => {
      if (store.get().font === font) dotList.hidden = !has;
    });
  };
  // The font's own alternate letters (core/options), each row showing the letters it changes, before and after.
  const optionsCount = h("span", { class: "count" });
  const optionsTitle = h("h3", { class: "label" }, t("adjust.options"), optionsCount);
  const optionList = h("div", { class: "option-list" });
  const optionsBox = h("div", { class: "options", hidden: true },
    h("div", { class: "panel-head is-sub" }, optionsTitle),
    optionList);
  let optionRows: { tag: string; box: HTMLInputElement; letters: HTMLElement[] }[] = [];
  const optionName = (o: LetterOption) => {
    if (o.tag === "zero" || o.tag === "onum" || o.tag === "tnum" || o.tag === "smcp") return t(`option.${o.tag}`);
    return o.name ?? t(o.tag.startsWith("ss") ? "option.set" : "option.variant", { n: String(Number(o.tag.slice(2))) });
  };
  // Three of its characters: plain Latin letters and digits show the change best, then plain punctuation, then the rest.
  const shownChars = (o: LetterOption) => {
    const rank = (c: number) => (/[A-Za-z0-9]/.test(String.fromCodePoint(c)) ? 0 : c < 0x7f ? 1 : /[\p{L}\p{N}]/u.test(String.fromCodePoint(c)) ? 2 : 3);
    return [...o.chars].sort((x, y) => rank(x) - rank(y) || x - y).slice(0, 3).map((c) => String.fromCodePoint(c)).join(" ");
  };
  let optionsFor: object | null = null;
  const buildOptions = () => {
    const font = store.get().font;
    if (optionsFor === font) return;
    optionsFor = font;
    optionRows = [];
    optionList.replaceChildren();
    optionsBox.hidden = true;
    fontBytes(font.files.upright).then(letterOptions, () => null).then((list) => {
      if (store.get().font !== font) return;
      // A font that did not load says nothing of its options: the ones chosen stay, and the next change asks again.
      if (!list) { optionsFor = null; return; }
      store.update((s) => keepFontOptions(s, list.map((o) => o.tag)));
      const rows = list.filter((o) => o.tag !== "tnum"); // beside Spacing
      optionRows = rows.map((o) => {
        const box = h("input", { type: "checkbox", class: "check", onchange: () => store.update((s) => setOption(s, o.tag, box.checked)) }) as HTMLInputElement;
        const text = shownChars(o);
        const before = h("span", { class: "option-letters", "aria-hidden": "true" }, text);
        const after = h("span", { class: "option-letters", "aria-hidden": "true" }, text);
        after.style.fontFeatureSettings = `"${o.tag}" 1`;
        optionList.append(h("label", { class: "option-row" }, box, h("span", { class: "option-name" }, optionName(o)),
          h("span", { class: "option-sample" }, before, h("span", { class: "option-arrow", "aria-hidden": "true" }), after)));
        return { tag: o.tag, box, letters: [before, after] };
      });
      optionsCount.textContent = String(rows.length);
      optionsTitle.setAttribute("aria-label", `${t("adjust.options")}, ${rows.length}`);
      optionsBox.hidden = rows.length === 0;
      sync();
    });
  };
  // Spacing and line height (core/spacing): ruled sliders that stop at their ends, the font's own line height its mark.
  const spacingList = h("div", { class: "axis-list" });
  // Figures of one width: the font's own where it brings them, else made (core/figures).
  let figureWay: ReturnType<typeof figureOffer> = null;
  const figuresOn = ({ settings }: EditorState) => settings.figures || settings.options.includes("tnum");
  const figuresBox = h("input", { type: "checkbox", class: "check", onchange: () => store.update((s) => (figureWay === "tnum" ? setOption(s, "tnum", figuresBox.checked) : setFigures(s, figuresBox.checked))) }) as HTMLInputElement;
  const figuresRow = h("label", { class: "figures-row coding-all", hidden: true }, figuresBox, h("span", {}, t("option.tnum")));
  const oneWidthBox = h("input", { type: "checkbox", class: "check", onchange: () => store.update((s) => setOneWidth(s, oneWidthBox.checked)) }) as HTMLInputElement;
  const oneWidthRow = h("label", { class: "figures-row coding-all", hidden: true }, oneWidthBox, h("span", {}, t("adjust.oneWidth")));
  const spacingBox = h("div", { class: "spacing", hidden: true },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("adjust.spacing"))),
    spacingList, figuresRow, oneWidthRow);
  let spacing: { tracking: Slider; words: Slider; leading: Slider; own: number; columns: boolean } | null = null;
  let spacingFor: object | null = null;
  const buildSpacing = () => {
    const font = store.get().font;
    if (spacingFor === font) return;
    spacingFor = font;
    spacing = null;
    spacingList.replaceChildren();
    spacingBox.hidden = true;
    figuresRow.hidden = oneWidthRow.hidden = true;
    // Asked of the font itself: one made alike already would have no more to offer.
    fontBytes((font.mixed?.figures || font.mixed?.oneWidth ? withOwn(font, { figures: false, oneWidth: false }) : font).files.upright).then((b) => ({ way: figureOffer(b), one: oneWidthOffer(b) }), () => ({ way: null, one: false })).then(({ way, one }) => {
      if (store.get().font !== font) return;
      figureWay = way;
      // Letters of one width bring figures of one width.
      figuresRow.hidden = !way || !!font.mixed?.oneWidth;
      oneWidthRow.hidden = !one;
    });
    fontBytes(font.files.upright).then(readTables).then((tables) => ({ own: fontLeading(tables), columns: inColumns(tables) }), () => ({ own: null, columns: false })).then(({ own, columns }) => {
      if (store.get().font !== font || own === null) return;
      const ruler = (tag: string, min: number, def: number, max: number) => ({ tag, min, default: def, max, synthetic: "drawn" as const });
      const tracking = slider({ label: t("adjust.tracking"), axis: ruler("trk", TRACKING.min, 0, TRACKING.max), showRange: true,
        onInput: (v) => store.update((s) => setTracking(s, v)) });
      const words = slider({ label: t("adjust.wordSpacing"), axis: ruler("wsp", WORD_SPACING.min, 0, WORD_SPACING.max), showRange: true,
        onInput: (v) => store.update((s) => setWordSpacing(s, v)) });
      const leading = slider({ label: t("adjust.leading"), axis: ruler("lh", Math.min(LEADING.min, own), own, Math.max(LEADING.max, own)), unit: "%", showRange: true,
        onInput: (v) => store.update((s) => setLeading(s, v, own)) });
      spacing = { tracking, words, leading, own, columns };
      spacingList.append(tracking.el, words.el, leading.el);
      spacingBox.hidden = false;
      sync();
    });
  };
  // Letters from another font of the list (core/mixing): typed letters, a font to take them from, and what is taken so far.
  const mixLetters = h("input", { class: "input mix-letters", id: "mix-letters", type: "text", maxlength: 24, autocomplete: "off", spellcheck: "false", placeholder: t("mix.letters"), "aria-label": t("mix.letters") }) as HTMLInputElement;
  const mixFrom = h("select", { class: "input", id: "mix-from", "aria-label": t("mix.from") }) as HTMLSelectElement;
  const mixTyped = () => [...new Set([...composed(mixLetters.value)].filter((c) => MIXABLE.test(c)))];
  const mixDonor = () => donorFonts(catalog).find((f) => f.id === mixFrom.value);
  /** Takes the typed letters the other font has; those it lacks stay in the field, named under it. */
  const take = async () => {
    const donor = mixDonor(), from = mixFrom.value;
    if (!mixTyped().length || !donor) return;
    const has = await fontChars(donor).catch(() => null);
    if (mixFrom.value !== from) return;
    const chars = mixTyped(), there = (c: string) => !has || has.has(c.codePointAt(0)!);
    store.update((s) => chars.filter(there).reduce((st, c) => setMix(st, c, from, donorFonts(catalog)), s));
    mixLetters.value = chars.filter((c) => !there(c)).join("");
    seeMix();
  };
  mixLetters.addEventListener("keydown", (e) => { if (e.key === "Enter") void take(); });
  // The typed letters as the chosen font draws them, before they are taken.
  const mixSeen = h("p", { class: "mix-seen", hidden: true });
  const mixLacks = h("p", { class: "meta", role: "status", hidden: true });
  const seeMix = () => {
    const chars = mixTyped(), donor = mixDonor(), typed = mixLetters.value;
    mixSeen.textContent = chars.join(" ");
    mixLacks.hidden = true;
    if (chars.length && donor) fontChars(donor).then((has) => {
      const lacking = chars.filter((c) => !has.has(c.codePointAt(0)!));
      if (!lacking.length || mixFrom.value !== donor.id || mixLetters.value !== typed) return;
      mixSeen.textContent = chars.filter((c) => !lacking.includes(c)).join(" ");
      mixLacks.textContent = t("mix.lacks", { family: donor.family, letters: lacking.join(" ") });
      mixLacks.hidden = false;
    }, () => { /* unread: nothing is known to lack */ });
    mixSeen.hidden = !chars.length || !donor;
    if (mixSeen.hidden || !donor) return;
    mixSeen.style.fontFamily = `"${previewFamily(donor)}", "fb-none"`;
    mixSeen.classList.add("is-coming");
    const there = () => { if (mixFrom.value === donor.id) mixSeen.classList.remove("is-coming"); };
    loadPreview(donor).then(there, () => { if (mixFrom.value === donor.id) mixSeen.hidden = true; });
  };
  mixLetters.addEventListener("input", seeMix);
  mixFrom.addEventListener("change", seeMix);
  const mixList = h("div", { class: "mix-list" });
  const mixBox = h("div", { class: "mixing" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("mix.title"))),
    h("div", { class: "mix-add" }, mixLetters, h("span", { class: "select-field" }, mixFrom), h("button", { class: "text-button", type: "button", onclick: () => void take() }, t("mix.take"))),
    mixSeen, mixLacks, mixList);
  /** The characters of the font on show, once read; until then every letter counts as there. */
  let has: { readonly font: EditorState["font"]; readonly set: ReadonlySet<number> } | null = null;
  const readChars = () => {
    const { font } = store.get();
    fontChars(font).then((set) => { if (store.get().font !== font) return; has = { font, set }; lackTweak(); lackKern(); }, () => { /* unread */ });
  };
  /** A line naming the letters of `text` the font has no shape for, over rulers that could move nothing. */
  const lackLine = (text: () => string, rulers: HTMLElement) => {
    const el = h("p", { class: "meta", role: "status", hidden: true });
    return { el, show: () => {
      const s = store.get(), lacking = has?.font === s.font ? lackedLetters(s, text(), has.set) : [];
      el.hidden = !lacking.length;
      el.textContent = lacking.length ? t(begunEmpty(s) ? "preview.notDrawn" : "preview.notInFont", { letters: lacking.join(" ") }) : "";
      rulers.hidden = !text() || !!lacking.length;
    } };
  };
  // Single letters made bigger, wider, moved or spaced (core/tweak): a letter, five rulers, and the letters changed so far.
  const tweakLetter = h("input", { class: "input tweak-letter", id: "tweak-letter", type: "text", maxlength: 4, autocomplete: "off", spellcheck: "false", placeholder: t("draw.char"), "aria-label": t("tweak.letter") }) as HTMLInputElement;
  const tweakRulers = h("div", { class: "axis-list", hidden: true });
  const tweakList = h("div", { class: "mix-list" });
  let tweakChar = "", tweakDraft: Tweak = NO_TWEAK;
  const tweaking = afterPause(store, 200);
  const KEYS = ["size", "width", "up", "left", "right"] as const;
  const tweakSliders = KEYS.map((key) => {
    const r = TWEAK_RANGE[key];
    return { key, s: slider({ label: t(`tweak.${key}`), axis: { tag: key, min: r.min, default: NO_TWEAK[key], max: r.max, synthetic: "drawn" as const }, unit: key === "size" || key === "width" ? "%" : "", showRange: true,
      onInput: (v) => {
        tweakDraft = { ...tweakDraft, [key]: Math.round(v) };
        tweakSliders.find((x) => x.key === key)!.s.set(tweakDraft[key]);
        const c = tweakChar, d = tweakDraft;
        tweaking.later((s) => setTweak(s, c, d));
      } }) };
  });
  tweakRulers.append(...tweakSliders.map((x) => x.s.el));
  const tweakLack = lackLine(() => tweakChar, tweakRulers), lackTweak = tweakLack.show;
  const pickTweak = (c: string) => {
    tweaking.now();
    tweakChar = TWEAKABLE.test(c) ? c : "";
    tweakDraft = (tweakChar && store.get().settings.tweaks[tweakChar]) || NO_TWEAK;
    for (const { key, s } of tweakSliders) s.set(tweakDraft[key]);
    lackTweak();
    if (tweakLetter.value !== tweakChar) tweakLetter.value = tweakChar;
  };
  tweakLetter.addEventListener("input", () => pickTweak([...composed(tweakLetter.value)].filter((c) => TWEAKABLE.test(c)).pop() ?? ""));
  const buildTweaks = () => {
    const tweaks = store.get().settings.tweaks;
    tweakList.replaceChildren(...Object.keys(tweaks).map((c) => h("div", { class: "mix-row" },
      h("button", { class: "text-button tweak-pick", type: "button", onclick: () => pickTweak(c) }, t("tweak.row", { char: c })),
      h("button", { class: "icon-button", type: "button", "aria-label": t("tweak.remove", { char: c }),
        onclick: () => { store.update((st) => setTweak(st, c, null)); if (tweakChar === c) pickTweak(c); } }, h("span", { class: "icon icon-close", "aria-hidden": "true" })))));
  };
  const tweakBox = h("div", { class: "mixing tweaking" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("tweak.title"))),
    h("div", { class: "mix-add" }, tweakLetter), tweakLack.el, tweakRulers, tweakList);
  // Pair spacing (core/kern): two characters and the room between them; the preview sets it too, with Alt and the arrows.
  const kernPair = h("input", { class: "input tweak-letter", id: "kern-pair", type: "text", maxlength: 8, autocomplete: "off", spellcheck: "false", placeholder: t("kern.pair"), "aria-label": t("kern.pair") }) as HTMLInputElement;
  const kernList = h("div", { class: "mix-list kern-list" });
  let kernNow = "";
  const kerning = afterPause(store, 200);
  const kernSlider = slider({ label: t("kern.room"), axis: { tag: "kern", min: KERN_RANGE.min, default: 0, max: KERN_RANGE.max, synthetic: "drawn" as const }, unit: "", showRange: true,
    onInput: (v) => {
      const room = Math.round(v), pair = kernNow;
      kernSlider.set(room);
      kerning.later((s) => setKern(s, pair, room));
    } });
  const kernRuler = h("div", { class: "axis-list", hidden: true }, kernSlider.el);
  const kernLack = lackLine(() => kernNow, kernRuler), lackKern = kernLack.show;
  const pickKern = (pair: string) => {
    kerning.now();
    kernNow = pairChars(pair) ? pair : "";
    const { kerns, pairing } = store.get().settings;
    kernSlider.set(kernNow ? kernRoom(kerns, pairing.accents, ...pairChars(kernNow)!) : 0);
    lackKern();
    if (kernNow && kernPair.value !== kernNow) kernPair.value = kernNow;
  };
  kernPair.addEventListener("input", () => pickKern([...composed(kernPair.value)].slice(-2).join("")));
  const buildKerns = () => {
    const kerns = store.get().settings.kerns;
    kernList.replaceChildren(...Object.entries(kerns).map(([pair, room]) => h("div", { class: "mix-row" },
      h("button", { class: "text-button tweak-pick", type: "button", onclick: () => pickKern(pair) }, t("kern.row", { pair, room: num(room) })),
      h("button", { class: "icon-button", type: "button", "aria-label": t("kern.remove", { pair }),
        onclick: () => { store.update((st) => setKern(st, pair, null)); if (kernNow === pair) pickKern(pair); } }, h("span", { class: "icon icon-close", "aria-hidden": "true" })))));
  };
  // How far the pairs reach (core/kern): shown where there is something to reach for.
  const pairingBox = (key: keyof Pairing, label: Key) => {
    const box = h("input", { type: "checkbox", class: "check", onchange: () => store.update((s) => setPairing(s, { [key]: box.checked })) }) as HTMLInputElement;
    return { box, row: h("label", { class: "option-row", hidden: true }, box, h("span", { class: "option-name" }, t(label))) };
  };
  const kernAccents = pairingBox("accents", "kern.accents"), kernEven = pairingBox("even", "kern.even");
  const uneven = unevenList(store, (pair) => { pickKern(pair); kernSlider.focus(); });
  /** Looks for uneven pairs where a font has pair spacing to be uneven: its own, or evened out. */
  const syncUneven = async () => {
    const { font, settings: { pairing, kit } } = store.get(), base = baseFont(font);
    const possible = !kit && base.local?.sha256 !== BLANK_SHA256 && (pairing.even || (await fontPaired(base).catch(() => false)));
    if (baseFont(store.get().font) === base) uneven.update(possible);
  };
  let evenFor: object | null = null;
  const syncPairing = () => {
    const { font, settings: { kerns, pairing, kit, drawings } } = store.get(), base = baseFont(font);
    kernAccents.box.checked = pairing.accents;
    kernAccents.row.hidden = !Object.keys(kerns).length;
    kernEven.box.checked = pairing.even;
    const show = (on: boolean) => { kernEven.row.hidden = !on; };
    if (kit) { evenFor = null; show(!!Object.keys(drawings).length); return; }
    if (evenFor === base) return;
    evenFor = base;
    show(false);
    // The empty alphabet's own letters are only places to draw in, all as wide as each other.
    if (base.local?.sha256 === BLANK_SHA256) { show(true); return; }
    fontUneven(base).then((can) => { if (evenFor === base) show(can); }, () => { if (evenFor === base) evenFor = null; });
  };
  const kernBox = h("div", { class: "mixing kerning" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("kern.title"))),
    h("div", { class: "mix-add" }, kernPair), h("p", { class: "meta options-note kern-keys" }, t("kern.note")), kernLack.el, kernRuler, kernAccents.row, kernList, kernEven.row, uneven.el);
  // The user's own drawings (core/draw): a character or a free symbol slot, then an SVG file for it.
  const drawChar = h("input", { class: "input tweak-letter", id: "draw-char", type: "text", maxlength: 4, autocomplete: "off", spellcheck: "false", placeholder: t("draw.char"), "aria-label": t("draw.char") }) as HTMLInputElement;
  const drawFile = h("input", { type: "file", accept: ".svg,image/svg+xml", multiple: true, hidden: true }) as HTMLInputElement;
  const drawNote = h("p", { class: "meta", role: "status", hidden: true });
  const drawList = h("div", { class: "mix-list" });
  const drawTarget = () => { const typed = composed(drawChar.value.trim()); return drawable(typed) ? typed : [...typed].find(drawable) ?? ""; };
  const freeSlot = h("button", { class: "text-button", type: "button", onclick: () => {
    const used = store.get().settings.drawings;
    let code = PRIVATE_USE;
    while (code <= PRIVATE_USE_END && String.fromCodePoint(code) in used) code++;
    drawChar.value = String.fromCodePoint(code);
    drawChar.dispatchEvent(new Event("input"));
  } }, t("draw.slot"));
  const pickSvg = () => { drawFile.value = ""; drawFile.click(); };
  const chooseSvg = h("button", { class: "text-button", type: "button", onclick: pickSvg }, t("draw.choose"));
  const say = (text: string) => { drawNote.textContent = text; drawNote.hidden = !text; };
  // One file goes to the character typed; several, or one with none typed, each to the character its name is (A.svg, U+0061.svg).
  /** The font's cap height in thousandths of an em, which drawings are fitted to. */
  const capOf = async () => {
    const heights = heightsOf(await fontBytes(baseFont(store.get().font).files.upright))?.({});
    return heights?.capHeight ? (heights.capHeight * 1000) / heights.em : 700;
  };
  const takeSvgs = async (files: readonly File[]) => {
    const typed = files.length === 1 ? drawTarget() : "", before = store.get();
    const cap = await capOf();
    const drawn: Record<string, Drawings[string]> = {}, notes: string[] = [], twice = new Set<string>();
    let unnamed = 0, skipped = 0;
    for (const file of files) {
      const c = typed || charOfFile(file.name);
      if (!c) { unnamed++; continue; }
      let fit: ReturnType<typeof fitOutline>;
      try { fit = fitOutline(await file.text(), cap); } catch { notes.push(t("open.broken", { file: file.name })); continue; }
      if (!fit) { notes.push(t("draw.nothing", { file: file.name })); continue; }
      if (c in drawn) twice.add(c);
      drawn[c] = fit.outline;
      skipped += fit.skipped;
    }
    if (unnamed) notes.push(t(files.length === 1 ? "draw.needChar" : "draw.unnamed", { n: unnamed }));
    if (skipped) notes.push(t("draw.skipped", { n: skipped }));
    if (twice.size) notes.push(t("draw.twice", { chars: [...twice].map(charName).join(" ") }));
    say(notes.join(" "));
    // Another font opened while they were read has no place for them.
    if (Object.keys(drawn).length && sameWork(store.get(), before)) store.update((st) => Object.entries(drawn).reduce((acc, [c, o]) => setDrawing(acc, c, o), st));
  };
  drawFile.addEventListener("change", () => { const f = [...(drawFile.files ?? [])]; if (f.length) void takeSvgs(f); });
  const handRow = handwritingRow(store, capOf, say);
  // The blank alphabet's slots: the drawn ones solid; a click picks the character and asks for its SVG.
  const slots = h("div", { class: "draw-slots", role: "group", "aria-label": t("draw.slots"), hidden: true });
  const buildSlots = () => {
    const s = store.get();
    slots.hidden = baseFont(s.font).local?.sha256 !== BLANK_SHA256;
    if (slots.hidden) return slots.replaceChildren();
    slots.replaceChildren(...[...BLANK_CHARS].map((c) => h("button", {
      class: c in s.settings.drawings ? "draw-slot is-drawn" : "draw-slot", type: "button", "aria-pressed": String(c in s.settings.drawings),
      onclick: () => { drawChar.value = c; pickSvg(); },
    }, c)));
  };
  let allDrawn = false;
  const buildDrawings = () => {
    const drawn = Object.keys(store.get().settings.drawings), few = allDrawn || drawn.length <= LETTERS_NAMED ? drawn : drawn.slice(0, LETTERS_NAMED);
    drawList.replaceChildren(...few.map((c) => {
      const symbol = c.codePointAt(0)! >= PRIVATE_USE && c.codePointAt(0)! <= PRIVATE_USE_END;
      // No sample: the interface font has no glyph for a symbol slot, only the made font does.
      return h("div", { class: "mix-row draw-row" },
        h("span", { class: "option-name" }, t("draw.row", { char: charName(c) })),
        ...(symbol ? [h("button", { class: "text-button", type: "button", onclick: () => void navigator.clipboard.writeText(c).catch(() => undefined) }, t("draw.copy"))] : []),
        h("button", { class: "icon-button", type: "button", "aria-label": t("draw.remove", { char: charName(c) }), onclick: () => store.update((st) => setDrawing(st, c, null)) },
          h("span", { class: "icon icon-close", "aria-hidden": "true" })));
    }), ...(few === drawn ? [] : [h("button", { class: "text-button", type: "button", onclick: () => {
      allDrawn = true; buildDrawings();
      drawList.children[LETTERS_NAMED]?.querySelector("button")?.focus();
    } }, t("fonts.showAll", { n: drawn.length }))]));
  };
  const drawBox = h("div", { class: "mixing drawing" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("draw.title"))),
    h("div", { class: "mix-add draw-add" }, drawChar, chooseSvg), freeSlot, handRow, slots, drawFile, drawNote, drawList);
  // An SVG dropped on the box goes to the character typed there.
  drawBox.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); } });
  drawBox.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files[0];
    const svgs = [...(e.dataTransfer?.files ?? [])].filter((x) => /\.svg$/i.test(x.name));
    if (!f || !svgs.length) return;
    e.preventDefault(); e.stopPropagation();
    void takeSvgs(svgs);
  });
  /** Gives letters back to the font; the focus goes to the cell that takes the place of the one that left. */
  const giveBack = (cs: readonly string[]) => {
    const at = [...mixList.querySelectorAll(".taken-letter")].indexOf(document.activeElement as Element);
    store.update((s) => cs.reduce((x, c) => setMix(x, c, null, donorFonts(catalog)), s));
    const left = mixList.querySelectorAll<HTMLElement>(".taken-letter");
    (left[Math.min(Math.max(at, 0), left.length - 1)] ?? mixLetters).focus({ preventScroll: true });
  };
  let mixFor: object | null = null;
  onLibrary(() => { mixFor = null; buildMix(); });
  const buildMix = () => {
    const s = store.get(), base = uprightFont(baseFont(s.font));
    if (mixFor !== base) {
      mixFor = base;
      const keep = mixFrom.value;
      mixFrom.replaceChildren(...donorOptions(catalog, base));
      if (keep && keep !== base.id) mixFrom.value = keep;
    }
    const by = new Map<string, string[]>();
    for (const [c, from] of Object.entries(s.settings.mix)) by.set(from, [...(by.get(from) ?? []), c]);
    mixList.replaceChildren(...[...by].map(([from, cs]) => {
      const donor = donorFonts(catalog).find((f) => f.id === from);
      const family = donor?.family ?? from;
      // A letter's cell gives that letter back; its cross shows on hover and focus, always on a touch screen.
      const letters = h("div", { class: "taken-letters" }, ...cs.map((c) =>
        h("button", { class: "taken-letter", type: "button", title: t("mix.remove", { chars: c, family }), "aria-label": t("mix.remove", { chars: c, family }), onclick: () => giveBack([c]) },
          c, h("span", { class: "taken-cross", "aria-hidden": "true" }, h("span", { class: "icon icon-close" })))));
      if (donor) loadPreview(donor).then(() => { letters.style.fontFamily = `"${previewFamily(donor)}"`; }, () => { /* the letters show in the interface font */ });
      return h("div", { class: "taken-font" },
        h("div", { class: "taken-head" }, h("span", { class: "taken-name label" }, family), h("span", { class: "meta" }, tn("mix.count", cs.length)),
          h("button", { class: "text-button", type: "button", "aria-label": `${t("mix.removeAll")}: ${family}`, onclick: () => giveBack(cs) }, t("mix.removeAll"))),
        letters);
    }));
  };
  // Effects (core/effects): a tile each, its letters drawn in the font at its values, and the chosen one's sliders under them.
  const effectsState = h("span", { class: "count" });
  const effectGrid = h("div", { class: "start-grid effect-grid" }), effectSliders = h("div", { class: "axis-list" }), effectColours = h("div", { class: "effect-colours" });
  const effectsBox = h("div", { class: "effects" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("adjust.effects"), effectsState)),
    effectGrid, effectSliders, effectColours);
  // A tile draws its letters small, so a line or a bridge is wider there than the start gives it, or it would not show.
  const TILE: Record<EffectId, Effect> = { outline: { id: "outline", values: [36] }, inline: { id: "inline", values: [44] }, stencil: { id: "stencil", values: [90] }, shadow: { id: "shadow", values: [90, 30] }, glitch: startingEffect("glitch") };
  // What an effect draws beside the letter, by the name its colour goes by.
  const OTHER = { outline: "effect.line", inline: "effect.line", stencil: "effect.gap", shadow: "effect.side", glitch: "effect.slices" } as const;
  // An effect turned off and on again comes back at the values it had.
  const lastValues = new Map<EffectId, Effect>();
  const effectTiles = [null, ...EFFECT_IDS].map((id) => {
    const letters = h("span", { class: "start-letters", "aria-hidden": "true" }, "Agra");
    const tile = h("button", { class: "start", type: "button", onclick: () => store.update((s) => setEffect(s, id && (lastValues.get(id) ?? startingEffect(id)))) }, letters, h("span", { class: "start-name" }, t(`effect.${id ?? "none"}`)));
    let family: string | null = null;
    // Not plain letters under the name of an effect while its own are being made.
    const plain = () => { letters.style.visibility = id && !family ? "hidden" : ""; letters.style.fontFamily = `${family ? `"${family}", ` : ""}${sampleFamilies(store.get())}`; };
    const face = id && effectFace((f) => { family = f; plain(); });
    return { id, tile, plain, letters, draw: (s: EditorState) => face?.({ state: setEffect(s, TILE[id!]), text: pictured(s, "Agra") }) };
  });
  effectGrid.append(...effectTiles.map(({ tile }) => tile));
  let effectRulers: { of: string; list: Slider[] } | null = null;
  // Two colours: the letter's and that of what the effect draws, each the text's own colour or one of its choice.
  const change = (to: (e: Effect) => Effect) => store.update((s) => (s.settings.effect ? setEffect(s, to(s.settings.effect)) : s));
  // What a colour input was last set to, so going back to the text's colour does not lose it.
  const lastColour = ["f2b134", "e4572e"];
  const twoBox = h("input", { type: "checkbox", class: "check", onchange: () => change((e) => inColours(e, twoBox.checked ? lastValues.get(e.id)?.colours ?? STARTING_COLOURS[e.id] : null)) }) as HTMLInputElement;
  const colourRows = [0, 1].map((i) => {
    const pick = (c: string) => change((e) => (e.colours ? { ...e, colours: i ? [e.colours[0], c] : [c, e.colours[1]] } : e));
    const name = h("span", { class: "option-name" }), group = `effect-colour-${i}`;
    const asText = h("input", { type: "radio", name: group, class: "visually-hidden", onchange: () => pick(TEXT) }) as HTMLInputElement;
    const own = h("input", { type: "color", oninput: () => { lastColour[i] = own.value.slice(1); pick(lastColour[i]!); }, onclick: () => pick(lastColour[i]!) }) as HTMLInputElement;
    const ownBox = h("span", { class: "effect-colour" }, own);
    const el = h("div", { class: "effect-colour-row", role: "group" }, name, h("label", { class: "effect-colour is-text", title: t("effect.asText") }, asText, h("span", { "aria-hidden": "true" }, "Aa"), h("span", { class: "visually-hidden" }, t("effect.asText"))), ownBox);
    return { el, set: (label: string, c: string) => {
      name.textContent = label;
      el.setAttribute("aria-label", label);
      own.setAttribute("aria-label", `${label}: ${t("effect.ownColour")}`);
      own.title = t("effect.ownColour");
      if (c !== TEXT) lastColour[i] = c;
      if (own.value !== `#${lastColour[i]}`) own.value = `#${lastColour[i]}`;
      asText.checked = c === TEXT;
      ownBox.classList.toggle("is-on", c !== TEXT);
    } };
  });
  effectColours.append(h("label", { class: "option-row" }, twoBox, h("span", { class: "option-name" }, t("effect.colours"))), ...colourRows.map((r) => r.el));
  let tilesTimer = 0, tilesOf: EditorState | null = null;
  const drawTiles = () => {
    clearTimeout(tilesTimer);
    tilesTimer = window.setTimeout(() => {
      const s = setEffect(store.get(), null);
      if (!effectGrid.checkVisibility() || (tilesOf?.font === s.font && linkText(tilesOf) === linkText(s))) return;
      tilesOf = s;
      for (const e of effectTiles) e.draw(s);
    }, 250);
  };
  const syncEffects = () => {
    const s = store.get(), effect = s.settings.effect;
    if (effect) lastValues.set(effect.id, effect);
    effectsState.textContent = effect ? t(`effect.${effect.id}`) : "";
    for (const { id, tile, plain, letters } of effectTiles) {
      tile.setAttribute("aria-pressed", String(id === (effect?.id ?? null)));
      plain();
      letters.textContent = pictured(s, "Agra");
      letters.style.fontVariationSettings = drawnSettings(s);
      letters.style.fontFeatureSettings = featureSettings(s);
    }
    const of = effect && `${effect.id}${effect.colours ? "2" : ""}`;
    if ((effectRulers?.of ?? null) !== of) {
      const usual = effect && inColours(startingEffect(effect.id), effect.colours ?? null);
      effectRulers = effect && { of: of!, list: EFFECTS[effect.id].map((r, i) => slider({ label: t(`effect.${r.key}`), axis: { tag: r.key, min: leastOf(effect, i), default: usual!.values[i]!, max: r.max, synthetic: "drawn" as const }, showRange: true,
        onInput: (v) => store.update((st) => (st.settings.effect ? setEffect(st, { ...st.settings.effect, values: st.settings.effect.values.map((old, k) => (k === i ? Math.round(v) : old)) }) : st)) })) };
      effectSliders.replaceChildren(...(effectRulers?.list ?? []).map((r) => r.el));
    }
    effectRulers?.list.forEach((r, i) => r.set(effect!.values[i]!));
    effectColours.hidden = !effect;
    if (effect) {
      const { colours } = effect;
      twoBox.checked = !!colours;
      for (const { el } of colourRows) el.hidden = !colours;
      if (colours) colourRows.forEach((r, i) => r.set(t(i ? OTHER[effect.id] : "effect.letter"), colours[i]!));
    }
    drawTiles();
  };
  effectsBox.addEventListener("click", (e) => { if ((e.target as Element).closest(".fold-button")) drawTiles(); });
  const [alphabet, starts, ...sections] = foldable([[alphabetSection(store), "alphabet"], [startsBox, "starts"], [heightsBox, "heights"], [effectsBox, "effects"], [livingSection(store, catalog), "living"], [codingSection(store), "coding"], [scriptsSection(store, catalog.fonts), "scripts"], [dots, "dots"], [optionsBox, "options"], [spacingBox, "spacing"], [mixBox, "mix"], [drawBox, "draw"], [tweakBox, "tweak"], [kernBox, "kern"], [axesBox, "axes"]]);
  const panel = h("section", { class: "panel", "aria-labelledby": "adjust-title" },
    h("div", { class: "panel-head" }, h("h2", { id: "adjust-title", class: "title" }, t("adjust.title")), reset),
    alphabet!, starts!, italicRow,
    big, keys, ...sections,
    // Surprise and Explore stay at the panel's foot while it scrolls (design 19.12): they act on every slider above.
    h("div", { class: "panel-tools" }, surpriseButton, surpriseMenu, explore, legendMenu));

  panel.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !panel.classList.contains("is-sheet")) return;
    e.preventDefault();
    sheet(false);
    more.focus();
  });

  // The slider last clicked or changed, by tag, so it outlives a font change: the arrow keys move it
  // while nothing else takes them, and give it the focus so its ruler shows where they go.
  let last: string | null = null;
  // Each slider with the sign it shows the axis value in (Slant shows lean to the right as positive).
  let sliders: { tag: string; sign: 1 | -1; s: Slider }[] = [];
  // On a phone the big sliders take turns under a row of their names, so the sample keeps the screen (styles.css);
  // the one chosen stays chosen across fonts that have it.
  let chosen: string | null = null;
  const names: HTMLElement = h("div", { class: "slider-tabs", role: "tablist", "aria-label": t("adjust.title"),
    onkeydown: tabArrows(() => [...names.children] as HTMLElement[], (tab) => choose(tab.dataset.tag!, true)) });
  // On a phone the other settings sit far below in the page; the strip ends in a way to them (persona round 20.12).
  const more = h("button", { class: "foot-button slider-more", type: "button",
    "aria-expanded": "false", onclick: () => {
      const on = !panel.classList.contains("is-sheet");
      if (on) document.dispatchEvent(new Event("fontbend:sheet"));
      sheet(on);
      // A very short screen has no room for a sheet: there the page itself goes to the settings (styles.css).
      if (on && getComputedStyle(panel).position !== "fixed") { sheet(false); panel.scrollIntoView(); }
      else if (on) scrollTo(0, 0);
    } }, t("adjust.more"));
  // It opens as a sheet between the slider strip and a line of the sample; a drawer that opens takes its place.
  const sheet = (on: boolean) => { panel.classList.toggle("is-sheet", on); more.setAttribute("aria-expanded", String(on)); more.classList.toggle("is-open", on); more.textContent = on ? t("adjust.more").replace("↑", "↓") : t("adjust.more"); };
  matchMedia("(max-width: 760px)").addEventListener("change", () => sheet(false));
  document.addEventListener("click", (e) => { if ((e.target as Element).closest(".drawer-tab")) sheet(false); });
  const tabRow = h("div", { class: "slider-tab-row" }, names, more);
  // `picked`: the user chose it, so the arrow keys move it from then on.
  const choose = (tag: string, picked = false) => {
    chosen = tag;
    if (picked) last = tag;
    for (const tab of names.children as HTMLCollectionOf<HTMLElement>) {
      const on = tab.dataset.tag === tag;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    for (const { tag: at, s } of sliders) s.el.classList.toggle("is-chosen", at === tag);
    // A row wider than the screen scrolls the chosen name into sight.
    const tab = names.querySelector<HTMLElement>(`[data-tag="${tag}"]`), box = names.getBoundingClientRect();
    if (tab && box.width > 0) {
      const r = tab.getBoundingClientRect();
      if (r.left < box.left) names.scrollLeft -= box.left - r.left + 24;
      else if (r.right > box.right) names.scrollLeft += r.right - box.right + 24;
    }
  };
  const build = () => {
    const state = store.get();
    sliders = [];
    big.replaceChildren(tabRow);
    names.replaceChildren();
    for (const b of bigSliders(state.font)) {
      const { axis, sign } = cardAxis(b);
      const s = slider({ label: axisLabel(b.tag), tag: axisCode(b.tag), axis, unit: b.unit, big: true, showRange: true, describedBy: keys.id,
        onInput: (v) => store.update((st) => setAxis(st, b.tag, sign * v)) });
      s.el.id = `big-${b.tag}`;
      sliders.push({ tag: b.tag, sign, s });
      big.append(s.el);
      names.append(h("button", { class: "foot-button slider-tab", type: "button", role: "tab", "data-tag": b.tag, "aria-controls": s.el.id, onclick: () => choose(b.tag, true) },
        h("span", { class: "tab-label" }, axisLabel(b.tag))));
    }
    breaks.hidden = big.querySelector(".slider-break") === null;
    const tags = sliders.map(({ tag }) => tag);
    if (tags.length > 0) choose(chosen !== null && tags.includes(chosen) ? chosen : tags[0]!);
    expert.replaceChildren();
    const own = fontAxes(state.font);
    for (const a of own) {
      const s = slider({ label: axisLabel(a.tag), tag: axisCode(a.tag), axis: a, showRange: true, onInput: (v) => store.update((st) => setAxis(st, a.tag, v)) });
      sliders.push({ tag: a.tag, sign: 1, s });
      expert.append(s.el);
    }
    heightList.replaceChildren();
    const rows = heightAxes(state.font).map((a) => {
      const s = slider({ label: axisLabel(a.tag), axis: a, unit: a.synthetic ? "%" : "", showRange: true, onInput: (v) => store.update((st) => setAxis(st, a.tag, v)) });
      sliders.push({ tag: a.tag, sign: 1, s });
      heightList.append(s.el);
      return { s, letter: a.tag === "YTUC" ? 0x48 : 0x78 };
    });
    heightsBox.hidden = rows.length === 0;
    fontChars(state.font).then((has) => {
      for (const { s, letter } of rows) s.el.hidden = !has.has(letter);
      if (store.get().font === state.font) heightsBox.hidden = rows.every((r) => r.s.el.hidden);
    }, () => {});
    axesBox.hidden = own.length === 0;
    axesCount.textContent = String(own.length);
    // Read aloud, the title and the count beside it would run together ("Font axes10").
    axesTitle.setAttribute("aria-label", `${t("adjust.fontAxes")}, ${own.length}`);
    axesOwner.textContent = t("adjust.own", { family: state.font.family });
  };
  const sync = () => {
    const state = store.get();
    syncStarts();
    for (const { tag, sign, s } of sliders) s.set(sign * axisValue(state, tag) + 0); // + 0: no −0 on the Slant ruler
    const { axes: moved, mix, tweaks, drawings, kerns, options, tracking, wordSpacing, leading, pairing, living, coding, figures, oneWidth, scripts, effect, italic } = state.settings;
    const own = isOwnAlphabet(store.get());
    reset.textContent = t(own ? "adjust.resetOwn" : "adjust.reset");
    reset.title = own ? t("adjust.resetKeeps") : "";
    reset.disabled = ![moved, mix, tweaks, options, scripts, ...(own ? [] : [drawings, kerns])].some((all) => Object.keys(all).length) && tracking === 0 && wordSpacing === 0 && leading === null && (own || !pairing.even) && !living && !coding && !figures && !oneWidth && !effect && !italic;
    syncEffects();
    figuresBox.checked = figuresOn(state);
    oneWidthBox.checked = state.settings.oneWidth;
    if (spacing) {
      spacing.tracking.set(tracking); spacing.words.set(wordSpacing); spacing.leading.set(leading ?? spacing.own);
      // Where every letter has one width the space keeps it too.
      spacing.words.el.hidden = wordSpacingShare(state, spacing.columns) === 0;
    }
    const family = sampleFamilies(state), axes = drawnSettings(state);
    for (const { tag, box, letters } of optionRows) {
      box.checked = state.settings.options.includes(tag);
      for (const l of letters) { l.style.fontFamily = family; l.style.fontVariationSettings = axes; }
    }
    dots.hidden = !state.font.axes.some((a) => a.tag === DOTP.tag);
    dotsBox.checked = axisValue(state, DOTP.tag) >= 0.5;
    dotsState.textContent = t(dotsBox.checked ? "adjust.on" : "adjust.off");
    for (const { tag, s } of dotSliders) s.set(axisValue(state, tag));
  };

  build();
  buildStarts();
  buildOptions();
  buildSpacing();
  buildMix();
  buildTweaks();
  buildDrawings();
  buildSlots();
  buildKerns();
  syncPairing();
  void syncUneven();
  buildDots();
  panel.addEventListener("focusin", (e) => {
    const hit = sliders.find(({ s }) => s.el.contains(e.target as Node));
    if (hit) last = hit.tag;
  });
  document.addEventListener("keydown", (e) => {
    const hit = sliders.find(({ tag }) => tag === last);
    if (!hit || e.defaultPrevented || !freeForArrows(document.activeElement, panel)) return;
    if (hit.s.nudge(e)) hit.s.focus();
  });
  // Where the big sliders sit fixed at the foot of the screen (a phone), the page keeps their height free.
  new ResizeObserver(() => {
    const fixed = getComputedStyle(big).position === "fixed";
    document.documentElement.style.setProperty("--strip", fixed ? `${big.offsetHeight}px` : "0px");
  }).observe(big);
  sync();
  fillKept();
  showItalic();
  readChars();
  store.subscribe((now, before) => {
    if (now.font !== before.font) readChars();
    if (now.font !== before.font || now.settings.italic !== before.settings.italic) showItalic();
    if (now.font !== before.font) fillKept();
    if (now.font !== before.font) { build(); buildStarts(); buildOptions(); buildSpacing(); buildDots(); }
    if (now.font !== before.font || now.settings.mix !== before.settings.mix) buildMix();
    if (now.settings.drawings !== before.settings.drawings) buildDrawings();
    if (now.font !== before.font || now.settings.drawings !== before.settings.drawings) buildSlots();
    if (now.font !== before.font || now.settings.kit !== before.settings.kit || now.settings.pairing !== before.settings.pairing) { syncPairing(); if (now.settings.kerns === before.settings.kerns) pickKern(kernNow); }
    if (now.settings.kerns !== before.settings.kerns) {
      buildKerns();
      // The pair the preview's keys moved last shows on the ruler.
      const moved = Object.keys({ ...now.settings.kerns, ...before.settings.kerns }).find((p) => now.settings.kerns[p] !== before.settings.kerns[p]);
      if (moved) pickKern(moved);
    }
    if (now.font !== before.font || now.settings.axes !== before.settings.axes || now.settings.kit !== before.settings.kit) void syncUneven();
    if (now.settings.tweaks !== before.settings.tweaks) {
      buildTweaks();
      if (tweakChar && now.settings.tweaks[tweakChar] !== tweakDraft) pickTweak(tweakChar);
    }
    if (now.settings.options !== before.settings.options) styleStarts();
    if (now.font !== before.font || now.settings !== before.settings) sync();
  });
  // The slider a phone shows, Weight elsewhere.
  /** Unfolds the alphabets the font lacks and scrolls to them; gives the reason where there are none to add. */
  const openScripts = async () => {
    const { font } = store.get();
    const why = await noScripts(font);
    if (why || store.get().font !== font) return store.get().font === font ? why : null;
    // The section shows itself for the font in the same moment.
    await new Promise((r) => setTimeout(r));
    if (store.get().font !== font) return null;
    const fold = panel.querySelector<HTMLElement>('[aria-controls="section-scripts"]')!;
    if (fold.getAttribute("aria-expanded") === "false") fold.click();
    if (more.getAttribute("aria-expanded") === "false" && more.checkVisibility()) more.click();
    fold.scrollIntoView({ block: "start" });
    fold.focus({ preventScroll: true });
    return null;
  };
  return { el: panel, focusSliders: () => sliders.find(({ tag }) => tag === chosen)?.s.focus(), openScripts };
}

/** Whether the arrow keys are free for a slider: nothing has the focus, or a part of the panel that does not use them. */
function freeForArrows(el: Element | null, panel: HTMLElement): boolean {
  if (panel.hidden || !panel.checkVisibility({ visibilityProperty: true })) return false;
  if (!el || el === document.body || el === document.documentElement) return true;
  return panel.contains(el) && !el.matches("input:not([type=range]), select, textarea, [contenteditable]");
}
