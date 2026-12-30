/**
 * Versions of a font that the user saved under a name, to go back to. They are kept as one text beside the font in My fonts
 * and in its project file; of all but the latest only what differs from the next one is written, as in core/keptSteps.
 */
import { fitsPart, isPart, part, textOf, whole } from "./keptSteps";
import type { Step } from "./undo";

export type Version = {
  /** The name the user gave the version. */
  readonly label: string;
  /** When it was saved, in milliseconds since 1970. */
  readonly at: number;
  /** The settings as a share link's text, and the shapes of the drawn letters, which the link leaves out. */
  readonly link: string;
  readonly shapes: string;
  /** The font's own name then; null for the suggested one. */
  readonly name: string | null;
};

export const LABEL_MAX = 40;

export const versionOf = (step: Step, label: string, at: number): Version => ({ label, at, ...textOf(step), name: step.name });

/** Whether the font stands as it did in this version. */
export function isVersion(v: Version, step: Step): boolean {
  const { link, shapes } = textOf(step);
  return v.name === step.name && v.link === link && v.shapes === shapes;
}

/** The versions as text, latest first in `list`; "" for none. */
export function packVersions(list: readonly Version[]): string {
  if (!list.length) return "";
  let next = { link: "", shapes: "" };
  return JSON.stringify({ v: 1, versions: list.map((v) => {
    const line = [part(v.link, next.link), part(v.shapes, next.shapes), v.name, v.at, v.label];
    next = v;
    return line;
  }) });
}

/** The versions kept, latest first; none for text that can't be read. */
export function readVersions(text: string | undefined): Version[] {
  let data: unknown;
  try { data = JSON.parse(text ?? ""); } catch { return []; }
  const { v, versions } = (data ?? {}) as { v?: unknown; versions?: unknown };
  if (v !== 1 || !Array.isArray(versions)) return [];
  const list: Version[] = [];
  for (const line of versions as unknown[]) {
    if (!Array.isArray(line)) return [];
    const [link, shapes, name, at, label] = line as unknown[], next = list.at(-1) ?? { link: "", shapes: "" };
    if (!isPart(link) || !isPart(shapes) || !(name === null || typeof name === "string") || typeof at !== "number" || !Number.isFinite(at) || typeof label !== "string") return [];
    if (!fitsPart(link, next.link) || !fitsPart(shapes, next.shapes)) break;
    list.push({ label, at, link: whole(link, next.link), shapes: whole(shapes, next.shapes), name });
  }
  return list;
}

/** The first number free for a version named by its number, as `named` writes it. */
export function nextLabel(list: readonly Version[], named: (n: number) => string): string {
  const taken = new Set(list.map((v) => v.label));
  for (let n = list.length + 1; ; n++) if (!taken.has(named(n))) return named(n);
}
