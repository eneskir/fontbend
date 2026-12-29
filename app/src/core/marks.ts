/**
 * What the user leaves on the letters for an AI: notes, each at the spot it is about, and the letters it may not draw
 * again. They belong to the font being made and go with its project, but never into a link or a made font.
 */
import { drawable } from "./draw";
import { isLine, LINES_MAX } from "./sketch";

/** `x`, `y`: in thousandths of an em from the letter's left side and the baseline, y up. `lines`: drawn over the letter (core/sketch), with words or without. */
export type Note = { readonly x: number; readonly y: number; readonly text: string; readonly lines?: readonly string[] };
export type Marks = { readonly notes: Readonly<Record<string, readonly Note[]>>; readonly locked: readonly string[] };

export const NOTE_MAX = 300;
/** The most notes on one letter, and how far from it one may stand. */
export const NOTES = 50, FAR = 20_000;
export const NO_MARKS: Marks = { notes: {}, locked: [] };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneLine = (text: string) => [...text.replace(/\s+/g, " ").trim()].slice(0, NOTE_MAX).join("");
const place = (v: unknown): v is number => typeof v === "number" && Math.abs(v) <= FAR;

export const isMarked = ({ notes, locked }: Marks): boolean => locked.length > 0 || Object.keys(notes).length > 0;

/** The marks in stored data; what can't be read is left out. */
export function readMarks(data: unknown): Marks {
  if (!isObject(data)) return NO_MARKS;
  const notes = isObject(data.notes) ? Object.entries(data.notes).flatMap(([c, all]): [string, Note[]][] => {
    const read = drawable(c) && Array.isArray(all) ? all.flatMap((n: unknown): Note[] => {
      if (!isObject(n) || !place(n.x) || !place(n.y) || typeof n.text !== "string") return [];
      const text = oneLine(n.text);
      const lines = Array.isArray(n.lines) ? n.lines.filter(isLine).slice(0, LINES_MAX) : [];
      return text || lines.length ? [{ x: Math.round(n.x), y: Math.round(n.y), text, ...(lines.length > 0 && { lines }) }] : [];
    }).slice(0, NOTES) : [];
    return read.length ? [[c, read]] : [];
  }) : [];
  const locked = Array.isArray(data.locked) ? [...new Set(data.locked.filter((c): c is string => typeof c === "string" && drawable(c)))].sort() : [];
  return { notes: Object.fromEntries(notes), locked };
}

export const sameNote = (a: Note, b: Note): boolean => a.x === b.x && a.y === b.y && a.text === b.text && (a.lines ?? []).join() === (b.lines ?? []).join();

/** The notes of `all` that are not in `gone`; of two alike each in `gone` takes one. */
export function without(all: readonly Note[], gone: readonly Note[]): readonly Note[] {
  const left = [...gone];
  return all.filter((n) => {
    const i = left.findIndex((g) => sameNote(g, n));
    if (i >= 0) left.splice(i, 1);
    return i < 0;
  });
}

/** The marks with these notes on `c` instead of the ones it had. */
export const withNotes = (marks: Marks, c: string, notes: readonly Note[]): Marks => readMarks({ ...marks, notes: { ...marks.notes, [c]: notes } });
export const withLock = (marks: Marks, c: string, on: boolean): Marks => readMarks({ ...marks, locked: on ? [...marks.locked, c] : marks.locked.filter((l) => l !== c) });
