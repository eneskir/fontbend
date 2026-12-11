import { clampToReach } from "./axis";
import type { CatalogFont } from "./catalog";
import { FORMATS, type FontSettings } from "./settings";
import type { Subset } from "./subsets";
import type { SampleId } from "./samples";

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
};

export function startEditing(font: CatalogFont, sample: SampleId = "pangram"): EditorState {
  return { font, settings: freshSettings(font), sample, text: null, size: null, name: null };
}

/** The size the sample shows at: the user's, else 96 px, or 48 px in a window too short for two lines of 96. */
export const sizeFor = (size: number | null, shortWindow: boolean): number => size ?? (shortWindow ? 48 : 96);

const freshSettings = (font: CatalogFont): FontSettings => ({
  schemaVersion: 1,
  source: font.local ? { kind: "local", sha256: font.local.sha256 } : { kind: "catalog", id: font.id },
  axes: {},
  subset: "all",
  formats: FORMATS,
});

/** Switching fonts starts from the new font's defaults and name, and keeps the text and size. */
export function selectFont(state: EditorState, font: CatalogFont): EditorState {
  return font.id === state.font.id ? state : { ...state, font, settings: freshSettings(font), name: null };
}

/** A value equal to the default is dropped, so "changed" means "has an entry". */
export function setAxis(state: EditorState, tag: string, value: number): EditorState {
  const axis = state.font.axes.find((a) => a.tag === tag);
  if (!axis) return state;
  const v = clampToReach(axis, value);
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

export function setSubset(state: EditorState, subset: Subset): EditorState {
  return state.settings.subset === subset ? state : { ...state, settings: { ...state.settings, subset } };
}

export function resetAxes(state: EditorState): EditorState {
  return { ...state, settings: { ...state.settings, axes: {} } };
}

/** The value an axis shows: the user's when set (the low end of a range), else the default. */
export function axisValue(state: EditorState, tag: string): number {
  const set = state.settings.axes[tag];
  if (set !== undefined) return typeof set === "number" ? set : set[0];
  return state.font.axes.find((a) => a.tag === tag)!.default;
}

/** Whether a Serifs or Softness Fontbend adds has moved, so only the font with them drawn can show it (core/previewFont). */
export const movesDrawn = (state: EditorState): boolean =>
  state.font.axes.some((a) => a.synthetic === "drawn" && state.settings.axes[a.tag] !== undefined);

/** The state with the Serifs and Softness Fontbend adds back at their defaults, every other axis as the user set it. */
export const withoutDrawn = (state: EditorState): EditorState => ({
  ...state,
  settings: { ...state.settings, axes: Object.fromEntries(Object.entries(state.settings.axes).filter(([tag]) => !state.font.axes.some((a) => a.tag === tag && a.synthetic === "drawn"))) },
});

/** Whether a Serifs or Softness Fontbend adds was moved between two states of the same font. */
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
