/**
 * The way from a font that may not be sold to one that may: Fontbend's own font that looks most like it (twins.json,
 * written by scripts/build-twins.py) takes its place, or lends its letters in place of those of an open font.
 */
import twins from "../twins.json";
import type { CatalogFont } from "./catalog";
import { saleOf } from "./download";
import { setAxis, startFont, type EditorState } from "./editor";
import { uprightFont } from "./italic";
import { baseFont, mixedFont } from "./mixing";

/** Fontbend's own font most like `font`; an opened file goes by its family's name. None for a font nobody compared. */
function twinOf(font: CatalogFont, fonts: readonly CatalogFont[]): CatalogFont | undefined {
  const id = font.local ? font.family.toLowerCase().replace(/[^a-z0-9]+/g, "-") : font.id;
  return fonts.find((f) => f.own && f.id === (twins as Readonly<Record<string, string>>)[id]);
}

/** The lean of an italic, for a font without one. */
const LEAN = -10;

/** What `sellable` gives: the new state, the font it changes to, whether only taken letters change, and whether drawn letters or some settings are left behind. */
export type Sellable = { readonly state: EditorState; readonly font: CatalogFont; readonly letters: boolean; readonly loses: boolean; readonly partly: boolean };

/**
 * `state` over a font anyone may sell, with its settings; null when it may be sold already or no such font is known.
 * A letter drawn over an open font's own is a change of that font, so it stays behind.
 */
export function sellable(state: EditorState, fonts: readonly CatalogFont[]): Sellable | null {
  const sale = saleOf(state.font), base = uprightFont(baseFont(state.font)), old = state.settings;
  if (sale.may || sale.why !== "ofl") return null;
  const credits = state.font.mixed?.credits ?? {}, open = saleOf(base).may === false;
  // The replacement fonts have no Greek or Cyrillic. Swapping donors would drop the entire alphabet.
  if (!open && Object.keys(old.scripts).length) return null;
  const donor = (id: string) => (credits[id] ? twinOf({ id } as CatalogFont, fonts)?.id : id);
  const to = open ? twinOf(base, fonts) : fonts.find((f) => f.id === Object.keys(credits).filter((id) => credits[id]).map(donor)[0]);
  if (!to) return null;
  const start = open ? startFont(state, to) : state, target = open ? to : base;
  const mix = Object.fromEntries(Object.entries(old.mix).flatMap(([char, id]) => { const from = donor(id); return from && from !== target.id ? [[char, from]] : []; }));
  const theirs = (key: string) => open || !!credits[old.mix[[...key][0]!] ?? ""];
  const drawings = Object.fromEntries(Object.entries(old.drawings).filter(([key]) => !theirs(key)));
  const from = old.living?.kind === "font" ? donor(old.living.from) : undefined;
  const living = old.living?.kind === "font" ? (from && from !== target.id ? { ...old.living, from } : null) : old.living;
  const settings = {
    ...old, source: start.settings.source, mix, drawings, living, scripts: {},
    homes: Object.fromEntries(Object.entries(old.homes).filter(([key]) => key in drawings)),
    ...(open && { axes: {}, italic: false }),
  };
  let next: EditorState = { ...start, name: state.name, font: mixedFont(target, mix, fonts, settings), settings };
  if (open) {
    for (const [tag, value] of Object.entries(old.axes)) if (typeof value === "number") next = setAxis(next, tag, value);
    if (old.italic && !next.settings.axes.slnt) next = setAxis(next, "slnt", LEAN);
  }
  // A setting the new font has no slider for, or not as far, and letters of other alphabets.
  const partly = open && (Object.keys(old.scripts).length > 0 || Object.entries(old.axes).some(([tag, v]) => typeof v === "number" && (next.settings.axes[tag] ?? to.axes.find((a) => a.tag === tag)?.default) !== v));
  return { state: next, font: to, partly, letters: !open, loses: Object.keys(drawings).length < Object.keys(old.drawings).length };
}
