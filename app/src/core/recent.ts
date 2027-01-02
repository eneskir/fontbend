/**
 * The fonts the user changed, newest first, kept in this browser only and shown as My fonts. Each
 * entry holds its settings as share-link text (core/link), so one reader checks both; the user's own
 * font files are kept beside the list (ui/keptFiles).
 */
import { readTyped, type About } from "./about";
import type { CatalogFont } from "./catalog";
import { readMarks, type Marks } from "./marks";
import { withAbout, withMarks, withShapes, type EditorState } from "./editor";
import { cutTo } from "./names";
import { openLink } from "./link";
import { t } from "../i18n";

/** Past this many, the font changed longest ago drops off; the user deletes the rest. */
export const RECENT_LIMIT = 100;
/** More of the deleted ones, so that a tab left open for long doesn't bring one back. */
const DELETED_LIMIT = 1000;

export type RecentEntry = {
  readonly id: string;
  /** When it last changed, in milliseconds since 1970. */
  readonly at: number;
  /** The settings as a share link's text. */
  readonly link: string;
  /** The shapes of the letters drawn here (core/shapes), which the link leaves out. */
  readonly shapes?: string;
  /** Notes and locks for an AI (core/marks). */
  readonly marks?: Marks;
  /** Who made it and how it may be used (core/about), where the font says so itself. */
  readonly about?: About;
  /** The name the user gave the font; null keeps the suggestion. */
  readonly name: string | null;
  /** For a font file the user opened, its file name, to ask for it again where the browser no longer has it. */
  readonly file?: string;
  /** The versions of it saved under a name (core/versions). */
  readonly versions?: string;
};

/** An entry the user deleted, and when: another tab still showing it doesn't write it back. */
export type Deleted = { readonly id: string; readonly at: number };

export type RecentList = { readonly entries: readonly RecentEntry[]; readonly deleted: readonly Deleted[] };

export const NO_FONTS: RecentList = { entries: [], deleted: [] };

const isDeleted = (x: unknown): x is Deleted => {
  if (typeof x !== "object" || x === null) return false;
  const d = x as Record<string, unknown>;
  return typeof d.id === "string" && d.id !== "" && typeof d.at === "number" && Number.isFinite(d.at);
};

const isEntry = (x: unknown): x is RecentEntry => {
  if (!isDeleted(x)) return false;
  const e = x as Record<string, unknown>;
  return typeof e.link === "string" && (e.name === null || typeof e.name === "string") && [e.file, e.shapes, e.versions].every((x) => x === undefined || typeof x === "string");
};

/**
 * The font an entry brings back, under its name. Null for a font file that isn't open on this page,
 * which the user chooses again, and for a link this version can't read; neither opens a stand-in font.
 */
export function entryState(fonts: readonly CatalogFont[], e: RecentEntry): EditorState | null {
  const { state, opened } = openLink(fonts, e.link);
  return opened.kind === "shared" || opened.kind === "older" ? { ...withAbout(withMarks(withShapes(state, e.shapes), readMarks(e.marks)), readTyped(e.about)), name: e.name } : null;
}

/** A time no calendar has is an unknown one, so that the font itself stays. */
const dated = <T extends Deleted>(x: T): T => (Math.abs(x.at) <= 8.64e15 ? x : { ...x, at: 0 });

/**
 * Reads stored text. Missing or unreadable text is an empty list; text a later version wrote is
 * null, so this version leaves it alone instead of writing over it. Lists written before deleting
 * existed have no `deleted`.
 */
export function parseRecent(text: string | null): RecentList | null {
  if (text === null) return NO_FONTS;
  let data: unknown;
  try { data = JSON.parse(text); } catch { return NO_FONTS; }
  if (typeof data !== "object" || data === null) return NO_FONTS;
  const { v, entries, deleted } = data as { v?: unknown; entries?: unknown; deleted?: unknown };
  if (typeof v === "number" && v > 1) return null;
  if (v !== 1 || !Array.isArray(entries)) return NO_FONTS;
  // Damaged versions go; the font they belong to stays.
  for (const item of entries) if (item && typeof item === "object" && "versions" in item && typeof item.versions !== "string") delete item.versions;
  return { entries: entries.filter(isEntry).map(dated), deleted: Array.isArray(deleted) ? deleted.filter(isDeleted).map(dated) : [] };
}

export const serializeRecent = (list: RecentList): string => JSON.stringify({ v: 1, entries: list.entries, deleted: list.deleted });

/** Each id once, at its latest, newest first. */
function latest<T extends { readonly id: string; readonly at: number }>(items: readonly T[], limit = RECENT_LIMIT): T[] {
  const byId = new Map<string, T>();
  for (const x of items) {
    const known = byId.get(x.id);
    if (!known || x.at >= known.at) byId.set(x.id, x);
  }
  return [...byId.values()].sort((x, y) => y.at - x.at).slice(0, limit);
}

/**
 * One list from two, as another tab may have written meanwhile. An entry deleted in either stays
 * deleted, unless it changed after it was deleted.
 */
export function mergeRecent(a: RecentList, b: RecentList): RecentList {
  const deleted = latest([...a.deleted, ...b.deleted], DELETED_LIMIT);
  const gone = new Map(deleted.map((d) => [d.id, d.at]));
  return { entries: latest([...a.entries, ...b.entries].filter((e) => (gone.get(e.id) ?? -Infinity) < e.at)), deleted };
}

/** A copy's name: the next number free after `name` ("Halfmoon Sans 2"), within `most` characters. */
export function copyName(name: string, taken: readonly string[], most: number): string {
  const stem = name.replace(/ \d+$/, "");
  for (let n = 2; ; n++) {
    const prefix = cutTo(stem, most - 1 - String(n).length);
    const next = `${prefix.trimEnd()} ${n}`;
    if (!taken.includes(next)) return next;
  }
}

/** The list without entry `id`, deleted at `at`. */
export const deleteRecent = (list: RecentList, id: string, at: number): RecentList => mergeRecent(list, { entries: [], deleted: [{ id, at }] });

/** Entries under Today, Yesterday or `date(day)` for older days, newest first; days in the computer's time zone. */
export function byDay(entries: readonly RecentEntry[], now: Date, date: (day: Date) => string): { readonly label: string; readonly entries: readonly RecentEntry[] }[] {
  const dayOf = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const today = dayOf(now), yesterday = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const groups: { label: string; day: number; entries: RecentEntry[] }[] = [];
  for (const e of [...entries].sort((x, y) => y.at - x.at)) {
    const day = dayOf(new Date(e.at));
    let group = groups.at(-1);
    if (group?.day !== day) {
      group = { label: day === today ? t("mine.today") : day === yesterday ? t("mine.yesterday") : date(new Date(day)), day, entries: [] };
      groups.push(group);
    }
    group.entries.push(e);
  }
  return groups.map(({ label, entries }) => ({ label, entries }));
}
