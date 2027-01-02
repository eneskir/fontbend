import { withDrawings } from "../core/colour";
import { lookOf } from "../core/settings";
import { aboutGiven, type About } from "../core/about";
import { FAMILY_MAX, buttonFamily, choseOfl, defaultFamily, downloadFiles, fileStem, isOfl, licenseText, licenseTitle, lineNames, lineSettings, madeNames, makerInfo, makerLine, menuName, nameHint, ownTerms, saleOf, titled, type FixedFile, type MadeFile, type MadeNames } from "../core/download";
import { familyMembers, familyOffers, fixedSettings, offersWeights, slidingFont, keptVariable, typedRange, variableOffers, ownRegular, weightsOf, type FamilyChoice } from "../core/family";
import { axisLabel } from "../core/sliders";
import type { LineFiles } from "../core/lines";
import { PARTS_FOLDER, partFile, specimenHtml, standIns, webCss, webFormat, type StandIn, type WebFace } from "../core/webcode";
import { webParts } from "../core/webparts";

const WEB_CSS = "fonts.css";
import { codePoints } from "../core/cmap";
import { readTables } from "../core/sfnt";
import { PROJECT_EXTENSION, writeProject, type DownloadChoices } from "../core/project";
import type { Version } from "../core/versions";
import { linkText } from "../core/link";
import { baseFont, creditsOf } from "../core/mixing";
import { begunEmpty, lackedLetters, nothingDrawn } from "../core/fromBlank";
import { scriptChars } from "../core/scripts";
import { isItalic, uprightFont } from "../core/italic";
import type { AxisSetting } from "../core/settings";
import type { Catalog, CatalogFont } from "../core/catalog";
import { featureSettings, followsWeight, movesDrawn, setAxis, setFormat, setSubset, setSubsetText, withAbout, type Format } from "../core/editor";
import { ADDRESS, VERSION, leans } from "../core/names";
import { oflText } from "../core/open";
import { saleRow } from "./sale";
import { drawnSettings } from "./drawn";
import { SAMPLES } from "../core/samples";
import { LANGUAGE_LETTERS, SUBSETS, SUBSET_TEXT_MAX, droppedLetters, keepingSubset, subsetCodePoints, warnedLanguages, type Subset } from "../core/subsets";
import { breakNotice, breakText } from "../core/summary";
import { makeZip, type ZipEntry } from "../core/zip";
import type { Store } from "../store";
import { currentLang, listText, num, t, tn, type Key } from "../i18n";
import { h, tabArrows } from "./dom";
import { fontChoices } from "./fontChoices";
import { picturePanel } from "./picture";
import { sheetPanel } from "./sheet";
import { allGlyphs, characterCheck, subsetLabel } from "./charcheck";
import { fontCheck } from "./doctor";
import { fetchBytes, fontBytes, fontChars, forgetFont, loadPreview, loadStretched, previewFamily, sampleFamilies } from "./faces";
import { MakeError, convertFont, cutFont, lineFiles, makeFont, makeSheet, makeSvg, makeWoff2, stopWoff2 } from "./maker";

const size = (n: number) => (n < 1024 * 1024 ? t("unit.kb", { n: Math.max(1, Math.round(n / 1024)) }) : t("unit.mb", { n: num(Number((n / 1024 / 1024).toFixed(2))) }));

/** What a failed build says, by its code; the code itself is shown under it. */
function failText(e: MakeError, family: string): string {
  if (e.code === "FONT_FAILED") return t("build.fontFailed", { family });
  if (e.code === "LICENSE_FAILED") return t("build.licenseFailed");
  if (e.code === "STRETCH_FAILED") return t("build.stretchFailed");
  if (e.code === "TOO_LARGE") return t("build.tooLarge");
  if (e.code === "WORKER_STOPPED") return t("build.stopped");
  if (e.code === "NETWORK" || e.code === "WASM_FAILED" || e.code === "LOAD_FAILED" || e.code.startsWith("HTTP_")) return t("build.builderFailed");
  return t("build.other");
}

/** The download's fonts, the user's own first, and the license that goes with them. */
type MadeFont = {
  font: CatalogFont; names: MadeNames; settings: Readonly<Record<string, AxisSetting>>; ttf: Uint8Array;
  /** The TTF to save: with letters in two colours, as drawings too, for programs that read only those (core/colour). */
  file: Uint8Array; woff2?: Uint8Array;
  /** The WOFF2 in the parts a web page loads one by one (core/webparts). */
  parts?: readonly { readonly id: string; readonly range: string; readonly woff2: Uint8Array }[];
  /** The same font with no sliders, which an OTF and a UFO are made from; the TTF itself when it keeps none. */
  fixed: { names: MadeNames; settings: Readonly<Record<string, number>>; ttf?: Uint8Array; files: FixedFile };
};
type Made = { fonts: MadeFont[]; license: ZipEntry | null; stands: StandIn[]; /** The fonts of single lines made of these, by file name. */ lines: Map<string, LineFiles> };

// Whether the download holds the weights and italics too, kept in this browser for each font.
const familyChoices = () => fontChoices<FamilyChoice>("fontbend.family", (stored) => {
  const { weights, italics } = (stored ?? {}) as Partial<Record<keyof FamilyChoice, unknown>>;
  return { weights: weights === true, italics: italics === true };
});

// Whether the WOFF2 comes in parts by language, kept in this browser for every font.
const SPLIT_KEY = "fontbend.split";

// The font's own axes a download keeps as sliders, by tag, kept in this browser for each font.
const sliderChoices = () => fontChoices<readonly string[]>("fontbend.variable", (stored) => (Array.isArray(stored) ? stored.filter((x): x is string => typeof x === "string") : []));

/** What the family's weights are called in the PDF, as fonts name them everywhere. */
const WEIGHT_NAMES: Readonly<Record<number, string>> = { 100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black" };

const LETTERS_AT_MOST = 12;

/** "12 Turkish letters missing: Ç ç Ğ ğ İ ı Ö ö Ş ş Ü ü." */
function droppedText(language: Key, letters: readonly string[]): string {
  const vars = { language: t(language), letters: letters.slice(0, LETTERS_AT_MOST).join(" ") };
  return letters.length > LETTERS_AT_MOST ? t("download.droppedMore", { ...vars, n: letters.length, more: letters.length - LETTERS_AT_MOST })
    : tn("download.dropped", letters.length, vars);
}

/**
 * The text of the font's rights. OFL.txt: the catalog's own, or its copyright lines over the same license text for an
 * opened OFL file or a font with letters of others, or its maker's line where they chose the OFL. License.txt for a font its maker may sell; none for any other.
 */
async function licenseFor(font: CatalogFont, family: string, about: About): Promise<ZipEntry | null> {
  const info = makerInfo(font, about), chosen = choseOfl(font, about);
  if (saleOf(font).may && !chosen) return { name: "License.txt", bytes: new TextEncoder().encode(ownTerms(family, info)) };
  if (!isOfl(font) && !chosen) return null;
  const bytes = await fetchBytes(font.licenseFile), credits = chosen ? [...creditsOf(font), makerLine(info)!] : creditsOf(font);
  return { name: "OFL.txt", bytes: font.local || credits.length ? new TextEncoder().encode(oflText([chosen && saleOf(baseFont(font)).may ? "" : font.copyright, ...credits].filter(Boolean).join("\n"), new TextDecoder().decode(bytes))) : bytes };
}

// The maker's details, kept in this browser for every font that has none of its own (core/about); nothing leaves the device.
const INFO_KEY = "fontbend.info";
type InfoText = { designer: string; url: string; version: string };
const savedInfo = (): InfoText => {
  try {
    const v = JSON.parse(localStorage.getItem(INFO_KEY) ?? "{}") as Partial<Record<keyof InfoText, unknown>>;
    const text = (x: unknown) => (typeof x === "string" ? x : "");
    return { designer: text(v.designer), url: text(v.url), version: text(v.version) };
  } catch { return { designer: "", url: "", version: "" }; }
};
/** The interface's own cut of Recursive (scripts/build-site-font.py), at the weight the picture's font name is set in. */
const LABEL = { CASL: 0.25, MONO: 0.3, CRSV: 0.5, slnt: 0, wght: 500 };

/** The Download button in the app bar and the panel it opens: name, files, license, then the ZIP. */
export function download(store: Store, catalog: Catalog, saved: () => void, versions: () => readonly Version[]): { button: HTMLElement; panel: HTMLElement; openFont: () => void; openFaults: () => void; openAt: (at: "convert" | "specimen" | "css") => void; choose: (choices: DownloadChoices) => void } {
  const button = h("button", { class: "primary-button has-caret", type: "button", popovertarget: "download", "aria-haspopup": "dialog", title: t("app.download") }, h("span", { class: "icon icon-download", "aria-hidden": "true" }), h("span", { class: "bar-word is-last" }, t("app.download")));

  const preview = h("p", { class: "download-name" });
  const nameInput = h("input", { class: "input", id: "font-name", type: "text", maxlength: FAMILY_MAX, autocomplete: "off", spellcheck: "false", "aria-describedby": "font-name-hint" });
  const nameHintLine = h("p", { class: "meta name-hint", id: "font-name-hint" });
  nameInput.addEventListener("input", () => store.update((s) => ({ ...s, name: nameInput.value })));
  nameInput.addEventListener("change", () => store.update((s) => ({ ...s, name: madeNames(s.font, nameInput.value, s.font.axes, s.settings.axes).family })));

  const row = (format: Format) => {
    const box = h("input", { type: "checkbox", class: "check", onchange: () => store.update((s) => setFormat(s, format, box.checked)) });
    const name = h("span", { class: "file-name" });
    const meta = h("span", { class: "file-size" });
    return { box, name, meta, el: h("li", {}, h("label", { class: "file" }, box, name, meta)) };
  };
  const ttfRow = row("ttf"), woff2Row = row("woff2"), otfRow = row("otf"), ufoRow = row("ufo"), lineRow = row("line");
  let split = (() => { try { return localStorage.getItem(SPLIT_KEY) === "1"; } catch { return false; } })();
  const splitBox = h("input", { type: "checkbox", class: "check", id: "split-woff2", "aria-describedby": "split-hint", onchange: () => {
    split = splitBox.checked;
    try { localStorage.setItem(SPLIT_KEY, split ? "1" : "0"); } catch { /* kept until the page closes */ }
    show();
    if (panel.matches(":popover-open") && made) { stopWoff2(); void pack(++job); }
  } }) as HTMLInputElement;
  splitBox.checked = split;
  const splitHint = h("p", { class: "meta file-hint", id: "split-hint" });
  const splitField = h("div", { class: "file-split" }, h("label", { class: "option-row" }, splitBox, h("span", { class: "option-name" }, t("download.split"))), splitHint);
  woff2Row.el.append(splitField);
  // The formats few people need, folded (design 22.12); a link that asks for one opens the fold.
  const fixedNote = h("p", { class: "meta" }, t("download.fixedNote"));
  const hinted = (r: ReturnType<typeof row>, id: string, hint: Key) => {
    r.box.setAttribute("aria-describedby", id);
    r.el.append(h("p", { class: "meta file-hint", id }, t(hint)));
    return r.el;
  };
  const moreFormats = h("details", { class: "use-help more-formats" }, h("summary", {}, t("download.more")),
    h("ul", { class: "files" }, otfRow.el, hinted(ufoRow, "ufo-hint", "download.ufoHint"), hinted(lineRow, "line-hint", "download.lineHint")), fixedNote);
  // A word in the font's lines, since other programs show them as next to nothing.
  const SVG = "http://www.w3.org/2000/svg", lineSample = document.createElementNS(SVG, "svg"), linePath = document.createElementNS(SVG, "path");
  lineSample.setAttribute("class", "line-sample");
  lineSample.setAttribute("aria-hidden", "true");
  lineSample.append(linePath);
  lineSample.toggleAttribute("hidden", true);
  lineRow.el.append(lineSample);
  // What a font's download holds beside the font itself, by its upright's id: its family, its own axes kept as sliders, by tag
  // (core/family), and the range each spans in the file until the page closes, the whole axis when none is set.
  const families = familyChoices(), sliders = sliderChoices(), rangesOf = new Map<string, Record<string, readonly [number, number]>>();
  let choicesFor = "", family: FamilyChoice = { weights: false, italics: false }, kept = new Set<string>(), ranges: Record<string, readonly [number, number]> = {};
  /** Brings the choices made for the font on show. */
  const readChoices = () => {
    const id = uprightFont(baseFont(store.get().font)).id;
    if (id === choicesFor) return;
    choicesFor = id;
    family = families.of(id);
    kept = new Set(sliders.of(id));
    rangesOf.set(id, ranges = rangesOf.get(id) ?? {});
  };
  readChoices();
  const familyRow = (key: keyof FamilyChoice, label?: Key) => {
    const box = h("input", { type: "checkbox", class: "check", onchange: () => {
      family = { ...family, [key]: box.checked };
      families.set(choicesFor, family);
      show();
      if (panel.matches(":popover-open")) again();
    } }) as HTMLInputElement;
    const name = h("span", { class: "option-name" }, label ? t(label) : "");
    return { box, name, el: h("label", { class: "option-row" }, box, name) };
  };
  const wordHelp = h("li", {}), webHelp = h("li", {}, t("download.use.web")), ttfHelp = [wordHelp, ...(["mac", "figma", "phone"] as const).map((k) => h("li", {}, t(`download.use.${k}`)))];
  const useHelp = h("details", { class: "use-help" }, h("summary", {}, t("download.useTitle")), h("ul", { class: "meta" }, ...ttfHelp, webHelp));
  const weightsRow = familyRow("weights"), italicsRow = familyRow("italics", "download.familyItalics");
  const familyCount = h("p", { class: "meta" }), familyLinked = h("p", { class: "meta", hidden: true }), familyDrawn = h("p", { class: "meta", hidden: true }, t("download.familyDrawn"));
  const familyField = h("div", { class: "download-field" }, h("p", { class: "meta" }, t("download.family")), h("div", { class: "option-list" }, weightsRow.el, italicsRow.el), familyCount, familyLinked, familyDrawn);
  const variableList = h("div", { class: "option-list" });
  const variableNote = h("p", { class: "meta" }, t("download.variableEffect"));
  const variableField = h("div", { class: "download-field" }, h("p", { class: "meta" }, t("download.variable")), variableNote, variableList);
  let variableFor: CatalogFont | null = null;
  const remake = () => { show(); if (panel.matches(":popover-open")) again(); };
  const fillVariable = (font: CatalogFont) => {
    if (variableFor === font) return;
    variableFor = font;
    const offers = variableOffers(slidingFont(font).axes);
    variableField.hidden = offers.length === 0;
    variableList.replaceChildren(...offers.map((a) => {
      const box = h("input", { type: "checkbox", class: "check", checked: kept.has(a.tag), onchange: () => {
        if (box.checked) kept.add(a.tag); else kept.delete(a.tag);
        sliders.set(choicesFor, [...kept]);
        span.hidden = !box.checked;
        remake();
      } }) as HTMLInputElement;
      const end = (k: 0 | 1, label: string) => {
        const input = h("input", { class: "input range-end", type: "number", min: a.min, max: a.max, step: "any", "aria-label": label, value: String((ranges[a.tag] ?? [a.min, a.max])[k]), onchange: () => {
          const now = ranges[a.tag] ?? [a.min, a.max], next = ranges[a.tag] = typedRange(a, now, k, input.value);
          ends.forEach((el, i) => { el.value = String(next[i]); });
          if (next !== now) remake();
        } }) as HTMLInputElement;
        return input;
      };
      const ends = [end(0, t("download.rangeFrom", { axis: axisLabel(a.tag) })), end(1, t("download.rangeTo", { axis: axisLabel(a.tag) }))];
      const span = h("span", { class: "range-ends", hidden: !kept.has(a.tag) },
        ends[0]!, h("span", { class: "meta", "aria-hidden": "true" }, "–"), ends[1]!);
      return h("div", { class: "variable-row" }, h("label", { class: "option-row" }, box, h("span", { class: "option-name" }, axisLabel(a.tag))), span);
    }));
  };
  /** The axis settings the download is made at: the sliders', with the axes kept as sliders over their ranges; an effect keeps none (core/effects). */
  const downloadAxes = () => { const s = store.get(); return s.settings.effect ? s.settings.axes : keptVariable(source().axes, s.settings.axes, kept, ranges); };
  /** The font the download is made from: the user's own, or an alphabet's with every weight when Weight is kept as a slider. */
  const source = () => { readChoices(); const s = store.get(), all = slidingFont(s.font); return all !== s.font && kept.has("wght") && !s.settings.effect ? all : s.font; };
  /** The user's own value on each axis; an alphabet's Weight is the one its strokes are at. */
  const ownAxes = () => { const s = store.get(), from = source(); return from === s.font ? s.settings.axes : { wght: from.axes[0]!.default, ...s.settings.axes }; };
  /** Each font the download holds, the user's own first. */
  const members = () => familyMembers(source(), downloadAxes(), family);
  let browserInfo = savedInfo();
  /** The details of the font on show: its own, which came with its project, else the ones this browser keeps. */
  const about = (): About => store.get().settings.about ?? browserInfo;
  const maker = () => makerInfo(store.get().font, about());
  const fillInfo: (() => void)[] = [];
  const infoField = (key: keyof InfoText, label: Key, attrs: Record<string, string>, bad?: { test: RegExp; text: Key }) => {
    const id = `font-${key}`;
    const input = h("input", { class: "input", id, type: "text", autocomplete: "off", spellcheck: "false", ...attrs }) as HTMLInputElement;
    const error = h("p", { class: "meta field-error", id: `${id}-error`, hidden: true }, bad ? t(bad.text) : "");
    const check = () => {
      const wrong = !!bad && input.value.trim() !== "" && !bad.test.test(input.value.trim());
      error.hidden = !wrong;
      if (wrong) { input.setAttribute("aria-invalid", "true"); input.setAttribute("aria-describedby", error.id); }
      else { input.removeAttribute("aria-invalid"); input.removeAttribute("aria-describedby"); }
    };
    fillInfo.push(() => {
      if (document.activeElement !== input) input.value = about()[key] ?? "";
      check();
    });
    input.addEventListener("input", () => {
      // A font with details of its own keeps them to itself; the change is heard below, like any other of the font.
      if (store.get().settings.about) return store.update((s) => withAbout(s, { ...s.settings.about, [key]: input.value }));
      browserInfo = { ...browserInfo, [key]: input.value };
      try { localStorage.setItem(INFO_KEY, JSON.stringify(browserInfo)); } catch { /* kept until the page closes */ }
      show();
      if (panel.matches(":popover-open")) again();
    });
    return h("div", { class: "info-field" }, h("label", { class: "meta", for: id }, t(label)), input, error);
  };
  const infoBox = h("details", { class: "fold font-info" },
    h("summary", { class: "label" }, t("download.info")),
    infoField("designer", "download.designer", { maxlength: "80" }),
    infoField("url", "download.url", { maxlength: "200", inputmode: "url", placeholder: "https://" }, { test: ADDRESS, text: "download.urlBad" }),
    infoField("version", "download.version", { maxlength: "8", inputmode: "decimal", placeholder: "1.0" }, { test: VERSION, text: "download.versionBad" }));
  // Details swaps the panel for the Character check view; Back and closing the panel swap it back.
  const showCheck = (on: boolean) => {
    main.hidden = on;
    check.panel.hidden = !on;
    (on ? check.backButton : check.details).focus();
  };
  const check = characterCheck(store, () => showCheck(false));
  check.details.addEventListener("click", () => showCheck(true));
  // The Font check has a view of its own in the same way.
  const showFaults = (on: boolean) => {
    main.hidden = on;
    faults.panel.hidden = !on;
    (on ? faults.backButton : faults.details).focus();
  };
  const faults = fontCheck(store, () => showFaults(false));
  faults.details.addEventListener("click", () => showFaults(true));
  const subsetOptions = SUBSETS.map((s) => h("option", { value: s }));
  const subsetSelect = h("select", { class: "input", id: "characters", onchange: () => store.update((s) => setSubset(s, subsetSelect.value as Subset)) }, ...subsetOptions);
  // The text a text set keeps; emptying it keeps the last text, so the field shows that again on leaving it.
  const subsetTextInput = h("input", { class: "input", id: "subset-text", type: "text", maxlength: SUBSET_TEXT_MAX, autocomplete: "off", spellcheck: "false", "aria-describedby": "subset-text-hint" }) as HTMLInputElement;
  subsetTextInput.addEventListener("input", () => store.update((s) => setSubsetText(s, subsetTextInput.value)));
  subsetTextInput.addEventListener("change", () => { subsetTextInput.value = store.get().settings.subsetText; });
  const subsetLacks = h("p", { class: "meta", role: "status", hidden: true });
  const subsetTextField = h("div", { class: "info-field" },
    h("label", { class: "meta", for: "subset-text" }, t("download.subsetText")), subsetTextInput,
    h("p", { class: "meta", id: "subset-text-hint" }, t("download.subsetTextHint")), subsetLacks);
  // The CSS for the files of the ZIP, copied once they are made; the button says so for a moment.
  let copiedTimer = 0;
  const copyCss = h("button", { class: "text-button", type: "button", disabled: true, onclick: () => {
    const web = webFormat(formats());
    if (!made || !web) return;
    void navigator.clipboard.writeText(cssNow(web)).then(() => {
      copyCss.textContent = t("download.copied");
      clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => { copyCss.textContent = t("download.copyCss"); }, 2000);
    }, () => { /* the browser refused the clipboard: nothing was copied, and the button stays as it was */ });
  } }, t("download.copyCss"));
  // The CSS itself, folded, so a developer sees what is copied (persona round 20.12).
  const cssCode = h("pre", { class: "css-code" });
  const cssView = h("details", { class: "use-help" }, h("summary", {}, t("download.cssShow")), cssCode);
  // The whole project as a file (core/project), with the user's own font file in it, to go on later or elsewhere.
  const saveProject = h("button", { class: "secondary-button", type: "button", onclick: async () => {
    const s = store.get(), base = uprightFont(baseFont(s.font));
    const font = base.local ? { fileName: base.local.fileName, bytes: await fontBytes(base.files.upright) } : null;
    const said = aboutGiven(about());
    const text = writeProject(withAbout(s, s.settings.about || Object.keys(said).length ? said : undefined), linkText(s), font, versions(), false, { family, sliders: [...kept] });
    saveBlob(new Blob([text], { type: "application/json" }), `${fileStem(names ?? madeNames(s.font, s.name ?? "", s.font.axes, s.settings.axes))}${PROJECT_EXTENSION}`, saveProject);
  } }, t("download.saveProject"));
  const licenseSize = h("span", { class: "file-size" });
  const licenseName = h("span", { class: "file-name" }), licenseNeed = h("span", { class: "meta" }, t("download.required"));
  const licenseRow = h("li", { class: "file is-locked" }, h("span", { class: "lock", "aria-hidden": "true" }), licenseName, licenseNeed, licenseSize);
  const licenseSummary = h("summary", { class: "label" });
  const licenseBody = h("p", {});
  const [before = "", after = ""] = t("download.fullLicense").split("{link}");
  const fullLicense = h("p", { class: "meta" }, before, h("a", { href: "https://openfontlicense.org", target: "_blank", rel: "noopener" }, "openfontlicense.org"), after);
  const progressText = h("p", { class: "meta" });
  const progress = h("div", { class: "download-progress", hidden: true }, h("div", { class: "progress-bar" }), progressText);
  const errorTitle = h("p", { class: "label notice-title" });
  const errorBody = h("p", { class: "meta" });
  const errorCode = h("p", { class: "meta notice-code" });
  const ttfOnly = h("button", { class: "primary-button", type: "button", onclick: () => void saveTtfOnly() }, t("download.ttfOnly"));
  const retry = h("button", { class: "text-button", type: "button", onclick: () => void make() }, t("common.tryAgain"));
  const notice = h("div", { class: "notice", role: "alert", hidden: true }, errorTitle, errorBody, errorCode, h("div", { class: "notice-actions" }, ttfOnly, retry));
  const zipSize = h("span", { class: "button-meta" });
  const title = h("h2", { id: "download-title", class: "visually-hidden", tabindex: "-1" }, t("download.title"));
  const saveText = document.createTextNode(t("download.zip"));
  const save = h("button", { class: "primary-button is-wide", type: "button", disabled: true, onclick: () => saveZip() }, saveText, zipSize);
  // Problems the file will carry, said last before the button (design S7 V4); each has its own fix.
  const breakLine = h("p", { class: "meta" });
  const holdButton = h("button", { class: "text-button", type: "button", onclick: () => {
    const broken = breakNotice(store.get());
    if (broken) store.update((s) => setAxis(s, broken.tag, broken.holds));
    // The block hides with this button and the ZIP button waits for the new file, so the title takes the focus.
    title.focus();
  } }, t("download.holdValue"));
  const bareLine = h("p", { class: "meta" }, t("download.nothingDrawn"));
  const droppedLines = h("div", {});
  let addTo: Subset = "all";
  const addButton = h("button", { class: "text-button", type: "button", onclick: () => {
    store.update((s) => setSubset(s, addTo));
    title.focus();
  } });
  const problems = h("div", { class: "download-field download-problems", hidden: true },
    h("p", { class: "label notice-title" }, t("download.beforeTitle")), bareLine, breakLine, droppedLines, h("div", { class: "notice-actions" }, holdButton, addButton));

  // The fields scroll when the window is short; what the user has to see before saving, and the button, stay put.
  const body = h("div", { class: "download-body" },
    h("div", { class: "download-head" }, title, preview),
    h("div", { class: "download-field" }, h("label", { class: "meta", for: "font-name" }, t("download.fontName")), nameInput, nameHintLine),
    h("div", { class: "download-field" },
      h("p", { class: "meta" }, t("download.files")),
      h("ul", { class: "files" },
        ttfRow.el, woff2Row.el,
        licenseRow),
      moreFormats,
      // Where the files go next, per program, for a first-time user (persona round 20.12).
      useHelp,
      copyCss, cssView, saveProject),
    variableField,
    familyField,
    h("div", { class: "download-field" }, h("label", { class: "meta", for: "characters" }, t("download.characters")), h("span", { class: "select-field" }, subsetSelect), subsetTextField),
    check.row,
    faults.row,
    infoBox,
    h("details", { class: "fold license" }, licenseSummary, licenseBody, fullLicense));
  const foot = h("div", { class: "download-foot" }, progress, notice, problems, saleRow(store, catalog, () => title.focus()), save);
  const main = h("div", { class: "download-main", id: "download-font", role: "tabpanel", "aria-labelledby": "download-tab-font" }, body, foot);
  // A line over the foot while fields are hidden under it, so a cut field does not read as the window's end.
  const markCut = () => foot.classList.toggle("is-over", body.scrollHeight - body.clientHeight - body.scrollTop > 1);
  body.addEventListener("scroll", markCut, { passive: true });
  const sizes = new ResizeObserver(markCut);
  for (const part of [body, ...body.children]) sizes.observe(part);
  // Three ways out of the window (design 22.12, 23.12): the font's files, a picture of a text set in it (ui/picture), or
  // pages that show it as a PDF (ui/sheet).
  const shared = {
    make: async () => {
      const s = store.get();
      const own = madeNames(s.font, s.name ?? "", s.font.axes, s.settings.axes, lookOf(s.settings));
      return (await makeFont(s.font, s.settings.axes, lookOf(s.settings), own, "all", "")).bytes;
    },
    family: () => names?.family ?? "",
    stem: () => { const s = store.get(); return fileStem(madeNames(s.font, s.name ?? "", s.font.axes, s.settings.axes, lookOf(s.settings))); },
    failText: (e: unknown) => failText(e instanceof MakeError ? e : new MakeError("INSTANCE_FAILED", String(e)), store.get().font.family),
    missing: (words: string) => { const s = store.get(), set = charsOf(s.font); return set ? lackedLetters(s, words, set) : []; },
    boxes: () => { const s = store.get(); return begunEmpty(s) ? previewFamily(s.font) : null; },
    save: (blob: Blob, name: string) => saveBlob(blob, name),
    svg: makeSvg,
    label: async () => {
      const font = catalog.fonts.find((f) => f.id === "recursive");
      if (!font) return null;
      const axes = Object.fromEntries(Object.entries(LABEL).filter(([tag]) => font.axes.some((a) => a.tag === tag))), look = { options: [], tracking: 0, wordSpacing: 0, leading: null, effect: null };
      return (await makeFont(font, axes, look, madeNames(font, "", font.axes, axes), "all", "")).bytes;
    },
  };
  const picture = picturePanel(store, shared);
  const everyMember = () => { const s = store.get(); return familyMembers(s.font, s.settings.axes, { weights: true, italics: true }); };
  const sheet = sheetPanel(store, {
    ...shared,
    hasMembers: () => everyMember().length > 1,
    members: async (text) => {
      const s = store.get(), look = lookOf(s.settings), out: { name: string; weight: number; font: Uint8Array }[] = [];
      for (const m of everyMember()) {
        const weight = m.settings.wght ?? m.weight ?? m.font.axes.find((a) => a.tag === "wght")?.default, names = madeNames(m.font, s.name ?? "", m.font.axes, m.settings, look, undefined, m.weight, m.linked);
        const style = [typeof weight === "number" ? WEIGHT_NAMES[m.weight ?? weight] : null, leans(names.style) ? "Italic" : null].filter(Boolean).join(" ") || (typeof weight === "number" ? "" : "Regular");
        out.push({ name: `${style}${typeof weight === "number" ? ` ${Math.round(weight)}` : ""}`.trim(), weight: typeof weight === "number" ? weight : 0, font: (await makeFont(m.font, m.settings, look, names, "text", text)).bytes });
        if (m.font !== s.font) forgetFont(m.font);
      }
      // From the lightest to the boldest, the font as it is in its place among them.
      return out.sort((a, b) => a.weight - b.weight);
    },
    chars: () => charsOf(store.get().font),
    size,
    sheet: makeSheet,
  });
  const TABS = ["font", "picture", "sheet"] as const;
  type Tab = (typeof TABS)[number];
  let tab: Tab = "font";
  /** The panel beside the font's files that is on show. */
  const side = () => (tab === "picture" ? picture : tab === "sheet" ? sheet : null);
  const tabs = TABS.map((id) => h("button", { class: "download-tab", id: `download-tab-${id}`, type: "button", role: "tab", "aria-controls": `download-${id}`, onclick: () => openTab(id) }, t(`download.tab.${id}`)));
  const tabBar = h("div", { class: "download-tabs", role: "tablist", "aria-label": t("download.title"), onkeydown: tabArrows(() => tabs, (_, i) => openTab(TABS[i]!)) }, ...tabs);
  const markTabs = () => tabs.forEach((button, i) => { const on = TABS[i] === tab; button.setAttribute("aria-selected", String(on)); button.tabIndex = on ? 0 : -1; });
  /** Stops waiting for the part openAt is to show. */
  let stopLooking = () => {};
  // Only the tab on show makes its file.
  const openTab = (to: Tab) => {
    if (to === tab) return;
    stopLooking();
    side()?.hide();
    tab = to;
    markTabs();
    main.hidden = to !== "font";
    clearTimeout(timer);
    job++;
    stopWoff2();
    // Closed, it is made as the window opens.
    if (!panel.matches(":popover-open")) return;
    const now = side();
    if (now) now.show(); else { show(); void make(); }
  };
  markTabs();
  /** The window at the part that says whether the font may be sold. */
  const openFont = () => { openTab("font"); button.click(); };
  // The window's first Tab stop, out of sight until it has the focus: over the fields to the button that saves. While
  // the file is being made, the focus waits here and goes on once the button can be pressed.
  const skip = h("a", { class: "skip-link", href: "#download", onclick: (e) => {
    e.preventDefault();
    const to = [...panel.querySelectorAll<HTMLButtonElement>(".download-foot > .primary-button, .picture-saves > .primary-button")].find((b) => b.offsetParent);
    if (!to?.disabled) return to?.focus();
    const ready = new MutationObserver(() => {
      if (document.activeElement === skip && to.disabled) return;
      ready.disconnect();
      if (document.activeElement === skip) to.focus();
    });
    ready.observe(to, { attributes: true, attributeFilter: ["disabled"] });
  } }, t("download.skip"));
  const panel = h("section", { class: "download", id: "download", popover: "auto", role: "dialog", "aria-labelledby": "download-title" }, skip, tabBar, main, picture.el, sheet.el, check.panel, faults.panel);

  let names: MadeNames | null = null;
  let made: Made | null = null;
  let zip: Blob | null = null;
  let job = 0;
  let timer = 0;
  // The font's own characters, read once per font: a set can only leave out what the font draws.
  let chars: { font: CatalogFont; set: ReadonlySet<number> } | null = null;
  let reading: CatalogFont | null = null;
  const charsOf = (font: CatalogFont) => {
    if (chars?.font === font) return chars.set;
    if (reading !== font) {
      reading = font;
      fontChars(font)
        .then((set) => { chars = { font, set }; if (store.get().font === font) { show(); if (panel.matches(":popover-open")) side()?.changed(false); } }, () => { /* unread: no set warning */ })
        .finally(() => { if (reading === font) reading = null; });
    }
    return null;
  };

  const formats = () => store.get().settings.formats;
  const hasSliders = (settings: Readonly<Record<string, AxisSetting>>) => Object.values(settings).some((v) => typeof v !== "number");
  /** Whether the WOFF2 can come in parts: the set the user keeps spans more than one. */
  const splits = (): boolean => {
    const s = store.get(), set = charsOf(s.font), kept = subsetCodePoints(s.settings.subset, s.settings.subsetText, Object.keys(s.font.mixed?.drawings ?? {}).filter((c) => [...c].length === 1).join(""));
    if (!set) return false;
    const keep = kept && new Set(kept);
    return webParts([...set].filter((c) => !keep || keep.has(c))).length > 1;
  };
  const inParts = () => split && formats().includes("woff2") && splits();
  /** The faces the web code names: an OTF's hold no sliders. */
  const lineNamesOf = (font: CatalogFont, settings: Readonly<Record<string, number>>) => { const s = store.get(); return lineNames(font, s.name ?? "", font.axes, settings, lookOf(s.settings), maker()); };
  const webFaces = (web: string): readonly WebFace[] => made!.fonts.map((f) => (web === "otf" ? f.fixed : { names: f.names, settings: f.settings, ...(web === "woff2" && f.parts && inParts() ? { parts: f.parts } : {}) }));
  const cssNow = (web: NonNullable<ReturnType<typeof webFormat>>) => webCss(webFaces(web), source().axes, store.get().font.category, web, made!.stands);

  // While a letter is drawn the sample does not load the font made of it, so the name asks for it here, unseen until it is there.
  let named = "";
  const nameIn = (font: CatalogFont) => {
    named = font.id;
    preview.style.visibility = "hidden";
    const seen = () => { if (named === font.id) preview.style.visibility = ""; };
    loadPreview(font).then(() => { seen(); return loadStretched(font); }).catch(seen);
  };

  const nameSubsets = () => subsetOptions.forEach((o, i) => { o.textContent = subsetLabel(SUBSETS[i]!, allGlyphs(store.get())); });
  const show = () => {
    const s = store.get();
    readChoices();
    weightsRow.box.checked = family.weights;
    italicsRow.box.checked = family.italics;
    fillVariable(s.font);
    variableList.hidden = !!s.settings.effect;
    variableNote.hidden = !s.settings.effect;
    const all = members(), { weight, linked } = all[0]!;
    const said = madeNames(s.font, s.name ?? "", source().axes, downloadAxes(), lookOf(s.settings), maker(), weight, linked), alone = all.length === 1 && !!s.name;
    names = alone ? titled(said) : said;
    if (document.activeElement !== nameInput) nameInput.value = s.name ?? defaultFamily(s.font);
    nameInput.placeholder = defaultFamily(s.font);
    preview.textContent = names.family;
    preview.style.fontFamily = `var(--fx, "fb-none"), ${sampleFamilies(s)}`;
    if (named !== s.font.id) nameIn(s.font);
    preview.style.fontVariationSettings = drawnSettings(s);
    preview.style.fontFeatureSettings = featureSettings(s);
    const stem = fileStem(names);
    ttfRow.name.textContent = `${stem}.ttf`;
    splitField.hidden = !s.settings.formats.includes("woff2") || !splits();
    woff2Row.name.textContent = inParts() ? `${PARTS_FOLDER}/${stem}-*.woff2` : `${stem}.woff2`;
    showSplit();
    const fixedStem = fileStem(madeNames(s.font, s.name ?? "", source().axes, fixedSettings(downloadAxes(), ownAxes()), lookOf(s.settings), maker(), weight, linked));
    otfRow.name.textContent = `${fixedStem}.otf`;
    ufoRow.name.textContent = `${fixedStem}.ufo`;
    lineRow.name.textContent = `${fileStem(lineNamesOf(source(), fixedSettings(downloadAxes(), ownAxes())))}.ttf, .svg`;
    fixedNote.hidden = !hasSliders(downloadAxes());
    // An axis kept as a slider is in the file at its own range, not at the value that breaks letters.
    const found = breakNotice(s);
    const broken = found && !Array.isArray(downloadAxes()[found.tag]) ? found : null;
    breakLine.hidden = holdButton.hidden = !broken;
    breakLine.textContent = broken ? breakText(broken) : "";
    // The letters the person reads and writes: the interface's and the sample's languages, and the browser's.
    const set = charsOf(s.font), added = scriptChars(s.settings.scripts);
    const dropped = set ? warnedLanguages(currentLang(), SAMPLES[s.sample].lang, navigator.languages).flatMap((lang) => {
      const language = LANGUAGE_LETTERS[lang], letters = droppedLetters(s.settings.subset, lang, set, added);
      return language && letters.length > 0 ? [{ name: language.name, letters }] : [];
    }) : [];
    droppedLines.replaceChildren(...dropped.map((d) => h("p", { class: "meta" }, droppedText(d.name, d.letters))));
    addTo = keepingSubset(dropped.flatMap((d) => d.letters));
    addButton.hidden = dropped.length === 0;
    addButton.textContent = dropped.length === 1 ? t("download.addLetters", { language: t(dropped[0]!.name) }) : t("check.addMissing");
    const bare = nothingDrawn(s);
    bareLine.hidden = !bare;
    const count = (broken ? 1 : 0) + (bare ? 1 : 0) + dropped.length;
    problems.hidden = count === 0;
    saveText.textContent = count > 0 ? tn("download.zipProblems", count) : t("download.zip");
    nameSubsets();
    subsetSelect.value = s.settings.subset;
    subsetTextField.hidden = s.settings.subset !== "text";
    const has = charsOf(s.font), lacking = has ? lackedLetters(s, s.settings.subsetText, has) : [];
    subsetLacks.hidden = !lacking.length;
    subsetLacks.textContent = lacking.length ? t(begunEmpty(s) ? "preview.notDrawn" : "preview.notInFont", { letters: lacking.slice(0, 12).join(" ") + (lacking.length > 12 ? " …" : "") }) : "";
    if (document.activeElement !== subsetTextInput) subsetTextInput.value = s.settings.subsetText;
    const ofl = isOfl(s.font) || choseOfl(s.font, about());
    for (const fill of fillInfo) fill();
    licenseRow.hidden = !ofl && !saleOf(s.font).may;
    licenseName.textContent = ofl ? "OFL.txt" : "License.txt";
    licenseNeed.hidden = !ofl;
    fullLicense.hidden = !ofl;
    const hint = nameHint(s.font);
    nameHintLine.textContent = hint ?? "";
    nameHintLine.hidden = !hint;
    licenseSummary.textContent = licenseTitle(s.font, about());
    licenseBody.textContent = licenseText(s.font);
    if (s.settings.formats.some((f) => f === "otf" || f === "ufo" || f === "line")) moreFormats.open = true;
    for (const [r, f] of [[ttfRow, "ttf"], [woff2Row, "woff2"], [otfRow, "otf"], [ufoRow, "ufo"], [lineRow, "line"]] as const) {
      r.box.checked = s.settings.formats.includes(f);
      // The last format left can't be turned off: a ZIP with only the license is no download.
      r.box.disabled = r.box.checked && s.settings.formats.length === 1;
    }
    const offers = familyOffers(source().axes, downloadAxes());
    weightsRow.el.hidden = !offersWeights(source(), downloadAxes());
    // A font drawn from its own italic is the italic already, and so is an opened one.
    italicsRow.el.hidden = !offers.italics || isItalic(s.font);
    familyField.hidden = weightsRow.el.hidden && italicsRow.el.hidden;
    const fonts = familyField.hidden ? 1 : all.length;
    familyCount.hidden = fonts === 1;
    familyCount.textContent = tn("download.familyCount", fonts);
    const inList = t("download.weightNames").split("|");
    weightsRow.name.textContent = t("download.familyWeights", { names: listText(weightsOf(source(), downloadAxes()).map((w) => inList[w / 100 - 1] ?? String(w))) });
    // The user's own weight may stand in Word's list under a name of its own, beside the family that has the bold.
    const linkedNow = fonts === 1 ? null : buttonFamily(all.map((m) => madeNames(s.font, s.name ?? "", source().axes, m.settings, lookOf(s.settings), maker(), m.weight, m.linked)));
    familyLinked.hidden = !linkedNow;
    if (linkedNow) familyLinked.textContent = [family.weights && !weightsRow.el.hidden && ownRegular(source().axes, downloadAxes()) !== null ? t("download.ownRegular") : "", t(linkedNow.bold && linkedNow.lean ? "download.familyLinked" : linkedNow.bold ? "download.linkedBold" : "download.linkedItalic", { name: linkedNow.name })].filter(Boolean).join(" ");
    wordHelp.textContent = t("download.use.word", { name: menuName(names) });
    // Only of the files that come along.
    for (const line of ttfHelp) line.hidden = !formats().includes("ttf");
    webHelp.hidden = !formats().includes("woff2");
    useHelp.hidden = ttfHelp[0]!.hidden && webHelp.hidden;
    familyDrawn.hidden = fonts === 1 || !Object.keys(s.settings.drawings).some((c) => followsWeight(s, c) === false);
  };

  /** What a page saves by the parts, once they are made. */
  function showSplit(): void {
    const parts = inParts() ? made?.fonts[0]?.parts : undefined, bytes = (list: NonNullable<typeof parts>) => size(list.reduce((n, p) => n + p.woff2.length, 0));
    splitHint.textContent = parts ? t("download.splitLoads", { part: bytes(parts.slice(0, 1)), all: bytes(parts) }) : "";
  }

  type Now = "making" | "woff2" | "fixed" | "ready" | "failed" | "woff2-failed";
  const state = (now: Now) => {
    progress.hidden = now !== "making" && now !== "woff2" && now !== "fixed";
    progressText.textContent = t(now === "woff2" ? "download.makingWoff2" : "download.making");
    notice.hidden = now !== "failed" && now !== "woff2-failed";
    ttfOnly.hidden = now !== "woff2-failed";
    save.hidden = now === "woff2-failed";
    save.disabled = copyCss.disabled = now !== "ready";
    // A UFO alone is nothing a page can load.
    const web = webFormat(formats());
    copyCss.hidden = !web;
    if (made && now === "ready" && web) cssCode.textContent = cssNow(web);
    cssView.hidden = now !== "ready" || !web;
    woff2Row.meta.classList.toggle("is-failed", now === "woff2-failed");
    if (now !== "ready") zipSize.textContent = "";
    if (now === "making") { savedNote.remove(); for (const m of [ttfRow.meta, woff2Row.meta, otfRow.meta, ufoRow.meta, licenseSize]) m.textContent = ""; check.update(null, "", false); }
    if (now === "woff2") woff2Row.meta.textContent = "";
    if (now === "woff2-failed") woff2Row.meta.textContent = t("download.fileFailed");
  };

  const fail = (now: "failed" | "woff2-failed", e: MakeError) => {
    errorTitle.textContent = t(now === "failed" ? "download.failed" : "download.woff2Failed");
    errorBody.textContent = now === "failed" ? failText(e, store.get().font.family)
      : /memory|RangeError/i.test(e.message) ? t("download.noMemory")
      : t("download.woff2Retry");
    errorCode.textContent = t("download.code", { code: now === "failed" ? "FB-BUILD-01" : "FB-BUILD-02", detail: e.code });
    if (now === "failed") console.warn(`Fontbend couldn't make the font: ${e.code} ${e.message}`);
    state(now);
  };

  /** Makes each font's TTF (and the license), then whatever the chosen formats still need. */
  async function make() {
    const id = ++job;
    const s = store.get();
    const own = names!;
    const look = lookOf(s.settings);
    const all = members(), values = ownAxes();
    stopWoff2();
    made = zip = null;
    state("making");
    try {
      const licensed = licenseFor(s.font, own.family, about()).catch(() => { throw new MakeError("LICENSE_FAILED", "the license file didn't load"); });
      const fonts: Made["fonts"] = [];
      // One at a time: each build holds the whole font in the worker, and the first file is the one the check reads.
      for (const [i, m] of all.entries()) {
        if (all.length > 1) progressText.textContent = t("download.makingFamily", { n: i + 1, total: all.length });
        const n = i === 0 ? own : madeNames(m.font, s.name ?? "", m.font.axes, m.settings, look, maker(), m.weight, m.linked);
        const { bytes, turkishFix } = await makeFont(m.font, m.settings, look, n, s.settings.subset, s.settings.subsetText);
        // Another weight's letters are needed only here.
        if ((m.weight || m.font.mixed?.weights) && m.font !== s.font) forgetFont(m.font);
        if (id !== job) return;
        // Made with the font, so the names and values are the ones this download was asked for.
        const fixed = hasSliders(m.settings) ? fixedSettings(m.settings, values) : null;
        fonts.push({ font: m.font, names: n, settings: m.settings, ttf: bytes, file: withDrawings(bytes), fixed: fixed
          ? { names: ((said) => (n.menu === undefined ? said : titled(said)))(madeNames(m.font, s.name ?? "", m.font.axes, fixed, look, maker(), m.weight, m.linked)), settings: fixed, files: {} }
          : { names: n, settings: m.settings as Readonly<Record<string, number>>, ttf: bytes, files: {} } });
        if (i === 0) { check.update(bytes, `${fileStem(n)}.ttf`, turkishFix); nameSubsets(); }
      }
      const license = await licensed;
      if (id !== job) return;
      const { axes } = source();
      made = { fonts, license, stands: standIns(fonts.map((f) => ({ face: f, font: f.ttf })), axes, s.font.category), lines: new Map() };
      // The rows name the user's own font, so they give its size; the family line counts the rest.
      ttfRow.meta.textContent = size(fonts[0]!.file.length);
      licenseSize.textContent = license ? size(license.bytes.length) : "";
    } catch (err) {
      if (id === job) fail("failed", err instanceof MakeError ? err : new MakeError("INSTANCE_FAILED", String(err)));
      return;
    }
    await pack(id);
  }

  /** Makes the WOFF2, OTF and UFO files when they are chosen and missing, then the ZIP of the chosen files. */
  async function pack(id = job) {
    if (!made) return;
    const m = made;
    // Until the new ZIP is ready there is nothing to save.
    save.disabled = true;
    const cut = inParts();
    if (formats().includes("woff2") && m.fonts.some((f) => !(cut ? f.parts : f.woff2))) {
      state("woff2");
      try {
        for (const f of m.fonts) {
          if (cut && !f.parts) {
            const parts: NonNullable<MadeFont["parts"]>[number][] = [];
            for (const p of await cutFont(f.ttf)) {
              if (id !== job) return;
              parts.push({ id: p.id, range: p.range, woff2: await makeWoff2(p.ttf) });
            }
            f.parts = parts;
          }
          if (!cut && !f.woff2) f.woff2 = await makeWoff2(f.ttf);
          if (id !== job) return;
        }
      } catch (err) {
        const e = err instanceof MakeError ? err : new MakeError("WOFF2_FAILED", String(err));
        if (id === job && e.code !== "CANCELLED") fail("woff2-failed", e);
        return;
      }
    }
    const packed = cut ? m.fonts[0]?.parts?.reduce((n, p) => n + p.woff2.length, 0) : m.fonts[0]?.woff2?.length;
    if (packed) woff2Row.meta.textContent = size(packed);
    showSplit();
    const chosen = formats(), otf = chosen.includes("otf"), ufo = chosen.includes("ufo");
    // A member whose sliders were all that set it apart is the same font without them, so it is made once.
    const stems = m.fonts.map((f) => fileStem(f.fixed.names)), singles = m.fonts.filter((_, i) => stems.indexOf(stems[i]!) === i);
    if (singles.some(({ fixed: { files } }) => (otf && !files.otf) || (ufo && !files.ufo))) {
      state("fixed");
      try {
        const s = store.get();
        for (const { font, fixed } of singles) {
          const needs = { otf: otf && !fixed.files.otf, ufo: ufo && !fixed.files.ufo };
          if (!needs.otf && !needs.ufo) continue;
          fixed.ttf ??= (await makeFont(font, fixed.settings, lookOf(s.settings), fixed.names, s.settings.subset, s.settings.subsetText)).bytes;
          if (id !== job) return;
          const more = await convertFont(fixed.ttf, fileStem(fixed.names), needs.otf, needs.ufo, movesDrawn(s) ? {} : s.settings.drawings);
          fixed.files = { ...fixed.files, ...more };
          if (id !== job) return;
        }
      } catch (err) {
        if (id === job) fail("failed", err instanceof MakeError ? err : new MakeError("CONVERT_FAILED", String(err)));
        return;
      }
    }
    const lines = new Map<string, LineFiles>();
    if (chosen.includes("line")) {
      try {
        const s = store.get(), look = { ...lookOf(s.settings), effect: null };
        for (const { font, fixed } of singles) {
          const names = lineNamesOf(font, fixed.settings), stem = fileStem(names);
          if (lines.has(stem)) continue;
          if (!m.lines.has(stem)) {
            state("fixed");
            const { bytes } = await makeFont(font, lineSettings(font.axes, fixed.settings), look, names, s.settings.subset, s.settings.subsetText);
            if (id !== job) return;
            m.lines.set(stem, await lineFiles(bytes, stem, names.family));
            if (id !== job) return;
          }
          lines.set(stem, m.lines.get(stem)!);
        }
      } catch (err) {
        if (id === job) fail("failed", err instanceof MakeError ? err : new MakeError("CONVERT_FAILED", String(err)));
        return;
      }
    }
    const line = [...lines.values()][0];
    if (line) {
      lineRow.meta.textContent = size(line.files.reduce((n, f) => n + f.bytes.length, 0));
      lineSample.setAttribute("viewBox", line.sample.box.join(" "));
      linePath.setAttribute("d", line.sample.d);
    }
    lineSample.toggleAttribute("hidden", !line);
    const first = singles[0]!.fixed.files;
    if (first.otf) otfRow.meta.textContent = size(first.otf.bytes.length);
    if (first.ufo) ufoRow.meta.textContent = size(first.ufo.reduce((n, f) => n + f.bytes.length, 0));
    const files: MadeFile[] = m.fonts.map((f) => ({ names: f.names, ...(chosen.includes("ttf") ? { ttf: f.file } : {}), ...(chosen.includes("woff2") && !cut ? { woff2: f.woff2! } : {}) }));
    // A web kit beside the fonts: the CSS that loads them and a page that shows them (core/webcode).
    const s = store.get(), web = webFormat(chosen), encoder = new TextEncoder();
    const kit = web ? [
      ...(cut ? m.fonts.flatMap((f) => f.parts!.map((p) => ({ name: partFile(f.names, p.id), bytes: p.woff2 }))) : []),
      { name: WEB_CSS, bytes: encoder.encode(cssNow(web)) },
      { name: "specimen.html", bytes: encoder.encode(specimenHtml(webFaces(web), source().axes, WEB_CSS, s.settings.subset === "text" ? s.settings.subsetText : s.text ?? SAMPLES[s.sample].line, codePoints(readTables(m.fonts[0]!.ttf).get("cmap")!), axisLabel)) },
    ] : [];
    const bytes = await makeZip([...downloadFiles(files, m.license, singles.map(({ fixed: { files: f } }) => ({ ...(otf && f.otf ? { otf: f.otf } : {}), ...(ufo && f.ufo ? { ufo: f.ufo } : {}) })), [...lines.values()].flatMap((l) => l.files)), ...kit]);
    if (id !== job) return;
    zip = new Blob([bytes as BlobPart], { type: "application/zip" });
    zipSize.textContent = size(bytes.length);
    state("ready");
  }

  // Said under the button that was pressed, on whichever tab; a browser may save without showing it.
  const savedNote = h("p", { class: "meta download-saved", role: "status" });
  const saveBlob = (blob: Blob, name: string, pressed: Element | null = null) => {
    saved();
    if (pressed) pressed.after(savedNote);
    else [...panel.querySelectorAll<HTMLElement>(".download-foot")].find((f) => f.offsetParent)?.append(savedNote);
    savedNote.textContent = t("download.saved", { file: name });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const saveZip = () => {
    if (!zip || !names) return;
    saveBlob(zip, `${fileStem(names)}.zip`);
    // What a font was downloaded with stays its choice, also where it came from the font before.
    families.set(choicesFor, family);
    sliders.set(choicesFor, [...kept]);
  };
  async function saveTtfOnly() {
    if (!made || !names) return;
    const bytes = await makeZip(downloadFiles(made.fonts.map((f) => ({ names: f.names, ttf: f.file })), made.license));
    saveBlob(new Blob([bytes as BlobPart], { type: "application/zip" }), `${fileStem(names)}.zip`);
  }

  // Typing a name or moving a slider remakes the file after a short pause, only while the panel is open.
  const later = () => { clearTimeout(timer); timer = window.setTimeout(make, 250); };
  /** The font made before is not this one any more, so nothing is packed or saved from it while the new one is waited for. */
  const again = () => { stopWoff2(); job++; made = zip = null; state("making"); later(); };
  panel.addEventListener("beforetoggle", (e) => { if ((e as ToggleEvent).newState === "open") show(); });
  panel.addEventListener("toggle", (e) => {
    const open = (e as ToggleEvent).newState === "open";
    button.setAttribute("aria-expanded", String(open));
    tallest = 0;
    panel.style.removeProperty("--tallest");
    savedNote.remove();
    if (open) {
      void faults.update();
      const now = side();
      if (now) now.show(); else void make();
      // A dialog takes the keyboard, as the menus do: the button that opened it keeps the focus otherwise.
      // After the click, so the button does not take it back.
      requestAnimationFrame(() => { if (panel.matches(":popover-open") && !panel.contains(document.activeElement)) tabs[TABS.indexOf(tab)]!.focus(); });
    } else {
      stopLooking(); clearTimeout(timer); job++; stopWoff2(); side()?.hide(); picture.el.hidden = tab !== "picture"; sheet.el.hidden = tab !== "sheet"; main.hidden = tab !== "font"; check.panel.hidden = true; faults.panel.hidden = true;
      if (panel.contains(document.activeElement)) button.focus();
    }
  });
  button.setAttribute("aria-expanded", "false");
  // The window stays as tall as it has been while open: with a shorter picture or tab its foot moved up from under the
  // pointer, and the next press fell outside and closed it.
  let tallest = 0;
  new ResizeObserver(() => {
    const now = panel.offsetHeight;
    if (now <= tallest) return;
    tallest = now;
    panel.style.setProperty("--tallest", `${now}px`);
  }).observe(panel);

  store.subscribe((now, before) => {
    const remake = now.font !== before.font || now.settings.axes !== before.settings.axes || now.settings.options !== before.settings.options || now.settings.tracking !== before.settings.tracking || now.settings.wordSpacing !== before.settings.wordSpacing || now.settings.leading !== before.settings.leading || now.settings.level !== before.settings.level || now.settings.subset !== before.settings.subset || now.settings.subsetText !== before.settings.subsetText || now.settings.about !== before.settings.about || now.name !== before.name;
    const repack = now.settings.formats !== before.settings.formats;
    const other = side();
    // Closed, it is brought up to date as it opens.
    if (!panel.matches(":popover-open")) return;
    if (other) { show(); other.changed(remake); return; }
    if (!remake && !repack) return;
    show();
    void faults.update();
    if (remake) again();
    else if (made) { zip = null; void pack(++job); }
  });
  show();
  /** Opens the window at the Font check, from the note about an opened file. */
  const openFaults = () => { openTab("font"); panel.showPopover(); showFaults(true); };
  /** Opens the window where a font is converted, its specimen is made, or its CSS is. */
  const openAt = (at: "convert" | "specimen" | "css") => {
    openTab(at === "specimen" ? "sheet" : "font");
    // The CSS shows again once the file is made.
    if (at === "css") { store.update((s) => setFormat(s, "woff2", true)); cssView.hidden = true; }
    panel.showPopover();
    const part = at === "convert" ? moreFormats : at === "css" ? cssView : null;
    if (!part) return tabs[TABS.indexOf(tab)]!.focus();
    part.open = true;
    const seen = new ResizeObserver(() => { if (!part.offsetHeight) return; seen.disconnect(); part.querySelector("summary")!.focus({ preventScroll: true }); part.scrollIntoView({ block: at === "css" ? "start" : "nearest" }); });
    stopLooking = () => seen.disconnect();
    seen.observe(part);
  };
  /** The choices an opened project was saved with, for the font on show. */
  const choose = ({ family: whole, sliders: tags }: DownloadChoices) => {
    const id = uprightFont(baseFont(store.get().font)).id;
    families.set(id, whole);
    sliders.set(id, tags);
    choicesFor = "";
    variableFor = null;
    remake();
  };
  return { button, panel, openFont, openFaults, openAt, choose };
}
