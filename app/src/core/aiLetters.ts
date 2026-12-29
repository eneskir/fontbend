/**
 * The letters an AI has changed since the user last said they were done with them, each as it was before and as the AI
 * left it, so that the user keeps some and takes others back (ui/live). A letter the user then changes is theirs, and
 * leaves the list.
 */
import { BLANK_SHA256 } from "./blank";
import type { Drawing } from "./draw";
import type { Kerns } from "./kern";
import { NOTES, withNotes, without, type Note } from "./marks";
import { bringBack, marksOf, sameWork, withMarks, setDrawing, setTweak, type EditorState } from "./editor";
import { baseFont, withOwn } from "./mixing";
import type { FontSettings } from "./settings";
import type { Tweak } from "./tweak";

/** A letter at one moment: `drawing` is null where the font's own stood. */
export type Moment = { readonly drawing: Drawing | null; readonly home: number | undefined; readonly tweak: Tweak | null };
export type AiLetters = {
  /** The font before the AI's first change, with what the user set between two of them, and after its last. */
  readonly first: EditorState;
  readonly last: EditorState;
  readonly letters: ReadonlyMap<string, { readonly before: Moment; readonly after: Moment }>;
  /** The notes it took away as done. */
  readonly done: Readonly<Record<string, readonly Note[]>>;
};
export type Side = "before" | "after";

/** Whatever order the fields are in: a drawing that has been in the AI's file comes back with another. */
const plain = (v: unknown) => JSON.stringify(v, (_, x: unknown) => (typeof x === "object" && x !== null && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const same = (a: unknown, b: unknown) => a === b || plain(a) === plain(b);
const OF_LETTERS = ["drawings", "homes", "tweaks", "marks"];
const moment = ({ settings: s }: EditorState, c: string): Moment => ({ drawing: s.drawings[c] ?? null, home: s.homes[c], tweak: s.tweaks[c] ?? null });

/** The letters whose drawing differs. */
export function redrawn(before: EditorState, now: EditorState): string[] {
  const a = before.settings.drawings, b = now.settings.drawings;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((c) => !same(a[c], b[c]));
}

/** The AI's font with the letters the user locked drawn as they were, at the Weight they were drawn at. */
export const keepLocked = (before: EditorState, now: EditorState): EditorState =>
  marksOf(before).locked.reduce((s, c) => {
    const { drawing, home } = moment(before, c), is = moment(s, c);
    return same(drawing, is.drawing) && (!drawing || home === is.home) ? s : drawing ? bringBack(s, c, drawing, home) : setDrawing(s, c, null);
  }, now);

/** `first` with what the user set between the AI's last change and `before`, which is not the AI's to take back. */
function withTheirs({ first, last }: AiLetters, before: EditorState): EditorState {
  const theirs = (Object.keys({ ...last.settings, ...before.settings }) as (keyof FontSettings)[]).filter((k) => !OF_LETTERS.includes(k) && !same(last.settings[k], before.settings[k]));
  if (!theirs.length && before.name === last.name) return first;
  const settings: FontSettings = { ...first.settings, ...Object.fromEntries(theirs.map((k) => [k, before.settings[k]])), kerns: pairsBack(before.settings.kerns, first.settings.kerns, last.settings.kerns) };
  // The font that knows the fonts their letters come from.
  const from = (["mix", "scripts", "living"] as const).some((k) => theirs.includes(k)) ? before.font : first.font;
  return { ...first, font: withOwn(from, settings), name: before.name === last.name ? first.name : before.name, settings };
}

/** With one more change by the AI; null when no letter has two versions. A letter new to an empty font has none to go back to. */
export function afterAi(known: AiLetters | null, before: EditorState, now: EditorState): AiLetters | null {
  const old = known && sameWork(known.last, now) ? known : null, letters = new Map(old?.letters);
  const empty = baseFont(before.font).local?.sha256 === BLANK_SHA256 && !before.settings.kit;
  for (const c of redrawn(before, now)) {
    const known = letters.get(c), at = moment(before, c), is = moment(now, c);
    // A width the user gave the letter since is theirs in both versions.
    const was = known ? { ...known.before, tweak: same(old!.last.settings.tweaks[c] ?? null, at.tweak) ? known.before.tweak : at.tweak } : at;
    if (same(was.drawing, is.drawing)) letters.delete(c);
    else if (was.drawing || !empty) letters.set(c, { before: was, after: is });
  }
  if (!letters.size) return null;
  const had = marksOf(before).notes, has = marksOf(now).notes, done: Record<string, readonly Note[]> = {};
  for (const c of new Set([...Object.keys(old?.done ?? {}), ...Object.keys(had)])) {
    const all = [...without(old?.done[c] ?? [], [...(had[c] ?? []), ...(has[c] ?? [])]), ...without(had[c] ?? [], has[c] ?? [])];
    if (all.length) done[c] = all;
  }
  return { first: old ? withTheirs(old, before) : before, last: now, letters, done };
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
  if (letters.size === known.letters.size) return known;
  return letters.size ? { ...known, letters, done: Object.fromEntries(Object.entries(known.done).filter(([c]) => letters.has(c) || !known.letters.has(c))) } : null;
}

/** With the notes the AI took off `letters`, before those there are now. */
const notesBack = (state: EditorState, known: AiLetters, letters: readonly string[]): EditorState =>
  withMarks(state, letters.reduce((m, c) => { const now = m.notes[c] ?? [], back = without(known.done[c] ?? [], now).slice(0, Math.max(0, NOTES - now.length)); return back.length ? withNotes(m, c, [...back, ...now]) : m; }, marksOf(state)));

/** The font with one letter as it was, its notes with it, or as the AI left it. What the user set on the letter since stays. */
export function pick(state: EditorState, known: AiLetters, c: string, side: Side): EditorState {
  const l = known.letters.get(c)?.[side], at = sideOf(known, state, c);
  if (!l || at === side) return state;
  const from = at && known.letters.get(c)![at], is = moment(state, c);
  const home = from?.drawing && from.home !== is.home ? is.home : l.home, tweak = from && !same(from.tweak, is.tweak) ? is.tweak : l.tweak;
  const next = setTweak(l.drawing ? bringBack(state, c, l.drawing, home) : setDrawing(state, c, null), c, tweak);
  if (side === "before") return notesBack(next, known, [c]);
  const marks = marksOf(next), { [c]: notes = [] } = marks.notes;
  return withMarks(next, withNotes(marks, c, without(notes, known.done[c] ?? [])));
}

/** Every letter as it was, the notes the AI took off them too, and with them what else it changed and the user has left alone since. Locks stay. */
export function undoAll(state: EditorState, known: AiLetters): EditorState {
  return notesBack(withMarks(lettersBack(state, known), marksOf(state)), known, Object.keys(known.done));
}

/** The pairs as they were first, but for those the user set since the AI left them. */
const pairsBack = (now: Kerns, first: Kerns, last: Kerns): Kerns =>
  Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(first)])].flatMap((p) => { const room = now[p] === last[p] ? first[p] : now[p]; return room === undefined ? [] : [[p, room]]; }));

function lettersBack(state: EditorState, known: AiLetters): EditorState {
  const { first, last } = known, back = [...known.letters.keys()].reduce((s, c) => pick(s, known, c, "before"), state);
  const untouched = (Object.keys(last.settings) as (keyof FontSettings)[]).every((k) => OF_LETTERS.includes(k) || same(state.settings[k], last.settings[k]));
  const kerns = pairsBack(state.settings.kerns, first.settings.kerns, last.settings.kerns), partly = { ...back, font: withOwn(back.font, { kerns }), settings: { ...back.settings, kerns } };
  if (!untouched) return partly;
  const { drawings, homes, tweaks } = back.settings, alone = [...new Set([...Object.keys(drawings), ...Object.keys(first.settings.drawings)])].every((c) => same(drawings[c], first.settings.drawings[c]));
  return alone && same(homes, first.settings.homes) && same(tweaks, first.settings.tweaks) ? { ...state, font: first.font, settings: first.settings, name: state.name === last.name ? first.name : state.name } : partly;
}

/** One letter in two to four drawings from the AI, of which the user keeps one; the first is in the font as they come. */
export type Choice = { readonly char: string; readonly versions: readonly Moment[]; readonly before: Moment; readonly first: EditorState; readonly last: EditorState; readonly done: Readonly<Record<string, readonly Note[]>> };

/** `now` has the first version, each of `others` the next; null where one has no drawing of the letter. */
export function choiceOf(before: EditorState, now: EditorState, others: readonly EditorState[], c: string): Choice | null {
  const versions = [now, ...others].map((s) => moment(s, c)), done = without(marksOf(before).notes[c] ?? [], marksOf(now).notes[c] ?? []);
  return versions.length > 1 && versions.every((v) => v.drawing) ? { char: c, versions, before: moment(before, c), first: before, last: now, done: done.length ? { [c]: done } : {} } : null;
}

/** Which version the font has, from 0; -1 for another drawing or another font. */
export const chosen = ({ char, versions, last }: Choice, now: EditorState): number => (sameWork(last, now) ? versions.findIndex((v) => same(v.drawing, now.settings.drawings[char] ?? null)) : -1);

const between = ({ char, first, last }: Choice, before: Moment, after: Moment, done: AiLetters["done"]): AiLetters => ({ first, last, letters: new Map([[char, { before, after }]]), done });

export function choose(state: EditorState, choice: Choice, k: number): EditorState {
  const at = choice.versions[chosen(choice, state)], to = choice.versions[k];
  return at && to ? pick(state, between(choice, at, to, {}), choice.char, "after") : state;
}

/** The letter as it was before the versions came, its notes with it. */
export function chooseNone(state: EditorState, choice: Choice): EditorState {
  const at = choice.versions[chosen(choice, state)];
  return at ? pick(state, between(choice, choice.before, at, choice.done), choice.char, "before") : state;
}

/** With what the font has now as the AI's version of `c`; without the letter where that is what stood there before, or where the user has `settled` on it. */
export function revised(known: AiLetters | null, now: EditorState, c: string, settled = false): AiLetters | null {
  const l = known?.letters.get(c);
  if (!known || !l) return known;
  const letters = new Map(known.letters), after = moment(now, c);
  if (settled || same(l.before.drawing, after.drawing)) letters.delete(c); else letters.set(c, { ...l, after });
  // What was asked of a settled letter is over with it.
  const { [c]: over, ...open } = known.done;
  return letters.size ? { ...known, letters, done: letters.has(c) ? known.done : open } : null;
}
