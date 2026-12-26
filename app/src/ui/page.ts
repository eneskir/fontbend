/**
 * The page as it was left: the font on screen, the sample, its text and its size. It comes back the next time Fontbend
 * opens, and at once after a language change, which loads the page again (ui/language).
 */
import type { Catalog } from "../core/catalog";
import { linkText, openLink } from "../core/link";
import { LANG_SAMPLE, SAMPLE_IDS, SIZES, type SampleId } from "../core/samples";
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

const pageOf = (store: Store, mine: Pick<MyFonts, "currentId">): Page => {
  const s = store.get();
  return { link: linkText(s), entry: mine.currentId(), name: s.name, sample: s.sample, size: s.size, text: s.text };
};

/** Leaves the page for the one that a language change loads. */
export function carryPage(store: Store, mine: Pick<MyFonts, "currentId">, more: Pick<Page, "start" | "tab" | "keys">): void {
  try { sessionStorage.setItem(CARRY, JSON.stringify({ ...pageOf(store, mine), ...more } satisfies Page)); } catch { /* the page opens as on a first visit */ }
}

/** Leaves the page for the next visit each time the user goes away; a phone may close it without saying so. */
export function leavePage(store: Store, mine: Pick<MyFonts, "currentId">): void {
  const leave = () => { try { localStorage.setItem(LEFT, JSON.stringify(pageOf(store, mine))); } catch { /* the latest of My fonts opens then */ } };
  window.addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leave(); });
}

/** Brings the page back; false where its font isn't here (an opened file the browser did not keep) or there is none. */
export function comeBack(store: Store, catalog: Catalog, mine: Pick<MyFonts, "openId">): boolean {
  const page = carried ?? left;
  if (typeof page?.link !== "string") return false;
  let there = typeof page.entry === "string" && mine.openId(page.entry);
  if (!there) {
    const { state, opened } = openLink(allFonts(catalog), page.link);
    // A changed font without its entry was deleted from My fonts: the next visit doesn't bring it back there.
    there = opened.kind === "shared" ? !!carried || opened.changes === 0 : opened.kind === "older" && !!carried;
    if (there) store.update((s) => ({ ...s, font: state.font, settings: state.settings, name: typeof page.name === "string" ? page.name : null }));
  }
  const sample = page.sample, size = page.size;
  store.update((s) => ({
    ...s,
    // A language's own opening sample gives way to the next language's; one the user picked stays.
    sample: !sample || !SAMPLE_IDS.includes(sample) ? s.sample : carried && Object.values(LANG_SAMPLE).includes(sample) ? LANG_SAMPLE[currentLang()] : sample,
    size: typeof size === "number" && (SIZES as readonly number[]).includes(size) ? size : s.size,
    text: typeof page.text === "string" ? page.text : null,
  }));
  return there;
}
