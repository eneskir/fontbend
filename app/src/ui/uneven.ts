/**
 * "Find uneven pairs" in the Pair spacing part of the Adjust panel: the pairs that stand out in a font with pair
 * spacing of its own (core/uneven), each with a button that puts it right as if its room had been set by hand.
 */
import { drawnNow, featureSettings, setKern, setKerns, type EditorState } from "../core/editor";
import { accented, KERN_RANGE, kernRoom, pairChars } from "../core/kern";
import { lettersOf } from "../core/letters";
import { baseFont } from "../core/mixing";
import { outlineOf } from "../core/shapes";
import type { Outline } from "../core/svg";
import { ownWay, unevenPairs, written, type Uneven } from "../core/uneven";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { drawnSettings, drawnValues } from "./drawn";
import { fontBytes, fontForLetters, loadPreview, previewFamily, sampleFamilies } from "./faces";

/** Pairs shown at once; the rest come up as these are put right. */
const SHOWN = 10;
const LATIN = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"], CURVED = "’", STRAIGHT = "'", MARKS = [".", ",", STRAIGHT, CURVED, "-"];
const OTHERS = [[/\p{Script=Cyrillic}/u, "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюя"], [/\p{Script=Greek}/u, "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρσςτυφχψω"]] as const;

/** The size pairs are laid out at to be measured: widths come in tenths of a thousandth of an em. */
const SIZE = 100;
/** The room the font gives each pair, in thousandths of an em, as the page itself lays it out. */
function roomIn(state: EditorState, pairs: readonly string[]): ReadonlyMap<string, number> {
  const row = (kern: 0 | 1) => {
    const el = h("div", {}, ...pairs.map((p) => h("span", {}, p)));
    el.style.fontFeatureSettings = `"kern" ${kern}, "liga" 0, "clig" 0, "calt" 0`;
    return el;
  };
  const [plain, spaced] = [row(0), row(1)], host = h("div", { class: "pair-measure", "aria-hidden": "true" }, plain, spaced);
  host.style.fontFamily = `"${previewFamily(state.font)}"`;
  host.style.fontSize = `${SIZE}px`;
  host.style.fontVariationSettings = drawnSettings(state);
  document.body.append(host);
  const wide = (el: Element) => [...el.children].map((c) => c.getBoundingClientRect().width), [before, after] = [wide(plain), wide(spaced)];
  host.remove();
  return new Map(pairs.map((p, i) => [p, Math.round(((after[i]! - before[i]!) * 1000) / SIZE)]));
}

async function look(state: EditorState, text: string): Promise<Uneven[]> {
  const [bytes, plain] = await Promise.all([fontForLetters(state.font, drawnNow(state)), fontBytes(state.font.files.upright), loadPreview(state.font)]);
  const letterOf = lettersOf(bytes, false), values = drawnValues(state), letters: Record<string, Outline> = {};
  for (const c of [...LATIN, ...MARKS, ...OTHERS.flatMap(([script, all]) => (script.test(text) ? [...all] : []))]) {
    const l = letterOf(c, values);
    if (l?.ink.length) letters[c] = { d: outlineOf(l.ink), advance: Math.round(l.advance) };
  }
  // The typewriter's apostrophe goes the way of the curved one, where a font has both.
  if (letters[CURVED]) delete letters[STRAIGHT];
  const chars = Object.keys(letters), room = roomIn(state, chars.flatMap((a) => chars.filter((b) => written(a, b)).map((b) => a + b)));
  const own = ownWay(plain), hand = baseFont(state.font).category === "handwriting";
  return unevenPairs(letters, (a, b) => room.get(a + b) ?? 0, (a, b) => !hand && !own(a, b));
}

/** `pick`: opens a pair in the slider above, to set by eye. */
export function unevenList(store: Store, pick: (pair: string) => void) {
  const status = h("p", { class: "meta", role: "status", hidden: true });
  const all = h("button", { class: "text-button", type: "button", hidden: true }, t("doctor.fixAll"));
  const list = h("ul", { class: "pair-list" });
  const find = h("button", { class: "text-button", type: "button", onclick: () => { open = true; void run(); } }, t("kern.find"));
  const el = h("div", { class: "pair-finder" }, find, h("div", { class: "field-head" }, status, all), list);
  let open = false, asked = 0, timer = 0, found: readonly Uneven[] = [];

  const change = (s: EditorState, { pair, move }: Uneven): [string, number][] => {
    const { kerns, pairing } = s.settings, room = Math.max(KERN_RANGE.min, Math.min(KERN_RANGE.max, kernRoom(kerns, pairing.accents, ...pairChars(pair)!) + move));
    return [pair, ...(pair.includes(CURVED) ? [pair.replace(CURVED, STRAIGHT)] : [])].map((p) => [p, room]);
  };
  const fix = (some: readonly Uneven[]) => {
    found = found.filter((f) => !some.includes(f));
    show();
    // All at once, but where one of them follows another: ÁV takes AV's room.
    store.update((s) => some.some((f) => accented(f.pair)) ? some.reduce((state, f) => change(state, f).reduce((st, [p, room]) => setKern(st, p, room), state), s) : setKerns(s, Object.fromEntries(some.flatMap((f) => change(s, f)))));
  };
  all.addEventListener("click", () => { fix(found); find.focus(); });

  const say = (text: string) => { status.textContent = text; status.hidden = !text; };
  const show = () => {
    const s = store.get(), held = [...list.querySelectorAll(".pair-fix")].indexOf(document.activeElement!);
    say(found.length ? t("kern.found", { n: found.length }) : t("kern.good"));
    all.hidden = found.length < 2;
    list.replaceChildren(...found.slice(0, SHOWN).map((f) => {
      const sample = h("button", { class: "pair-sample", type: "button", "aria-label": t("kern.open", { pair: f.pair }), onclick: () => pick(f.pair) }, f.pair);
      sample.style.fontFamily = `var(--fx, "fb-none"), ${sampleFamilies(s)}`;
      sample.style.fontVariationSettings = drawnSettings(s);
      sample.style.fontFeatureSettings = featureSettings(s);
      return h("li", {}, sample, h("span", { class: "meta" }, t(f.why === "far" ? "kern.far" : "kern.touching")),
        h("button", { class: "text-button pair-fix", type: "button", "aria-label": `${t("doctor.fix")}: ${f.pair}`, onclick: () => fix([f]) }, t("doctor.fix")));
    }));
    if (held >= 0) ([...list.querySelectorAll<HTMLElement>(".pair-fix")][Math.min(held, found.length - 1)] ?? find).focus();
  };
  const run = async () => {
    const id = ++asked, s = store.get();
    if (!found.length) say(t("kern.finding"));
    try {
      const seen = await look(s, s.text ?? document.documentElement.lang);
      if (id !== asked) return;
      found = seen;
      show();
    } catch {
      if (id === asked) say(t("kern.findFailed"));
    }
  };

  /** Called when the font or its sliders changed. `possible`: the font has pairs that could stand out. */
  const update = (possible: boolean) => {
    el.hidden = !possible;
    clearTimeout(timer);
    if (!open) return;
    asked++;
    if (!possible) { open = false; found = []; list.replaceChildren(); all.hidden = true; say(""); return; }
    timer = window.setTimeout(() => void run(), 400);
  };
  return { el, update };
}
