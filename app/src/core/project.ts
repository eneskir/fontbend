/**
 * A project file (.fontbend): everything needed to go on with a font on another computer or later. The
 * settings as a share link's text, the name, sample, typed text and size, and for a font file the user
 * opened, that file itself, which a link can't carry. JSON, so a person can read what is in it.
 */
import { aboutGiven, readTyped, type About } from "./about";
import type { FamilyChoice } from "./family";
import { marksOf, type EditorState } from "./editor";
import { isMarked, readMarks, type Marks } from "./marks";
import { SAMPLE_IDS, type SampleId } from "./samples";
import { shapesText } from "./shapes";
import { packVersions, readVersions, type Version } from "./versions";

export const PROJECT_EXTENSION = ".fontbend";

/** What the download holds beside the font itself: its family, and its own axes kept as sliders, by tag. */
export type DownloadChoices = { readonly family: FamilyChoice; readonly sliders: readonly string[] };

export type Project = {
  readonly link: string;
  /** The shapes of the letters drawn here (core/shapes), which the link leaves out. */
  readonly shapes?: string;
  /** Notes and locks for an AI (core/marks); undefined where the file says nothing of them. */
  readonly marks?: Marks;
  /** Who made it and how it may be used; null where a live link says that the font has no details of its own, undefined where the file says nothing. */
  readonly about?: About | null;
  /** Undefined where the file says nothing of them, as one saved before it did. */
  readonly download?: DownloadChoices;
  /** The versions of the font saved under a name, latest first. */
  readonly versions: readonly Version[];
  readonly name: string | null;
  readonly sample: SampleId;
  readonly text: string | null;
  readonly size: number | null;
  /** The user's own font file; null for a catalog font. */
  readonly font: { readonly fileName: string; readonly bytes: Uint8Array } | null;
};

const toBase64 = (bytes: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** The project file's text for `state` and its settings as `link`; `font` for a font file the user opened. `all`: says so too where there are no notes, locks or details, for the live link. */
export function writeProject(state: EditorState, link: string, font: Project["font"], versions: readonly Version[] = [], all = false, download?: DownloadChoices): string {
  const shapes = shapesText(state.settings.drawings), kept = packVersions(versions), marks = marksOf(state), { about } = state.settings;
  return JSON.stringify({
    fontbend: 1, link, ...(shapes && { shapes }), ...(kept && { versions: kept }), ...((all || isMarked(marks)) && { marks }), ...(about ? { about: aboutGiven(about) } : all && { about: null }), ...(download && { download }), name: state.name, sample: state.sample, text: state.text, size: state.size,
    font: font && { file: font.fileName, base64: toBase64(font.bytes) },
  }, null, 2) + "\n";
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** The choices of the Download window in a project file; undefined when it holds none. */
function readChoices(v: unknown): DownloadChoices | undefined {
  if (!isObject(v) || !isObject(v.family) || !Array.isArray(v.sliders)) return undefined;
  return { family: { weights: v.family.weights === true, italics: v.family.italics === true }, sliders: v.sliders.filter(isString) };
}
const orNull = <T>(v: unknown, ok: (x: unknown) => x is T): T | null | undefined => (v === null ? null : ok(v) ? v : undefined);
const isString = (v: unknown): v is string => typeof v === "string";
const isSize = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 8 && v <= 1000;

/** The project in `text`, or null when it is not a project file Fontbend wrote. The link itself is read by core/link. */
export function readProject(text: string): Project | null {
  let data: unknown;
  // Some editors on Windows put a mark before the text.
  try { data = JSON.parse(text.replace(/^\ufeff/, "")); } catch { return null; }
  if (!isObject(data) || data.fontbend !== 1 || !isString(data.link)) return null;
  const shapes = isString(data.shapes) ? { shapes: data.shapes } : {};
  const name = orNull(data.name, isString), typed = orNull(data.text, isString), size = orNull(data.size, isSize);
  const sample = SAMPLE_IDS.find((id) => id === data.sample);
  if (name === undefined || typed === undefined || size === undefined || !sample) return null;
  let font: Project["font"] = null;
  if (data.font !== null) {
    if (!isObject(data.font) || !isString(data.font.file) || !isString(data.font.base64)) return null;
    try { font = { fileName: data.font.file, bytes: fromBase64(data.font.base64) }; } catch { return null; }
  }
  const download = readChoices(data.download);
  const said = data.about === null ? null : readTyped(data.about), about = said && aboutGiven(said);
  return { link: data.link, ...shapes, ...(data.marks !== undefined && { marks: readMarks(data.marks) }), ...(about !== undefined && { about }), ...(download && { download }), versions: isString(data.versions) ? readVersions(data.versions) : [], name, sample, text: typed, size, font };
}

/** `link` naming `sha256` as its font file: a font reopened from a project may hash differently from the file first opened (a WOFF2 is kept as TTF). */
export function withLocalFont(link: string, sha256: string): string {
  const p = new URLSearchParams(link);
  if (!p.get("f")?.startsWith("local:")) return link;
  p.set("f", `local:${sha256}`);
  return p.toString();
}
