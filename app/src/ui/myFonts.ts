/**
 * My fonts in the drawer: the fonts the user changed in this browser (core/recent), each "Ag" drawn
 * in its own settings over a line saying where its sliders stand. A font joins the list the first time it changes or is saved to a file; clicking one brings it back,
 * and the latest opens again when Fontbend does. New font below the list starts another, from the
 * font list or from a file.
 */
import { BLANK_SHA256 } from "../core/blank";
import type { Catalog } from "../core/catalog";
import { axisValue, drawnNow, featureSettings, movesDrawn, pictured, sameWork, variationSettings, type EditorState } from "../core/editor";
import { projectName, FAMILY_MAX } from "../core/download";
import { linkText } from "../core/link";
import { breakNotice, hasChanges, settingsSummary } from "../core/summary";
import { byDay, copyName, deleteRecent, entryState, mergeRecent, NO_FONTS, parseRecent, serializeRecent, type RecentEntry, type RecentList } from "../core/recent";
import { decodeSettings, encodeSettings } from "../core/settings";
import { shapesText } from "../core/shapes";
import { packVersions, readVersions, type Version } from "../core/versions";
import { OPEN_MAX } from "../core/open";
import type { Store } from "../store";
import { h, listStep } from "./dom";
import { drawnSettings } from "./drawn";
import { drawnFamily, loadPreview, previewFamily, startedLoad } from "./faces";
import { effectThumb, keepThumbs } from "./effectFace";
import { menuButton } from "./menu";
import { MB } from "./open";
import { allFonts } from "./opened";
import { currentLang, t } from "../i18n";

const KEY = "fontbend.recent";
// A slider sends dozens of values a second; the list is written once it rests.
const SAVE_AFTER = 400;

type Kept = { read(): string | null; write(text: string): void };

/** This browser's storage, or null when it keeps nothing (a private window, blocked site data); a full one still gives what it holds. */
function kept(): Kept | null {
  try {
    if (localStorage.getItem(KEY) === null) {
      localStorage.setItem(`${KEY}.probe`, "1");
      localStorage.removeItem(`${KEY}.probe`);
    }
    return { read: () => localStorage.getItem(KEY), write: (text) => localStorage.setItem(KEY, text) };
  } catch {
    return null;
  }
}

/** The links of the fonts this browser keeps, before their list is made. */
export const storedLinks = (): string[] => (parseRecent(kept()?.read() ?? null)?.entries ?? []).map((e) => e.link);

export type MyFonts = {
  readonly view: HTMLElement;
  /** The latest changes found no room in this browser's storage. */
  full(): boolean;
  /** Draws the list; called when the tab opens, so fonts load only for a user who looks. */
  render(): void;
  /** Opens the latest font; false when the list is empty. */
  openLatest(): boolean;
  /** Opens the latest entry of an opened font file, chosen again; false when it has none. */
  openFor(sha256: string): boolean;
  /** Writes the list at once, what another tab changed read first. */
  save(): void;
  /** The next change starts a new entry instead of updating the one being edited. */
  detach(): void;
  /** Lists the font on screen as it is, changed or not: it was saved to a file, so it is the user's work. */
  keep(): void;
  /** The entry being edited, if any, and opening one by id; for the page to come back as it was after a reload. */
  currentId(): string | null;
  openId(id: string): boolean;
  /** When an entry last changed, in any tab. */
  changedAt(id: string): number;
  /** Whether the list shows a font. */
  any(): boolean;
  /** Whether an entry was made from the font file with this SHA-256. */
  uses(sha256: string): boolean;
  /** The user's own font files the entries are made from, the latest entry's first. */
  files(): string[];
  /** Whether `files` is all of them: a list that could not be read, or is empty where something was kept, names none. */
  readonly whole: boolean;
  /** Whether this browser keeps the list. */
  readonly on: boolean;
  /** The versions of the font being edited that were saved under a name, latest first. */
  versions(): readonly Version[];
  setVersions(list: readonly Version[]): void;
  /** The entry a state of the font is kept in, so that Undo goes on in the right one. */
  ownerOf(settings: EditorState["settings"]): string | null;
  own(settings: EditorState["settings"], id: string): void;
};

/**
 * `browse` shows the font list; `choose` asks for a font file, for the entry `id` if it is given; `blank` starts a blank alphabet (core/blank), `alphabet` one made from numbers (core/kit).
 * `status` is the box that follows a font file being opened (ui/open), shown under New font. `opened` hears of each font of the list that opens.
 */
export function myFonts(store: Store, catalog: Catalog, browse: () => void, choose: (id?: string) => void, blank: () => void, alphabet: () => void, status: HTMLElement, opened: () => void): MyFonts {
  let storage = kept();
  const text = storage?.read() ?? null, stored = parseRecent(text), whole = storage !== null && stored !== null && (text === null || stored.entries.length > 0);
  // A later version's list stays as it is: this one neither shows nor writes it.
  if (stored === null) storage = null;
  let list: RecentList = stored ?? NO_FONTS;
  // `asking`: the entry whose Delete waits for a yes.
  let current: string | null = null, asking: string | null = null, opening = false, saving = 0, full = false;
  // The list marks the entry being edited, so it is redrawn whenever that entry changes.
  const setCurrent = (id: string | null) => { if (id !== current) { current = id; read = entry()?.at ?? 0; render(); } };
  // Which entry a state belongs to. Once another tab changed an entry, the states this tab had of it are no longer its own.
  const rounds = new Map<string, number>(), belongs = new WeakMap<object, { readonly id: string; readonly round: number }>();
  const roundOf = (id: string) => rounds.get(id) ?? 0, part = (id: string) => rounds.set(id, roundOf(id) + 1);
  const owners = {
    set: (s: object, id: string) => void belongs.set(s, { id, round: roundOf(id) }),
    get: (s: object) => { const of = belongs.get(s); return of && of.round === roundOf(of.id) ? of.id : undefined; },
  };
  // `read`: when the entry being edited had last changed, as this tab knows it. Where another tab changed it since, that one
  // keeps the entry and what is changed here goes on in one of its own.
  let read = 0;
  const detached = new WeakMap<EditorState["work"], string>();
  const partFrom = (theirs: RecentList, on = store.get()) => {
    // Another font changed there too: Undo back to it here goes on in one of its own.
    const known = new Map(list.entries.map((e) => [e.id, e.at]));
    for (const e of theirs.entries) if (e.id !== current && e.at > (known.get(e.id) ?? Infinity)) part(e.id);
    const other = theirs.entries.find((e) => e.id === current), own = entry();
    if (!own) return;
    const deleted = theirs.deleted.some((d) => d.id === own.id && d.at >= own.at);
    if (!deleted && (!other || other.at <= read)) return;
    list = { ...list, entries: list.entries.filter((e) => e !== own) };
    current = null;
    part(own.id);
    if (own.at <= read) {
      if (own.versions) detached.set(on.work, own.versions);
      return;
    }
    current = crypto.randomUUID();
    owners.set(on.settings, current);
    list = mergeRecent(list, { entries: [{ ...own, id: current }], deleted: [] });
  };

  const stateOf = (e: RecentEntry) => entryState(allFonts(catalog), e);
  // A font file's entry whose file isn't open: the browser no longer has it, so the user chooses it again.
  const filesOf = new WeakMap<RecentEntry, string | null>();
  const fileOf = (e: RecentEntry): string | null => {
    let file = filesOf.get(e);
    if (file === undefined) {
      // A font of the list needs no more than a look at its link.
      const d = new URLSearchParams(e.link).get("f")?.startsWith("local:") ? decodeSettings(e.link) : null;
      filesOf.set(e, file = d?.ok && d.settings.source.kind === "local" ? d.settings.source.sha256 : null);
    }
    return file;
  };
  const listed = () => list.entries.flatMap((e): { e: RecentEntry; s: EditorState | null }[] => { const s = stateOf(e); return s || fileOf(e) ? [{ e, s }] : []; });

  /** `ready`: the entry's state where it was just read, which a change saved now may replace. */
  const open = (e: RecentEntry, ready?: EditorState | null) => {
    // A change still to be saved belongs to the entry on screen; another tab may have changed that one, or this one, meanwhile.
    if (saving) { save(); ready = null; e = list.entries.find((x) => x.id === e.id) ?? e; }
    const s = ready ?? stateOf(e);
    if (!s) return;
    opening = true;
    current = e.id;
    read = e.at;
    owners.set(s.settings, e.id);
    // The sample text and size stay as the user left them.
    store.update((now) => ({ ...now, font: s.font, settings: s.settings, name: s.name, work: s.work }));
    opening = false;
    opened();
    render();
  };

  const tryOpen = (e: RecentEntry) => { const s = stateOf(e); if (s) open(e, s); return s !== null; };

  /** `on`: the state the entry being edited was last in, where the page has gone on to another. */
  const save = (on?: EditorState) => {
    clearTimeout(saving);
    saving = 0;
    if (!storage) return;
    full = true;
    try {
      const theirs = parseRecent(storage.read());
      if (theirs === null) { storage = null; render(); return; }
      partFrom(theirs, on);
      // Two changes in one millisecond: this tab's is the later one.
      list = mergeRecent(theirs, list);
      storage.write(serializeRecent(list));
      read = entry()?.at ?? 0;
      full = false;
    } catch { /* the list still holds until the page closes, and says so */ }
    render();
  };

  store.subscribe((now, before) => {
    if (opening) return;
    // A letter drawn, taken or changed makes a font of its own (core/mixing) but stays in the same entry.
    const goesOn = () => { const owner = owners.get(now.settings); return owner && list.entries.some((e) => e.id === owner) ? owner : sameWork(now, before) ? current : null; };
    if (saving && goesOn() !== current) save(before);
    setCurrent(goesOn());
    if (now.settings === before.settings && now.name === before.name) return;
    // Fonts as designed aren't listed; Reset all keeps the entry as it was.
    if (hasChanges(now) || now.settings.options.length || now.settings.italic || now.settings.marks || now.settings.about || (sameWork(now, before) && before.settings.marks) || now.name !== null) return add(now);
    const saved = entry();
    if (!saved || !sameWork(now, before)) return;
    if (now.settings === before.settings && now.name !== before.name) return queue(now, { ...saved, name: now.name });
    const { subset, subsetText, formats } = now.settings;
    if (subset !== before.settings.subset || subsetText !== before.settings.subsetText || formats.join() !== before.settings.formats.join()) {
      const old = decodeSettings(saved.link);
      if (old.ok) queue(now, { ...saved, link: encodeSettings({ ...old.settings, subset, subsetText, formats }) });
    }
  });
  const entry = () => list.entries.find((e) => e.id === current);
  /** The latest change even when the clock went back. */
  const after = (e: RecentEntry | undefined) => Math.max(Date.now(), (e?.at ?? 0) + 1, (list.entries[0]?.at ?? 0) + 1);
  // The drawings as they are stored, written out again only once one changes.
  let written: { of: object; text: string } | null = null;
  const versionsFor = (s: EditorState) => current ? entry()?.versions : detached.get(s.work);
  const add = (now: EditorState) => {
    const versions = versionsFor(now);
    detached.delete(now.work);
    current ??= crypto.randomUUID();
    const { drawings } = now.settings;
    if (written?.of !== drawings) written = { of: drawings, text: shapesText(drawings) };
    const file = now.font.local?.fileName, { marks, about } = now.settings, shapes = written.text;
    queue(now, { id: current, link: linkText(now), name: now.name, ...(file && { file }), ...(shapes && { shapes }), ...(marks && { marks }), ...(about && { about }), ...(versions && { versions }) });
  };
  const queue = (now: EditorState, e: Omit<RecentEntry, "at">) => {
    owners.set(now.settings, e.id);
    list = mergeRecent(list, { entries: [{ ...e, at: after(entry()) }], deleted: [] });
    clearTimeout(saving);
    saving = window.setTimeout(() => save(), SAVE_AFTER);
  };
  window.addEventListener("pagehide", () => save());
  // A phone may close a page it hid without saying so.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
  // Another tab wrote its list.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY || !storage) return;
    const theirs = parseRecent(e.newValue);
    if (theirs) { partFrom(theirs); list = mergeRecent(theirs, list); render(); }
  });

  const time = new Intl.DateTimeFormat(currentLang(), { hour: "2-digit", minute: "2-digit" });
  const date = new Intl.DateTimeFormat(currentLang(), { day: "numeric", month: "short" });

  const item = (e: RecentEntry, s: EditorState) => {
    const letters = pictured(s, "Ag"), sample = h("span", { class: "mine-sample", "aria-hidden": "true" }, letters);
    sample.style.fontFamily = `"${previewFamily(s.font)}"`;
    sample.style.fontVariationSettings = variationSettings(s);
    sample.style.fontFeatureSettings = featureSettings(s);
    // Width and Slant Fontbend adds scale and slant the outlines; the shipped font draws them the same way.
    const synthetic = (tag: string) => s.font.axes.some((a) => a.tag === tag && a.synthetic === "map");
    const scale = synthetic("wdth") ? axisValue(s, "wdth") / 100 : 1, slant = synthetic("slnt") ? axisValue(s, "slnt") : 0;
    if (scale !== 1 || slant !== 0) sample.style.transform = `scaleX(${scale}) skewX(${slant}deg)`;
    // The axes Fontbend draws show once the preview has drawn them, with every added axis in the font;
    // a font is never drawn just for its thumbnail, as that takes seconds.
    const family = drawnFamily(s.font, drawnNow(s));
    if (movesDrawn(s) && !s.settings.effect) startedLoad(family)?.then(() => {
      sample.style.fontFamily = `"${family}"`;
      sample.style.fontVariationSettings = drawnSettings(s);
      sample.style.transform = "";
    }, () => {});
    // The font on screen has its effect drawn already (ui/preview.ts), another's is drawn for these two letters.
    if (s.settings.effect && e.id === current) sample.style.fontFamily = `var(--fx, "fb-none"), ${sample.style.fontFamily}`;
    else if (s.settings.effect) effectThumb(s, letters, e.link).then((family) => { sample.style.fontFamily = `"${family}"`; sample.style.transform = ""; }, () => {});
    // Hidden until its font arrives, so a fallback is never shown as the user's font.
    loadPreview(s.font).then(() => sample.classList.add("is-ready"), () => {});
    return h("button", { class: "mine-item", type: "button", "aria-current": e.id === current ? "true" : undefined, onclick: () => {
      open(e);
      // The row pressed is drawn again, so it takes the focus back.
      rowsBox.querySelector<HTMLElement>('.mine-item[aria-current="true"]')?.focus({ preventScroll: true });
    } },
      sample,
      h("span", { class: "mine-name" }, nameOf(e, s)),
      h("span", { class: "mine-summary" }, settingsSummary(s) || (s.settings.options.length ? t("adjust.options") : t("preview.asDesigned", { family: s.font.family }))),
      ...(breakNotice(s) ? [h("span", { class: "mine-breaks" }, t("mine.breaks"))] : []),
      h("span", { class: "mine-meta" }, h("span", {}, s.font.family), h("span", { class: "mine-time" }, e.id === current ? t("mine.now") : time.format(e.at))));
  };

  const fileName = (e: RecentEntry) => e.file ?? t("mine.theFile");
  const nameOf = (e: RecentEntry, s: EditorState | null) => (s ? projectName(s.font, e.name ?? "") : e.name) ?? fileName(e).replace(/\.[^.]+$/, "");

  const missing = (e: RecentEntry) => {
    const file = fileName(e);
    return h("div", { class: "mine-missing" },
      h("p", { class: "label" }, nameOf(e, null)),
      h("p", { class: "mine-meta" }, h("span", {}, t("mine.missing")), h("span", { class: "mine-time" }, time.format(e.at))),
      h("p", { class: "meta" }, t("mine.chooseAgain", { file })),
      h("button", { class: "text-button", type: "button", onclick: () => choose(e.id) }, t("mine.chooseFile")));
  };

  // New font: a menu of the two ways to start one; the file way says which files open.
  const pick = (go: () => void) => (e: Event) => { (e.currentTarget as HTMLElement).closest<HTMLElement>("[popover]")?.hidePopover(); go(); };
  const newFont = menuButton("new-font-menu", t("mine.new"), [h("span", { class: "icon icon-plus", "aria-hidden": "true" }), t("mine.new")], [
    h("button", { class: "menu-action", type: "button", onclick: pick(browse) }, h("span", { class: "icon-text", "aria-hidden": "true" }, "Aa"), t("mine.fromList")),
    h("button", { class: "menu-action", type: "button", onclick: pick(() => choose()) }, h("span", { class: "icon icon-file", "aria-hidden": "true" }), t("mine.fromFile")),
    h("button", { class: "menu-action", type: "button", onclick: pick(blank) }, h("span", { class: "icon-text icon-blank", "aria-hidden": "true" }, "A"), t("mine.blank")),
    h("button", { class: "menu-action", type: "button", onclick: pick(alphabet) }, h("span", { class: "icon icon-sliders", "aria-hidden": "true" }), t("mine.alphabet")),
    h("hr", { class: "menu-rule" }),
    h("p", { class: "meta menu-note" }, t("open.formats", { size: MB(OPEN_MAX) })),
  ], "text-button new-font");

  const rowsBox = h("div", { class: "mine-list" });
  const note = h("p", { class: "meta mine-note", hidden: true }, t("mine.note"));
  const keys = h("p", { class: "meta font-keys" }, t("fonts.keys"));
  const view = h("div", { class: "drawer mine", id: "drawer-mine", role: "tabpanel", "aria-label": t("drawer.mine"), hidden: true }, keys, rowsBox, newFont, status, note);

  // The list is one Tab stop, like the font list: the row in use, else the first, then the row the focus is in.
  // The arrow keys go from row to row; a row's own buttons (the card, Delete, the answer to Delete) follow by Tab.
  const rowsShown = () => [...rowsBox.querySelectorAll<HTMLElement>(".mine-row")];
  const rove = (to?: HTMLElement) => {
    const all = rowsShown(), stop = to ?? all.find((r) => r.querySelector("[aria-current]")) ?? all[0];
    for (const r of all) for (const button of r.querySelectorAll("button")) button.tabIndex = r === stop ? 0 : -1;
  };
  rowsBox.addEventListener("focusin", (e) => { const r = (e.target as Element).closest<HTMLElement>(".mine-row"); if (r) rove(r); });
  rowsBox.addEventListener("keydown", (e) => {
    const all = rowsShown(), i = all.findIndex((r) => r.contains(document.activeElement));
    const next = i < 0 ? null : listStep(e.key, i, all.length);
    if (next === null) return;
    e.preventDefault(); // the arrows belong to the list here, not to the page's scroll
    all[next]!.querySelector("button")!.focus();
  });

  // Row i's first button, else New font: where the keyboard goes once a row changes.
  const focusRow = (i: number) => (rowsBox.querySelectorAll(".mine-row")[i]?.querySelector("button") ?? newFont.querySelector("button"))?.focus();
  const ask = (id: string | null, i: number) => { asking = id; render(); focusRow(i); };
  const remove = (e: RecentEntry, i: number) => {
    asking = null;
    if (e.id === current) current = null;
    list = deleteRecent(list, e.id, after(e));
    save();
    focusRow(i);
  };
  // A copy to try something on, opened at once; the font it comes from stays as it is.
  const copy = (e: RecentEntry, s: EditorState) => {
    const id = crypto.randomUUID(), name = copyName(nameOf(e, s), list.entries.map((x) => nameOf(x, stateOf(x))), FAMILY_MAX), next = { ...e, id, at: after(e), name };
    list = mergeRecent(list, { entries: [next], deleted: [] });
    save();
    open(next);
    focusRow(0);
  };
  // Delete asks first, in the row itself: the settings can't be brought back.
  const row = (e: RecentEntry, s: EditorState | null, i: number) => {
    const name = nameOf(e, s);
    if (asking === e.id) {
      const keep = h("button", { class: "text-button", type: "button", onclick: () => ask(null, i) }, t("mine.keep"));
      return h("div", { class: "mine-row mine-confirm", role: "group", "aria-label": t("mine.delete", { name }), onkeydown: (k) => { if ((k as KeyboardEvent).key === "Escape") { k.preventDefault(); ask(null, i); } } },
        h("p", { class: "label" }, t("mine.deleteQuestion", { name })),
        h("p", { class: "meta" }, t("mine.deleteBody")),
        h("div", { class: "notice-actions" }, keep, h("button", { class: "text-button", type: "button", onclick: () => remove(e, i) }, t("mine.deleteYes"))));
    }
    return h("div", { class: "mine-row" }, s ? item(e, s) : missing(e),
      ...(s ? [h("button", { class: "icon-button mine-copy", type: "button", title: t("mine.copy", { name }), "aria-label": t("mine.copy", { name }), onclick: () => copy(e, s) }, h("span", { class: "icon icon-copy", "aria-hidden": "true" }))] : []),
      h("button", { class: "icon-button mine-delete", type: "button", "aria-label": t("mine.delete", { name }), onclick: () => ask(e.id, i) }, h("span", { class: "icon icon-close", "aria-hidden": "true" })));
  };

  // Drawn only while the tab shows, so fonts load only for a user who looks.
  function render() {
    keepThumbs(new Set(list.entries.map((e) => e.link)));
    if (view.hidden) return;
    note.hidden = true;
    if (!storage) {
      rowsBox.replaceChildren(h("div", { class: "notice" }, h("p", { class: "label" }, t("mine.off")),
        h("p", { class: "banner-body" }, t("mine.offBody"))));
      return;
    }
    const rows = listed();
    if (rows.length === 0) {
      rowsBox.replaceChildren(h("div", { class: "mine-empty" }, h("p", { class: "label" }, t("mine.empty"))));
      return;
    }
    const states = new Map(rows.map(({ e, s }) => [e.id, s]));
    let i = 0;
    rowsBox.replaceChildren(...(full ? [h("div", { class: "notice mine-full", role: "alert" }, h("p", { class: "label" }, t("mine.full")), h("p", { class: "banner-body" }, t("mine.fullBody")))] : []), ...byDay(rows.map(({ e }) => e), new Date(), (d) => date.format(d)).map((g) =>
      h("section", { class: "mine-day" }, h("h3", { class: "meta" }, g.label), ...g.entries.map((e) => row(e, states.get(e.id) ?? null, i++)))));
    rove();
    note.hidden = false;
  }

  return {
    view,
    render,
    openLatest: () => list.entries.some(tryOpen),
    openFor: (sha256) => list.entries.some((e) => fileOf(e) === sha256 && tryOpen(e)),
    save: () => save(),
    detach() { if (saving) save(); setCurrent(null); },
    keep() { if (!current) { add(store.get()); render(); } },
    full: () => full,
    whole,
    get on() { return storage !== null; },
    versions: () => readVersions(versionsFor(store.get())),
    setVersions(next) {
      if (!entry()) add(store.get());
      // The entry's own settings stay: a font set back to how it was designed keeps those it had.
      list = mergeRecent(list, { entries: [{ ...entry()!, at: after(entry()), versions: packVersions(next) }], deleted: [] });
      save();
    },
    ownerOf: (settings) => owners.get(settings) ?? null,
    own: (settings, id) => void owners.set(settings, id),
    files: () => list.entries.flatMap((e) => { const file = fileOf(e); return file && file !== BLANK_SHA256 ? [file] : []; }),
    uses: (sha256) => list.entries.some((e) => fileOf(e) === sha256),
    currentId: () => current,
    changedAt: (id) => list.entries.find((e) => e.id === id)?.at ?? 0,
    openId: (id) => list.entries.some((e) => e.id === id && tryOpen(e)),
    any: () => storage !== null && list.entries.some((e) => fileOf(e) !== null || stateOf(e) !== null),
  };
}
