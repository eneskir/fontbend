/**
 * The Font check row of the Download panel and the view its Details button opens: the faults in the font's file that
 * show once it is in use (core/doctor), each with a button that puts it right and takes that back.
 */
import { BLANK_SHA256 } from "../core/blank";
import type { CatalogFont } from "../core/catalog";
import { canFix, examine, type Finding } from "../core/doctor";
import { featureSettings, setFill, setLevel, setPairing, type EditorState } from "../core/editor";
import { baseFont } from "../core/mixing";
import { LANGUAGE_LETTERS } from "../core/subsets";
import { currentLang, listText, t, type Key } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { drawnSettings } from "./drawn";
import { fontBytes, sampleFamilies } from "./faces";
import { once } from "./jobs";

/** Letters shown of a long list of missing ones. */
const SHOWN = 44;
/** Languages that write a language's name small inside a sentence. */
const SMALL_NAMES = ["es", "fr", "it", "pt", "ru"];
const languageName = (group: string) => { const name = t(`group.${group}` as Key), lang = currentLang(); return SMALL_NAMES.includes(lang) ? name.toLocaleLowerCase(lang) : name; };

const found = new Map<string, Promise<Finding[]>>();
const findings = (font: CatalogFont): Promise<Finding[]> => once(found, font.id, () => fontBytes(font.files.upright).then(examine));

const isFixed = ({ settings: s }: EditorState, f: Finding): boolean => f.kind === "letters" ? s.fill : f.kind === "pairs" ? s.pairing.even : f.kind === "lines" && s.level;
const put = (s: EditorState, f: Finding, on: boolean): EditorState => f.kind === "letters" ? setFill(s, on) : f.kind === "pairs" ? setPairing(s, { even: on }) : f.kind === "lines" ? setLevel(s, on) : s;

/** An alphabet the user puts together is Fontbend's own, and has none of a file's faults. */
const isOwn = (s: EditorState) => !!s.settings.kit || baseFont(s.font).local?.sha256 === BLANK_SHA256;

/** How many faults of the open font Fontbend can put right and has not. */
export const leftToFix = async (s: EditorState): Promise<number> =>
  isOwn(s) ? 0 : (await findings(baseFont(s.font))).filter((f) => canFix(f) && !isFixed(s, f)).length;

const words = (f: Finding): { title: string; body: string[] } => {
  if (f.kind === "letters") return {
    title: t("doctor.letters"),
    body: [f.languages.length ? t("doctor.lettersBody", { languages: listText(f.languages.map(languageName)) }) : t("doctor.lettersPlain")],
  };
  if (f.kind === "pairs") return { title: t("doctor.pairs"), body: [t("doctor.pairsBody")] };
  if (f.kind === "embed") return { title: t("doctor.embed"), body: [t("doctor.embedBody")] };
  return {
    title: f.off === null ? t("doctor.tall") : t(f.off > 0 ? "doctor.low" : "doctor.high"),
    body: [...(f.off === null ? [] : [t("doctor.offBody", { n: Math.abs(f.off) })]), ...(f.mac === null || f.windows === null ? [] : [t("doctor.tallBody", { mac: f.mac, windows: f.windows })])],
  };
};

/** Up to this many missing letters are named themselves, so one rare sign does not read as an alphabet with holes. */
const NAMED = 6;
const few = (f: Finding): string | null => {
  const lost = f.kind === "letters" ? [...f.missing, ...f.never].filter((c) => /[^\s\u00ad]/u.test(c)) : [];
  return lost.length && lost.length <= NAMED ? t("doctor.lettersFew", { letters: lost.join(" ") }) : null;
};

export function fontCheck(store: Store, back: () => void) {
  const summary = h("p", { class: "meta" });
  const details = h("button", { class: "text-button", type: "button" }, t("check.details"));
  const row = h("div", { class: "download-field" }, h("div", { class: "field-head" }, h("p", { class: "meta" }, t("doctor.title")), details), summary);

  const backButton = h("button", { class: "back-button", type: "button", onclick: back }, t("check.back"));
  const faults = h("ul", { class: "doctor-list" }), none = h("p", { class: "meta", role: "status" });
  let now: readonly Finding[] = [];
  const all = h("button", { class: "primary-button is-wide", type: "button", onclick: () => store.update((s) => now.filter(canFix).reduce((state, f) => put(state, f, true), s)) }, t("doctor.fixAll"));
  const panel = h("div", { class: "check-view", hidden: true }, backButton,
    h("div", {}, h("h2", { class: "title" }, t("doctor.title"))), none, faults, all);

  /** The missing letters, in the font itself once it has them. */
  const letters = (s: EditorState, f: Extract<Finding, { kind: "letters" }>) => {
    const mine = LANGUAGE_LETTERS[currentLang()]?.letters ?? [], all = f.missing.filter((c) => /[^\s\u00ad]/u.test(c));
    // A long list is cut, so the letters of the reader's own language come first in it.
    const seen = [...all.filter((c) => mine.includes(c)), ...all.filter((c) => !mine.includes(c))], el = h("p", { class: "check-sample" }, seen.slice(0, SHOWN).join(" ") + (seen.length > SHOWN ? " …" : ""));
    if (s.settings.fill) {
      el.style.fontFamily = `var(--fx, "fb-none"), ${sampleFamilies(s)}`;
      el.style.fontVariationSettings = drawnSettings(s);
      el.style.fontFeatureSettings = featureSettings(s);
    }
    return el;
  };

  let asked = 0;
  const update = async () => {
    const s = store.get(), id = ++asked;
    row.hidden = isOwn(s);
    if (row.hidden) return;
    const seen = await findings(baseFont(s.font)).catch(() => null);
    if (id !== asked) return;
    now = seen ?? [];
    details.disabled = !now.length;
    none.hidden = !!now.length;
    none.textContent = t(seen ? "doctor.good" : "doctor.failed");
    const left = now.filter((f) => canFix(f) && !isFixed(s, f));
    summary.textContent = !seen ? t("doctor.failed") : left.length ? t("doctor.toFix", { faults: left.map((f) => few(f) ?? words(f).title).join(", ") }) : now.some((f) => isFixed(s, f)) ? t("doctor.fixed") : t("doctor.good");
    all.hidden = left.length < 2;
    // The button pressed is drawn again; the keyboard stays on it.
    const held = [...faults.querySelectorAll("button")].findIndex((b) => b === document.activeElement);
    faults.replaceChildren(...now.map((f) => {
      const { title, body } = words(f), on = isFixed(s, f);
      return h("li", {},
        h("div", { class: "field-head" }, h("h3", { class: "label" }, title), ...(canFix(f) ? [h("button", { class: "text-button", type: "button", "aria-label": `${t(on ? "doctor.undo" : "doctor.fix")}: ${title}`, onclick: () => store.update((state) => put(state, f, !on)) }, t(on ? "doctor.undo" : "doctor.fix"))] : [])),
        ...(on ? [h("p", { class: "meta" }, t("doctor.fixed"))] : body.map((line) => h("p", { class: "meta" }, line))),
        ...(f.kind === "letters" ? [...(f.missing.length ? [letters(s, f)] : []), ...(f.never.length ? [h("p", { class: "meta" }, t("doctor.never", { letters: f.never.join(" ") }))] : [])] : []));
    }));
    if (held >= 0) faults.querySelectorAll("button")[held]?.focus();
  };

  return { row, panel, details, backButton, update };
}
