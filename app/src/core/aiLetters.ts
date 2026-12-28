/**
 * The letters an AI has changed since the user last said they were done with them, each as it was before and as the AI
 * left it, so that the user keeps some and takes others back (ui/live). A letter the user then changes is theirs, and
 * leaves the list.
 */
import { BLANK_SHA256 } from "./blank";
import type { Drawing } from "./draw";
import { withNotes } from "./marks";
import { bringBack, marksOf, sameWork, withMarks, setDrawing, setTweak, type EditorState } from "./editor";
import { baseFont } from "./mixing";
import type { FontSettings } from "./settings";
import type { Tweak } from "./tweak";

/** A letter at one moment: `drawing` is null where the font's own stood. */
export type Moment = { readonly drawing: Drawing | null; readonly home: number | undefined; readonly tweak: Tweak | null };
export type AiLetters = {
  /** The font before the AI's first change and after its last. */
  readonly first: EditorState;
  readonly last: EditorState;
  readonly letters: ReadonlyMap<string, { readonly before: Moment; readonly after: Moment }>;
};
export type Side = "before" | "after";

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const moment = ({ settings: s }: EditorState, c: string): Moment => ({ drawing: s.drawings[c] ?? null, home: s.homes[c], tweak: s.tweaks[c] ?? null });

/** The letters whose drawing differs. */
export function redrawn(before: EditorState, now: EditorState): string[] {
  const a = before.settings.drawings, b = now.settings.drawings;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((c) => !same(a[c], b[c]));
}

/** The AI's font with the letters the user locked drawn as they were. */
export const keepLocked = (before: EditorState, now: EditorState): EditorState =>
  redrawn(before, now).filter((c) => marksOf(before).locked.includes(c)).reduce((s, c) => { const { drawing, home } = moment(before, c); return drawing ? bringBack(s, c, drawing, home) : setDrawing(s, c, null); }, now);

/** With one more change by the AI; null when no letter has two versions. A letter new to an empty font has none to go back to. */
export function afterAi(known: AiLetters | null, before: EditorState, now: EditorState): AiLetters | null {
  const old = known && sameWork(known.last, now) ? known : null, letters = new Map(old?.letters);
  const empty = baseFont(before.font).local?.sha256 === BLANK_SHA256 && !before.settings.kit;
  for (const c of redrawn(before, now)) {
    const was = letters.get(c)?.before ?? moment(before, c), is = moment(now, c);
    if (same(was.drawing, is.drawing)) letters.delete(c);
    else if (was.drawing || !empty) letters.set(c, { before: was, after: is });
  }
  return letters.size ? { first: old?.first ?? before, last: now, letters } : null;
}

/** Which version the font has, or null for a third one, the user's own. */
export function sideOf({ letters }: AiLetters, now: EditorState, c: string): Side | null {
  const l = letters.get(c), d = now.settings.drawings[c] ?? null;
  return !l ? null : same(d, l.after.drawing) ? "after" : same(d, l.before.drawing) ? "before" : null;
}

/** After a change by the user: without the letters they drew on, and null once none is left or another font is open. */
export function afterUser(known: AiLetters, now: EditorState): AiLetters | null {
  if (!sameWork(known.last, now)) return null;
  const letters = new Map([...known.letters].filter(([c]) => sideOf(known, now, c)));
  return letters.size === known.letters.size ? known : letters.size ? { ...known, letters } : null;
}

/** The font with one letter as it was, or as the AI left it. */
export function pick(state: EditorState, known: AiLetters, c: string, side: Side): EditorState {
  const l = known.letters.get(c)?.[side];
  if (!l) return state;
  return setTweak(l.drawing ? bringBack(state, c, l.drawing, l.home) : setDrawing(state, c, null), c, l.tweak);
}

/** Every letter as it was, the notes the AI took off them too, and with them what else it changed and the user has left alone since. Locks stay. */
export function undoAll(state: EditorState, known: AiLetters): EditorState {
  const { notes } = marksOf(known.first), now = marksOf(state);
  return withMarks(lettersBack(state, known), [...known.letters.keys()].reduce((m, c) => (notes[c] && !m.notes[c] ? withNotes(m, c, notes[c]) : m), now));
}

function lettersBack(state: EditorState, known: AiLetters): EditorState {
  const { first, last } = known, back = [...known.letters.keys()].reduce((s, c) => pick(s, known, c, "before"), state);
  const untouched = (Object.keys(last.settings) as (keyof FontSettings)[]).every((k) => ["drawings", "homes", "tweaks", "marks"].includes(k) || same(state.settings[k], last.settings[k]));
  if (!untouched || state.name !== last.name) return back;
  const { drawings, homes, tweaks } = back.settings, alone = [...new Set([...Object.keys(drawings), ...Object.keys(first.settings.drawings)])].every((c) => same(drawings[c], first.settings.drawings[c]));
  return alone && same(homes, first.settings.homes) && same(tweaks, first.settings.tweaks) ? { ...state, font: first.font, settings: first.settings, name: first.name } : back;
}
