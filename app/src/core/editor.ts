import type { About } from "./about";
import { lastRead } from "./lastRead";
import { drawnTags, clampToReach } from "./axis";
import { BLANK_SHA256 } from "./blank";
import type { CatalogFont } from "./catalog";
import { MIXABLE, baseFont, mixedFont, withBase, withOwn } from "./mixing";
import { drawable, inOrder, type Drawing } from "./draw";
import { weighs } from "./drawnWeight";
import { effectText, type Effect } from "./effects";
import { kitText, type Kit } from "./kit";
import { withWritten } from "./fromBlank";
import { codingText, type Coding } from "./coding";
import type { Script } from "./scripts";
import { AMOUNT, livingText, type Living } from "./living";
import { KERN_RANGE, kernRoom, pairChars, PAIRING, type Pairing } from "./kern";
import { isPlain, TWEAKABLE, type Tweak } from "./tweak";
import { italicFont, uprightFont } from "./italic";
import { FORMATS, type FontSettings } from "./settings";
import { isMarked, NO_MARKS, type Marks } from "./marks";
import { readShapes } from "./shapes";
import { LEADING, ONE_WIDTH, TRACKING, WORD_SPACING, wordShare } from "./spacing";
import { SUBSET_TEXT_MAX, type Subset } from "./subsets";
import { oneLine, type SampleId } from "./samples";
import { variantOf } from "./variants";

/** The one owner of what the editor shows; every view is derived from it. */
export type EditorState = {
  readonly font: CatalogFont;
  readonly settings: FontSettings;
  readonly sample: SampleId;
  /** What the user typed into the preview; replaces the sample's first line when set. */
  readonly text: string | null;
  /** The sample's size in px; null until the user picks one, and the window decides until then (`sizeFor`). */
  readonly size: number | null;
  /** The name the user gave the font they are making; null keeps the suggestion. */
  readonly name: string | null;
  /** The piece of work this is: another one for each font, link or kept font that is opened, the same for every change of it. */
  readonly work: object;
};

/** Whether two states are the same piece of work, so what was begun in one may go into the other. */
export const sameWork = (a: EditorState, b: EditorState): boolean => a.work === b.work && baseFont(a.font) === baseFont(b.font);

/**
 * The letters a small picture of the font shows: the usual ones, or, for an alphabet drawn from nothing that lacks one
 * of them, the first of those it has, as the others are empty boxes.
 */
export function pictured({ font, settings }: EditorState, usual: string): string {
  if (baseFont(font).local?.sha256 !== BLANK_SHA256 || settings.kit) return usual;
  const has = [...new Set([...Object.keys(settings.drawings), ...Object.keys(settings.mix)])].filter((c) => MIXABLE.test(c));
  return has.length === 0 || [...usual].every((c) => has.includes(c)) ? usual : has.slice(0, [...usual].length).join("");
}

export function startEditing(font: CatalogFont, sample: SampleId = "pangram"): EditorState {
  return { font, settings: freshSettings(font), sample, text: null, size: null, name: null, work: {} };
}

/** The size the sample shows at: the user's, else 96 px, or 48 px in a window too short for two lines of 96. */
export const sizeFor = (size: number | null, shortWindow: boolean): number => size ?? (shortWindow ? 48 : 96);

const freshSettings = (font: CatalogFont): FontSettings => ({
  schemaVersion: 1,
  source: font.local ? { kind: "local", sha256: font.local.sha256 } : { kind: "catalog", id: font.id },
  mix: {},
  axes: {},
  options: [],
  tracking: 0,
  wordSpacing: 0,
  leading: null,
  subset: "all",
  subsetText: "",
  italic: false,
  kit: null,
  tweaks: {},
  drawings: {},
  homes: {},
  kerns: {},
  pairing: PAIRING,
  living: null,
  coding: null,
  fill: false,
  figures: false,
  oneWidth: false,
  scripts: {},
  level: false,
  effect: null,
  formats: ["ttf", "woff2"],
});

/** Switching fonts starts from the new font's defaults and name, and keeps the text and size. */
export function selectFont(state: EditorState, font: CatalogFont): EditorState {
  return font.id === uprightFont(baseFont(state.font)).id ? state : startFont(state, font);
}

/** A new font from `font`, also when the one being edited was made from it as well. */
export const startFont = (state: EditorState, font: CatalogFont): EditorState => ({ ...state, font, settings: freshSettings(font), name: null, work: {} });

/**
 * Takes `char` from the catalog font `from`, or back to the font's own with null; the font becomes
 * the mixed one (core/mixing). `fonts`: the catalog, for the donors' names.
 */
export function setMix(state: EditorState, char: string, from: string | null, fonts: readonly CatalogFont[]): EditorState {
  if (!MIXABLE.test(char) || (state.settings.mix[char] ?? null) === from || from === uprightFont(baseFont(state.font)).id) return state;
  const { [char]: _old, ...rest } = state.settings.mix;
  const mix = from === null ? rest : { ...rest, [char]: from };
  const { missingMix: before = {}, ...settings } = state.settings, { [char]: _missing, ...missingMix } = before;
  return keepWeight({ ...state, font: mixedFont(baseFont(state.font), mix, fonts, state.settings), settings: { ...settings, mix, ...(Object.keys(missingMix).length && { missingMix }) } });
}

/** An alphabet made from numbers has a Weight slider once a letter is drawn in it; one whose Weight was moved has it without one too, so the Weight is never lost. */
export const keepWeight = (state: EditorState): EditorState => (state.settings.axes.wght === undefined ? state : withWeight(state));
/** An alphabet made from numbers with its Weight slider, whether a letter is drawn in it or not. */
export const withWeight = (state: EditorState): EditorState =>
  !state.settings.kit || state.font.axes.some((a) => a.tag === "wght") ? state : { ...state, font: withOwn(state.font, { weight: true }) };

/** The font's own italic on or off, its mixed letters kept; nothing for a font without an italic file. */
export function setItalic(state: EditorState, on: boolean): EditorState {
  const upright = uprightFont(baseFont(state.font));
  const styled = on ? italicFont(upright) : upright;
  if (!styled || on === state.settings.italic) return state;
  return { ...state, font: withBase(state.font, styled), settings: { ...state.settings, italic: on } };
}

/** `char` drawn with `tweak` (core/tweak), or as the font draws it with null or no change. */
export function setTweak(state: EditorState, char: string, tweak: Tweak | null): EditorState {
  if (!TWEAKABLE.test(char)) return state;
  const { [char]: old, ...rest } = state.settings.tweaks;
  if (!old && (!tweak || isPlain(tweak))) return state;
  const tweaks = tweak && !isPlain(tweak) ? { ...rest, [char]: tweak } : rest;
  return { ...state, font: withOwn(state.font, { tweaks }), settings: { ...state.settings, tweaks } };
}

/** `char` drawn as `drawing` (core/draw), or back to the font's own with null. */
export const setDrawing = (state: EditorState, char: string, drawing: Drawing | null): EditorState => setDrawings(state, { [char]: drawing });

/** Several letters at once, each drawn or back to the font's own. */
export function setDrawings(state: EditorState, change: Readonly<Record<string, Drawing | null>>): EditorState {
  const drawings = { ...state.settings.drawings }, homes = { ...state.settings.homes }, weight = ownWeight(state);
  let changed = false;
  for (const [char, drawing] of Object.entries(change)) {
    const old = drawings[char];
    if (!drawable(char) || (!old && !drawing)) continue;
    changed = true;
    delete drawings[char];
    if (drawing) drawings[char] = drawing;
    if (old && drawing) continue;
    // A letter drawn for the first time belongs to the weight it was drawn beside.
    if (drawing && weight !== null && weighs(char)) homes[char] = weight; else delete homes[char];
  }
  return changed ? withDrawings(state, drawings, homes) : state;
}

/** A drawing laid aside put back as it was, `home` and all: the weight it follows from, undefined for one that stays as drawn. */
export function bringBack(state: EditorState, char: string, drawing: Drawing, home: number | undefined): EditorState {
  const { [char]: _home, ...homes } = state.settings.homes;
  return withDrawings(state, { ...state.settings.drawings, [char]: drawing }, home === undefined ? homes : { ...homes, [char]: home });
}

/** The place on the font's own Weight slider; null without one, as an alphabet of the user's own and a Weight Fontbend draws take every letter along. */
export function ownWeight(state: EditorState): number | null {
  const axis = state.settings.kit ? undefined : baseFont(state.font).axes.find((a) => a.tag === "wght" && !a.synthetic && a.min < a.max);
  if (!axis) return null;
  const at = state.settings.axes.wght;
  return Math.round(Math.min(axis.max, Math.max(axis.min, typeof at === "number" ? at : axis.default)));
}

/** Whether the letter the user drew follows the font's Weight, or stays as drawn; null where that is no question. */
export const followsWeight = (state: EditorState, char: string): boolean | null =>
  ownWeight(state) === null || !weighs(char) || !(char in state.settings.drawings) ? null : char in state.settings.homes;

/** Lets a drawn letter follow the font's Weight from where the slider stands, or stay as drawn. */
export function setFollows(state: EditorState, char: string, on: boolean): EditorState {
  const weight = ownWeight(state), { [char]: _home, ...rest } = state.settings.homes;
  if (weight === null || followsWeight(state, char) !== !on) return state;
  return withDrawings(state, state.settings.drawings, on ? { ...rest, [char]: weight } : rest);
}

/** The blank alphabet's letters put together from `kit`'s numbers (core/kit), or its empty slots again with null; drawn letters stay. */
export function setKit(state: EditorState, kit: Kit | null): EditorState {
  const { kit: old } = state.settings;
  if ((old && kitText(old)) === (kit && kitText(kit)) || baseFont(state.font).local?.sha256 !== BLANK_SHA256) return state;
  return keepWeight({ ...state, font: withOwn(state.font, { kit }), settings: { ...state.settings, kit } });
}

const withDrawings = (state: EditorState, drawings: FontSettings["drawings"], homes = state.settings.homes): EditorState => {
  const kept = inOrder(drawings);
  return keepWeight({ ...state, font: withOwn(state.font, { drawings: kept, homes }), settings: { ...state.settings, drawings: kept, homes } });
};

const shapesOf = lastRead(readShapes);
/** The state of a share link with the shapes kept beside it (core/shapes), so its drawn letters stay editable. */
export function withShapes(state: EditorState, text: string | undefined): EditorState {
  const kept = [...shapesOf(text ?? "")].filter(([c]) => c in state.settings.drawings);
  return kept.length ? withDrawings(state, { ...state.settings.drawings, ...Object.fromEntries(kept.map(([c, shapes]) => [c, { ...state.settings.drawings[c]!, shapes }])) }) : state;
}

/** The notes and locks the user left for an AI. */
export const marksOf = (state: EditorState): Marks => state.settings.marks ?? NO_MARKS;
export function withMarks(state: EditorState, marks: Marks): EditorState {
  const { marks: old, ...settings } = state.settings;
  return JSON.stringify(old ?? NO_MARKS) === JSON.stringify(marks) ? state : { ...state, settings: isMarked(marks) ? { ...settings, marks } : settings };
}

/** The font with its maker's details (core/about); undefined for a font that says nothing of them itself. */
export function withAbout(state: EditorState, about: About | undefined): EditorState {
  const { about: old, ...settings } = state.settings;
  return JSON.stringify(old) === JSON.stringify(about) ? state : { ...state, settings: about ? { ...settings, about } : settings };
}

/** The room between the two characters of `pair` (core/kern), held inside its range; null gives the font's own back, and so does 0 unless the pair would follow another. */
export const setKern = (state: EditorState, pair: string, room: number | null): EditorState => setKerns(state, { [pair]: room });

/** Several pairs at once. */
export function setKerns(state: EditorState, change: Readonly<Record<string, number | null>>): EditorState {
  const kerns: Record<string, number> = { ...state.settings.kerns };
  let changed = false;
  // 0 stays only against a pair it would follow, so those come first.
  const all = Object.entries(change), zero = ([, room]: [string, number | null]) => room !== null && Math.round(room) === 0;
  for (const [pair, room] of [...all.filter((p) => !zero(p)), ...all.filter(zero)]) {
    const chars = pairChars(pair), old = kerns[pair];
    if (!chars) continue;
    const value = room === null ? null : Math.round(Math.min(KERN_RANGE.max, Math.max(KERN_RANGE.min, room)));
    delete kerns[pair];
    const kept = !!value || (value === 0 && kernRoom(kerns, state.settings.pairing.accents, ...chars) !== 0);
    if (kept) kerns[pair] = value!;
    changed ||= (kept ? value : undefined) !== old;
  }
  return changed ? { ...state, font: withOwn(state.font, { kerns }), settings: { ...state.settings, kerns } } : state;
}

/** Whether pairs hold for accented letters too, and whether every pair is evened out (core/kern). */
export function setPairing(state: EditorState, change: Partial<Pairing>): EditorState {
  const pairing = { ...state.settings.pairing, ...change };
  return { ...state, font: withOwn(state.font, { pairing }), settings: { ...state.settings, pairing } };
}

/** Letters that change as they repeat (core/living), or stay as they are with null; nothing for a font taking letters from itself. */
export function setLiving(state: EditorState, living: Living | null, fonts: readonly CatalogFont[]): EditorState {
  const { living: old, mix } = state.settings;
  if ((old && livingText(old)) === (living && livingText(living)) || (living?.kind === "font" && living.from === uprightFont(baseFont(state.font)).id)) return state;
  const { kit, tweaks, drawings, homes, kerns, pairing, coding, fill, figures, oneWidth, scripts } = state.settings;
  return keepWeight({ ...state, font: mixedFont(baseFont(state.font), mix, fonts, { kit, tweaks, drawings, homes, kerns, pairing, living, coding, fill, figures, oneWidth, scripts }), settings: { ...state.settings, living } });
}

/** Written letters in their places, and the signs that follow from them (core/fromBlank). Where some were written more than once, the letters go through their shapes as they repeat (core/living), each only a little changed. */
export function setHandwriting(state: EditorState, written: Readonly<Record<string, Drawing>>): EditorState {
  const next = setDrawings(state, withWritten(state.settings.drawings, written));
  if (next.settings.living || !Object.keys(written).some(variantOf)) return next;
  const living: Living = { kind: "hand", amount: AMOUNT.min };
  return { ...next, font: withOwn(next.font, { living }), settings: { ...next.settings, living } };
}

/** The signs of code, the zero and the terminal's marks (core/coding); one that asks for nothing is none. */
export function setCoding(state: EditorState, coding: Coding | null): EditorState {
  const { coding: old } = state.settings, next = coding && (coding.signs || coding.zero || coding.terminal) ? coding : null;
  return (old && codingText(old)) === (next && codingText(next)) ? state : { ...state, font: withOwn(state.font, { coding: next }), settings: { ...state.settings, coding: next } };
}

/** Builds the letters and signs the font lacks from its own (core/fill), or leaves them out. */
export const setFill = (state: EditorState, fill: boolean): EditorState =>
  state.settings.fill === fill ? state : { ...state, font: withOwn(state.font, { fill }), settings: { ...state.settings, fill } };

/** Makes the figures as wide as each other (core/figures), or leaves them as the font has them. */
export const setFigures = (state: EditorState, figures: boolean): EditorState =>
  state.settings.figures === figures ? state : { ...state, font: withOwn(state.font, { figures }), settings: { ...state.settings, figures } };

/** Draws every letter into a cell as wide as the next (core/oneWidth), or leaves them as the font has them. */
export const setOneWidth = (state: EditorState, oneWidth: boolean): EditorState =>
  state.settings.oneWidth === oneWidth ? state : { ...state, font: withOwn(state.font, { oneWidth }), settings: { ...state.settings, oneWidth } };

/** An alphabet the font lacks (core/scripts), its letters taken from the catalog font `from`, or left out again with null; nothing for the font itself. */
export function setScript(state: EditorState, script: Script, from: string | null, fonts: readonly CatalogFont[]): EditorState {
  const { [script]: old, ...rest } = state.settings.scripts;
  if ((old ?? null) === from || from === uprightFont(baseFont(state.font)).id) return state;
  const scripts = from ? { ...rest, [script]: from } : rest;
  // The script picker knows only the built-in catalog. Keep credits for letters borrowed from the library.
  return { ...state, font: withOwn(state.font, { scripts }, fonts), settings: { ...state.settings, scripts } };
}

/** Lines as tall on every system, with text in their middle (core/spacing), or as the font has them. */
export const setLevel = (state: EditorState, level: boolean): EditorState =>
  state.settings.level === level ? state : { ...state, settings: { ...state.settings, level } };

/** Draws every letter with `effect` (core/effects), or without one with null. */
export function setEffect(state: EditorState, effect: Effect | null): EditorState {
  const { effect: old } = state.settings;
  return (old && effectText(old)) === (effect && effectText(effect)) ? state : { ...state, settings: { ...state.settings, effect } };
}

/** A value equal to the default is dropped, so "changed" means "has an entry". */
export function setAxis(state: EditorState, tag: string, value: number): EditorState {
  const axis = state.font.axes.find((a) => a.tag === tag);
  if (!axis) return state;
  const v = clampToReach(axis, value);
  // The same value again changes nothing, so it makes no step to undo.
  if ((state.settings.axes[tag] ?? axis.default) === v) return state;
  const { [tag]: _old, ...rest } = state.settings.axes;
  const axes = v === axis.default ? rest : { ...rest, [tag]: v };
  return { ...state, settings: { ...state.settings, axes } };
}

export type Format = FontSettings["formats"][number];

/** Turns a file format on or off for the download; the last one left stays on. */
export function setFormat(state: EditorState, format: Format, on: boolean): EditorState {
  const now = state.settings.formats;
  if (now.includes(format) === on) return state;
  const formats = on ? FORMATS.filter((f) => f === format || now.includes(f)) : now.filter((f) => f !== format);
  return formats.length === 0 ? state : { ...state, settings: { ...state.settings, formats } };
}

const subsetLine = (text: string) => [...text].slice(0, SUBSET_TEXT_MAX).join("");

/** A text set starts from the preview's first line, the text the user is looking at. */
export function setSubset(state: EditorState, subset: Subset): EditorState {
  if (state.settings.subset === subset) return state;
  let subsetText = "";
  if (subset === "text") {
    subsetText = subsetLine(oneLine(state));
    if (!subsetText.trim()) subsetText = subsetLine(oneLine({ ...state, text: null }));
  }
  return { ...state, settings: { ...state.settings, subset, subsetText } };
}

/** The text set's text; an empty one keeps the last, as a set with no letters makes no font. */
export function setSubsetText(state: EditorState, text: string): EditorState {
  const kept = subsetLine(text);
  return state.settings.subset !== "text" || kept.trim() === "" || kept === state.settings.subsetText ? state : { ...state, settings: { ...state.settings, subsetText: kept } };
}

/** Every axis back to its default and every letter option off; an alphabet made from numbers (core/kit) is the font itself, and stays, as do the faults put right in it. */
export function resetAxes(state: EditorState): EditorState {
  return { ...state, font: mixedFont(uprightFont(baseFont(state.font)), {}, [], { kit: state.settings.kit, tweaks: {}, drawings: {}, kerns: {}, pairing: PAIRING, living: null, coding: null, fill: state.settings.fill, scripts: {} }), settings: { ...state.settings, axes: {}, options: [], tracking: 0, wordSpacing: 0, leading: null, mix: {}, missingMix: {}, italic: false, tweaks: {}, drawings: {}, homes: {}, kerns: {}, pairing: PAIRING, living: null, coding: null, figures: false, oneWidth: false, scripts: {}, effect: null } };
}

/** Whether the font is an alphabet of the user's own, started empty. */
export const isOwnAlphabet = (state: EditorState): boolean => baseFont(state.font).local?.sha256 === BLANK_SHA256;

/** Everything at its default, but the letters and pairs of an alphabet of the user's own, which has no design to go back to. */
export function resetSettings(state: EditorState): EditorState {
  const plain = resetAxes(state);
  if (!isOwnAlphabet(state)) return plain;
  const { drawings, homes, kerns, pairing } = state.settings;
  return { ...plain, font: withOwn(plain.font, { drawings, homes, kerns, pairing }), settings: { ...plain.settings, drawings, homes, kerns, pairing } };
}

/** Turns a letter option (core/options) on or off; the list stays sorted. */
export function setOption(state: EditorState, tag: string, on: boolean): EditorState {
  const now = state.settings.options;
  if (now.includes(tag) === on) return state;
  const options = on ? [...now, tag].sort() : now.filter((o) => o !== tag);
  return { ...state, settings: { ...state.settings, options } };
}

/** Only the letter options among `tags`, the ones the font has; the same state when nothing goes. */
export function keepFontOptions(state: EditorState, tags: readonly string[]): EditorState {
  const options = state.settings.options.filter((o) => tags.includes(o));
  return options.length === state.settings.options.length ? state : { ...state, settings: { ...state.settings, options } };
}

/** Sets letter spacing (thousandths of an em), held inside its range; 0 is the font's own. */
export function setTracking(state: EditorState, value: number): EditorState {
  const tracking = Math.round(Math.min(TRACKING.max, Math.max(TRACKING.min, value)));
  return tracking === state.settings.tracking ? state : { ...state, settings: { ...state.settings, tracking } };
}

/** Sets word spacing (thousandths of an em added to the font's own space), held inside its range; 0 is the font's own. */
export function setWordSpacing(state: EditorState, value: number): EditorState {
  const wordSpacing = Math.round(Math.min(WORD_SPACING.max, Math.max(WORD_SPACING.min, value)));
  return wordSpacing === state.settings.wordSpacing ? state : { ...state, settings: { ...state.settings, wordSpacing } };
}

/** The word spacing the font takes where its sliders stand. `columns`: its letters and its space are all as wide (core/spacing `inColumns`), so it takes none. */
export const wordsAdded = (state: EditorState, columns: boolean): number => state.settings.wordSpacing * wordSpacingShare(state, columns);
/** How much of it that is, 0 to 1. */
export const wordSpacingShare = (state: EditorState, columns: boolean): number =>
  columns ? 0 : state.font.axes.some((a) => a.tag === ONE_WIDTH) ? wordShare(axisValue(state, ONE_WIDTH)) : 1;

/** Sets line height (hundredths of an em), held inside its range; null, or the font's own value, keeps the font's own. */
export function setLeading(state: EditorState, value: number | null, own: number | null): EditorState {
  const v = value === null ? null : Math.round(Math.min(LEADING.max, Math.max(LEADING.min, value)));
  const leading = v === own ? null : v;
  return leading === state.settings.leading ? state : { ...state, settings: { ...state.settings, leading } };
}

/** CSS letter-spacing, word-spacing and line-height for the spacing chosen; the font's own when none. `columns` as in `wordsAdded`. */
export const spacingStyle = (state: EditorState, columns = false) => ({
  letterSpacing: state.settings.tracking ? `${state.settings.tracking / 1000}em` : "normal",
  wordSpacing: wordsAdded(state, columns) ? `${wordsAdded(state, columns) / 1000}em` : "normal",
  lineHeight: state.settings.leading === null ? "" : String(state.settings.leading / 100),
});

/** CSS font-feature-settings for the letter options turned on. */
export const featureSettings = (state: EditorState): string =>
  // Browsers part the letters a font joins once they are spaced, and stop swapping letters by their neighbours; the made font, whose spacing is its own, does both.
  [...state.settings.options, ...(state.settings.tracking ? ["liga", "clig", "calt"] : [])].map((o) => `"${o}" 1`).join(", ") || "normal";

/** The value an axis shows: the user's when set (the low end of a range), else the default. */
export function axisValue(state: EditorState, tag: string): number {
  const set = state.settings.axes[tag];
  if (set !== undefined) return typeof set === "number" ? set : set[0];
  return state.font.axes.find((a) => a.tag === tag)!.default;
}

/** The axes Fontbend has to draw to show the state: those it adds that have moved, with the ones that come with them (axis.ts). */
export const drawnNow = (state: EditorState): string[] => drawnTags(state.font.axes, state.settings.axes);

/** Whether an axis Fontbend draws has moved, so only the font with it drawn can show it (core/previewFont). */
export const movesDrawn = (state: EditorState): boolean => drawnNow(state).length > 0;

/** Whether an axis Fontbend draws was moved between two states of the same font. */
export const drawnMoved = (before: EditorState, now: EditorState): boolean =>
  now.font.axes.some((a) => a.synthetic === "drawn" && now.settings.axes[a.tag] !== before.settings.axes[a.tag]);

/** Every axis's value as the sliders show it. */
export function axisValues(state: EditorState): Record<string, number> {
  return Object.fromEntries(state.font.axes.map((a) => [a.tag, axisValue(state, a.tag)]));
}

/** CSS font-variation-settings for every axis, so the browser never picks one by itself; `values` may differ from the sliders' (ui/drawn.ts). */
export function variationSettings(state: EditorState, values: Readonly<Record<string, number>> = axisValues(state)): string {
  return state.font.axes.map((a) => `"${a.tag}" ${values[a.tag] ?? axisValue(state, a.tag)}`).join(", ");
}
