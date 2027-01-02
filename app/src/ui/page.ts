/**
 * The page as it was left: the font on screen, the sample, its text and its size. It comes back the next time Fontbend
 * opens, and at once after a language change, which loads the page again (ui/language).
 */
import type { Catalog } from "../core/catalog";
import { readTyped, type About } from "../core/about";
import { marksOf, withAbout, withMarks, withShapes } from "../core/editor";
import { readMarks, type Marks } from "../core/marks";
import { linkText, openLink } from "../core/link";
import { LANG_SAMPLE, SAMPLE_IDS, SIZES, type SampleId } from "../core/samples";
import { shapesText } from "../core/shapes";
import { packVersions, readVersions } from "../core/versions";
import { currentLang } from "../i18n";
import type { Store } from "../store";
import type { MyFonts } from "./myFonts";
import { allFonts } from "./opened";

const CARRY = "fontbend.carry", LEFT = "fontbend.page";

type Page = {
  readonly link: string; readonly entry: string | null; readonly name: string | null;
  readonly sample: SampleId; readonly size: number | null; readonly text: string | null;
  /** After a language change: the start screen was open, the drawer's open view, and whether the keyboard picked the language. */
  readonly start?: boolean; readonly tab?: string | undefined; readonly keys?: boolean;
  /** And the shapes of the drawn letters, which the link leaves out. */
  readonly shapes?: string;
  readonly versions?: string;
  /** Notes and locks for an AI, which the link leaves out too (core/marks). */
  readonly marks?: Marks;
  /** And its maker's details (core/about). */
  readonly about?: About | undefined;
  /** And when: another tab may change the same entry while the page loads. */
  readonly at?: number;
  /** No letter is drawn, which the link doesn't tell. */
  readonly undrawn?: boolean;
};

const read = (storage: () => Storage, key: string): Partial<Page> | null => {
  try {
    const page: unknown = JSON.parse(storage().getItem(key) ?? "null");
    return page && typeof page === "object" ? page as Partial<Page> : null;
  } catch { return null; }
};

/** What a language change left for the page that comes after it, for that page alone. */
export const carried = read(() => sessionStorage, CARRY);
try { sessionStorage.removeItem(CARRY); } catch { /* nothing was kept there */ }
const left = read(() => localStorage, LEFT);

/** The link of the font the page goes on from, if any: its font has to be here first. */
export const pageLink = (): string[] => { const link: unknown = (carried ?? left)?.link; return typeof link === "string" ? [link] : []; };

const pageOf = (store: Store, mine: Pick<MyFonts, "currentId" | "changedAt">): Page => {
  const s = store.get(), entry = mine.currentId();
  return { link: linkText(s), entry, name: s.name, sample: s.sample, size: s.size, text: s.text, at: entry ? mine.changedAt(entry) : Date.now(), undrawn: !Object.keys(s.settings.drawings).length };
};

/** Leaves the page for the one that a language change loads; false where the browser keeps nothing. */
export function carryPage(store: Store, mine: Pick<MyFonts, "currentId" | "save" | "versions" | "changedAt">, more: Pick<Page, "start" | "tab" | "keys">): boolean {
  // First, so the entry the page names is this tab's own and not one another tab went on with.
  mine.save();
  const page = pageOf(store, mine);
  try {
    sessionStorage.setItem(CARRY, JSON.stringify({
      ...page, ...more, versions: packVersions(mine.versions()),
      shapes: shapesText(store.get().settings.drawings), marks: marksOf(store.get()), about: store.get().settings.about,
    } satisfies Page));
    return true;
  } catch { return false; }
}

/** Leaves the page for the next visit each time the user goes away; a phone may close it without saying so. */
export function leavePage(store: Store, mine: Pick<MyFonts, "currentId" | "changedAt">): void {
  // A tab where nothing changed since doesn't write over what another left.
  let last: ReturnType<Store["get"]> | null = null;
  const leave = () => {
    if (store.get() === last) return;
    try { localStorage.setItem(LEFT, JSON.stringify(pageOf(store, mine))); last = store.get(); } catch { /* the latest of My fonts opens then */ }
  };
  window.addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leave(); });
}

/** Brings the page back; false where its font isn't here (an opened file the browser did not keep) or there is none. */
export function comeBack(store: Store, catalog: Catalog, mine: Pick<MyFonts, "openId" | "changedAt" | "versions" | "setVersions">): boolean {
  const page = carried ?? left;
  if (typeof page?.link !== "string") return false;
  let there = typeof page.entry === "string" && mine.openId(page.entry);
  const versions = typeof carried?.versions === "string" ? readVersions(carried.versions) : undefined;
  let restoreVersions = versions && packVersions(versions) === carried?.versions ? versions : null;
  const apart = typeof page.entry === "string" && typeof page.at === "number" && mine.changedAt(page.entry) > page.at;
  // My fonts may have had no room for the last changes, which a language change brings along.
  const now = store.get();
  // Reset all leaves My fonts as it was, so there the entry still has the changes this page no longer had.
  const reset = there && !carried && page.undrawn === true && typeof page.at === "number" && !apart && (linkText(now) !== page.link || Object.keys(now.settings.drawings).length > 0);
  if (!there || reset || (carried && (
    (apart && restoreVersions && carried.versions !== packVersions(mine.versions())) ||
    linkText(now) !== page.link || now.name !== (page.name ?? null) ||
    (typeof page.shapes === "string" && shapesText(now.settings.drawings) !== page.shapes) ||
    JSON.stringify(marksOf(now)) !== JSON.stringify(readMarks(page.marks)) ||
    JSON.stringify(now.settings.about) !== JSON.stringify(readTyped(page.about))
  ))) {
    const { state, opened } = openLink(allFonts(catalog), page.link);
    // A changed font without its entry was deleted from My fonts: the next visit doesn't bring it back there.
    const good = carried ? opened.kind === "shared" || opened.kind === "older"
      : opened.kind === "shared" && opened.changes === 0 && (reset || (page.entry == null && page.name == null));
    const { font, settings } = carried && typeof page.shapes === "string" ? withAbout(withMarks(withShapes(state, page.shapes), readMarks(page.marks)), readTyped(page.about)) : state;
    if (!good) restoreVersions = null;
    there ||= good;
    // Changed in another tab since, the entry keeps that and this goes on in one of its own.
    if (good) store.update((s) => ({ ...s, ...(apart && { work: state.work }), font, settings, name: typeof page.name === "string" ? page.name : null }));
  }
  if (restoreVersions && carried?.versions !== packVersions(mine.versions())) mine.setVersions(restoreVersions);
  const sample = page.sample, size = page.size;
  store.update((s) => ({
    ...s,
    // A language's own opening sample gives way to the next language's; one the user picked stays.
    sample: !sample || !SAMPLE_IDS.includes(sample) ? s.sample : carried && Object.values(LANG_SAMPLE).includes(sample) ? LANG_SAMPLE[currentLang()] : sample,
    size: typeof size === "number" && (SIZES as readonly number[]).includes(size) ? size : s.size,
    text: typeof page.text === "string" && page.text.trim() ? page.text : null,
  }));
  return there;
}
