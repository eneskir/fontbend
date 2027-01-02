/**
 * The steps of History as text, for the browser to keep until the next visit. Each state is the text My fonts keeps of
 * a font; of all but the latest only what differs from the one after it is written, as a drawn alphabet's text is long
 * and a step changes one letter of it.
 */
import { readTyped, type About } from "./about";
import type { CatalogFont } from "./catalog";
import { linkText } from "./link";
import { entryState } from "./recent";
import { shapesText } from "./shapes";
import { NO_MARKS, readMarks, type Marks } from "./marks";
import type { Entry, Step } from "./undo";
import type { EditorState } from "./editor";

/** The most text kept; the oldest steps go first. */
export const TEXT_KEPT = 400_000;

type Kept = { readonly link: string; readonly shapes: string; readonly name: string | null; readonly at: number; readonly work: number; readonly entry: string | null; readonly marks?: Marks; readonly about?: About };
/** How much of the next text's start and end this one shares, and what stands between. */
export type Part = readonly [number, string, number];

const known = new WeakMap<Step["settings"], { readonly link: string; readonly shapes: string }>();
const drawn = new WeakMap<Step["settings"]["drawings"], string>();
function shapesOf(drawings: Step["settings"]["drawings"]): string {
  let text = drawn.get(drawings);
  if (text === undefined) drawn.set(drawings, text = shapesText(drawings));
  return text;
}
/** A state's settings as text, made once. */
export function textOf(step: Step): { readonly link: string; readonly shapes: string } {
  let text = known.get(step.settings);
  if (!text) known.set(step.settings, text = { link: linkText(step as EditorState), shapes: shapesOf(step.settings.drawings) });
  return text;
}

export function part(text: string, next: string): Part {
  if (text === next) return [text.length, "", 0];
  const most = Math.min(text.length, next.length);
  let start = 0, end = 0;
  while (start < most && text[start] === next[start]) start++;
  while (end < most - start && text[text.length - 1 - end] === next[next.length - 1 - end]) end++;
  return [start, text.slice(start, text.length - end), end];
}
export const fitsPart = (p: Part, next: string) => p[0] + p[2] <= next.length;
export const whole = ([start, middle, end]: Part, next: string) => next.slice(0, start) + middle + next.slice(next.length - end);

/** `here`: the state the font is in; `ownerOf`: the font of My fonts a state is kept in. "" when there is nothing to keep. */
export function packSteps(list: readonly Entry[], here: number, most = TEXT_KEPT, ownerOf: (settings: Step["settings"]) => string | null = () => null): string {
  const steps: string[] = [], works = [...new Set(list.map((e) => e.step.work))];
  let next = { link: "", shapes: "" }, size = 0, from = list.length;
  while (from > 0) {
    const { step, at } = list[from - 1]!, text = textOf(step), line = JSON.stringify([part(text.link, next.link), part(text.shapes, next.shapes), step.name, at, works.indexOf(step.work), ownerOf(step.settings), ...(step.settings.marks || step.settings.about ? [step.settings.marks ?? null] : []), ...(step.settings.about ? [step.settings.about] : [])]);
    if ((size += line.length + 1) > most) break;
    steps.push(line);
    next = text;
    from--;
  }
  if (here > 0 && here < list.length - 1 && from > here) return packSteps(list.slice(0, here + 1), here, most, ownerOf);
  return steps.length > 1 && from <= here ? `{"v":1,"here":${here - from},"steps":[${steps.join(",")}]}` : "";
}

export const isPart = (x: unknown): x is Part => Array.isArray(x) && Number.isInteger(x[0]) && typeof x[1] === "string" && Number.isInteger(x[2]) && x[0] >= 0 && x[2] >= 0;

/** The states kept, oldest first; null for text that can't be read. */
export function readSteps(text: string | null): { readonly list: readonly Kept[]; readonly here: number } | null {
  let data: unknown;
  try { data = JSON.parse(text ?? ""); } catch { return null; }
  const { v, here, steps } = (data ?? {}) as { v?: unknown; here?: unknown; steps?: unknown };
  if (v !== 1 || !Array.isArray(steps) || !Number.isInteger(here)) return null;
  const list: Kept[] = [];
  for (const step of steps as unknown[]) {
    if (!Array.isArray(step)) return null;
    const [link, shapes, name, at, work, entry, marks, said] = step as unknown[], about = readTyped(said), next = list[0] ?? { link: "", shapes: "" };
    if (!isPart(link) || !isPart(shapes) || !(name === null || typeof name === "string") || typeof at !== "number") return null;
    if (!fitsPart(link, next.link) || !fitsPart(shapes, next.shapes)) return null;
    list.unshift({ link: whole(link, next.link), shapes: whole(shapes, next.shapes), name, at, work: typeof work === "number" ? work : 0, entry: typeof entry === "string" ? entry : null, ...(marks !== undefined && { marks: readMarks(marks) }), ...(about && { about }) });
  }
  return list[here as number] ? { list, here: here as number } : null;
}

/** The kept states as steps again, if `now` is the one the page was left in; a state whose font is not here is left out. `keeps` hears which font of My fonts keeps each. */
export function stepsFrom(fonts: readonly CatalogFont[], kept: ReturnType<typeof readSteps>, now: Step, keeps: (settings: Step["settings"], entry: string) => void = () => {}): { readonly list: readonly Entry[]; readonly here: number } | null {
  const left = kept?.list[kept.here], own = textOf(now);
  if (!kept || !left || left.link !== own.link || left.shapes !== own.shapes || left.name !== now.name || JSON.stringify(left.marks ?? NO_MARKS) !== JSON.stringify(now.settings.marks ?? NO_MARKS) || JSON.stringify(left.about) !== JSON.stringify(now.settings.about)) return null;
  const works = new Map([[left.work, now.work]]);
  const steps = kept.list.map((e, i): Entry | null => {
    if (i === kept.here) return { step: now, at: e.at };
    const s = entryState(fonts, { id: "", ...e });
    if (!s) return null;
    if (e.entry) keeps(s.settings, e.entry);
    if (!works.has(e.work)) works.set(e.work, s.work);
    return { step: { font: s.font, settings: s.settings, name: s.name, work: works.get(e.work)! }, at: e.at };
  });
  return { list: steps.filter((e) => e !== null), here: steps.slice(0, kept.here).filter((e) => e !== null).length };
}
