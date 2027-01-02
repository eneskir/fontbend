import { beforeEach, describe, expect, it, vi } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "../core/catalog";
import { resetSettings, setMix, setOption, setSubset, setSubsetText, setTracking, startEditing, withAbout } from "../core/editor";
import { readSteps, stepsFrom } from "../core/keptSteps";
import { linkText, openLink } from "../core/link";
import { entryState } from "../core/recent";
import { versionOf } from "../core/versions";
import { createStore } from "../store";

type Fake = { onclick?: () => void; kids: Fake[]; [key: string]: unknown };
vi.mock("./dom", () => ({
  listStep: () => null,
  h: (tag: string, props: object, ...kids: Fake[]): Fake => {
    const el: Fake = {
      tag, ...props, kids, replaceChildren(...k: Fake[]) { el.kids = k; },
      focus() { Object.assign(document, { activeElement: el }); },
      contains: (node: unknown) => el.kids.some((li) => li.kids?.[0] === node),
      querySelectorAll: () => [],
      querySelector: (selector: string) => selector === '[aria-current="step"]' ? el.kids.find((li) => li.kids[0]?.["aria-current"] === "step")?.kids[0] : null,
      addEventListener() {}, click() { el.onclick?.(); },
    };
    return el;
  },
}));
vi.mock("./menu", () => ({ menuButton: () => ({ addEventListener() {}, querySelector() {} }) }));
vi.mock("./open", () => ({ MB: () => "1 MB" }));
vi.mock("./opened", () => ({ allFonts: (c: { fonts: unknown }) => c.fonts, fileOf: () => null }));
vi.mock("./effectFace", () => ({ keepThumbs: () => {} }));
vi.mock("./faces", () => ({}));
vi.mock("./drawn", () => ({}));

const { myFonts } = await import("./myFonts"), { undoControls } = await import("./undo"), { versionList } = await import("./versions");
const catalog = parseCatalog(data), inter = catalog.fonts.find((f) => f.id === "inter")!;
const KEY = "fontbend.recent", noop = () => {};
const disk = new Map<string, string>(), session = new Map<string, string>();
const full = new Set<string>();
const storage = (kept: Map<string, string>) => ({ getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => kept.delete(k), setItem(k: string, v: string) { if (full.has(k)) throw new Error("full"); kept.set(k, v); } });

/** A tab of the app, with what keeps its work. */
function tab() {
  const heard: Record<string, ((e: unknown) => void)[]> = {};
  const addEventListener = (kind: string, f: (e: unknown) => void) => void (heard[kind] ??= []).push(f);
  vi.stubGlobal("window", { addEventListener, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
  const page = { addEventListener, visibilityState: "hidden", activeElement: null, documentElement: {} };
  vi.stubGlobal("document", page);
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("HTMLElement", class {}); vi.stubGlobal("HTMLInputElement", class {}); vi.stubGlobal("HTMLTextAreaElement", class {});
  const store = createStore(startEditing(inter)), mine = myFonts(store, catalog, noop, noop, noop, noop, {} as HTMLElement, noop);
  const steps = undoControls(store, noop, undefined, { ...mine, on: true, available: () => catalog.fonts, stateOf: async (v) => entryState(catalog.fonts, { id: "", ...v }) });
  const say = (kind: string, e: unknown = {}) => { vi.stubGlobal("document", page); for (const f of heard[kind] ?? []) f(e); };
  return {
    store, mine, steps, say,
    space: (n: number) => { store.update((s) => setTracking(s, n)); },
    get at() { return store.get().settings.tracking; },
    told: () => say("storage", { key: KEY, newValue: disk.get(KEY) }),
  };
}
const rest = () => vi.advanceTimersByTime(1000);
const kept = () => (JSON.parse(disk.get(KEY) ?? '{"entries":[]}') as { entries: { id: string; link: string; name: string | null }[] }).entries;
const spaceOf = (link: string) => openLink(catalog.fonts, link).state.settings.tracking;
const spaces = () => kept().map((e) => spaceOf(e.link)).sort((a, b) => a - b);

beforeEach(() => {
  vi.useFakeTimers();
  disk.clear(); session.clear(); full.clear();
  vi.stubGlobal("requestAnimationFrame", noop);
  vi.stubGlobal("localStorage", storage(disk));
  vi.stubGlobal("sessionStorage", storage(session));
});

describe("work kept in My fonts", () => {
  it("keeps the maker and license that came with a project, also of a font as it was designed", () => {
    const about = { designer: "Firstname Lastname", version: "2.5", license: "OFL" } as const, a = tab();
    a.store.update((s) => withAbout(s, about)); rest();
    const b = tab();
    expect(b.mine.openLatest()).toBe(true);
    expect(b.store.get().settings.about).toEqual(about);
    expect(kept()[0]!.link).not.toContain("Firstname");
  });

  it("keeps keyboard focus on the restored step across both history renders", () => {
    const a = tab();
    a.space(10); rest();
    const view = a.steps.view as unknown as Fake;
    view.hidden = false; a.steps.render();
    const step = () => view.kids[1]!.kids[1]!.kids[1]!.kids[0]!;
    Object.assign(document, { activeElement: step() });
    step().onclick!();
    expect(a.at).toBe(0);
    a.steps.render();
    expect(document.activeElement === (step() as unknown)).toBe(true);
  });

  /** Two fonts made from the same one, the first opened again. */
  const two = () => {
    const a = tab();
    a.space(10); rest();
    const first = a.mine.currentId()!;
    a.mine.detach(); a.space(20); rest();
    const second = a.mine.currentId()!;
    a.mine.openId(first); rest();
    return { a, first, second };
  };

  it("goes back to the right font when Undo leaves the one just opened", () => {
    const { a, first, second } = two();
    a.steps.undo.click(); rest();
    expect([a.mine.currentId(), a.at]).toEqual([second, 20]);
    a.space(25); rest();
    expect([first, second].map((id) => spaceOf(kept().find((e) => e.id === id)!.link))).toEqual([10, 25]);
  });

  it("does so after the next visit too", () => {
    const { a, first, second } = two();
    a.space(11); a.say("pagehide");
    const b = tab();
    b.mine.openId(first); b.steps.begin(); b.steps.bring(catalog.fonts);
    b.steps.undo.click(); b.steps.undo.click(); rest();
    expect([b.mine.currentId(), b.at]).toEqual([second, 20]);
    expect(kept()).toHaveLength(2);
    expect(spaceOf(kept().find((e) => e.id === first)!.link)).toBe(10);
  });

  it("leaves what another tab changed as it is, and goes on in a font of its own", () => {
    const a = tab();
    a.space(10); rest();
    const b = tab();
    b.mine.openLatest(); rest();
    a.space(42); rest(); b.told();
    b.store.update((s) => ({ ...s, name: "Harbor" })); rest();
    expect(spaces()).toEqual([10, 42]);
    b.steps.undo.click(); rest();
    expect(spaces()).toEqual([10, 42]);
  });

  it("does so where the other tab's change was not heard of in time, its versions kept", () => {
    const a = tab();
    a.space(10); rest();
    const b = tab();
    b.mine.openLatest(); rest();
    a.mine.setVersions([versionOf(a.store.get(), "Draft", 5)]);
    vi.advanceTimersByTime(5);
    b.space(30); b.told(); rest();
    expect(spaces()).toEqual([10, 30]);
    a.told();
    expect(a.mine.versions().map((v) => v.label)).toEqual(["Draft"]);
  });

  it("leaves a font another tab changed as it is when Undo goes back to it", () => {
    const { a, first } = two();
    a.mine.openId(kept().find((e) => e.id !== first)!.id); rest();
    const b = tab();
    b.mine.openId(first); b.space(42); rest(); a.told();
    a.steps.undo.click(); rest();
    expect(a.at).toBe(10);
    expect(spaces()).toEqual([10, 20, 42]);
  });

  it("keeps both where another tab changed the font just before a language change", async () => {
    const a = tab();
    a.space(10); rest();
    const b = tab(), page = await import("./page");
    b.mine.openLatest(); rest();
    a.space(42); rest();
    expect(page.carryPage(b.store, b.mine, {})).toBe(true);
    vi.resetModules();
    const again = await import("./page"), c = tab();
    expect(again.comeBack(c.store, catalog, c.mine)).toBe(true); rest();
    expect(c.at).toBe(10);
    expect(spaces()).toEqual([10, 42]);
  });

  it("keeps both where another tab changed a font just after it was left here", () => {
    for (const leave of [(a: ReturnType<typeof tab>, second: string) => { a.mine.openId(second); }, (a: ReturnType<typeof tab>) => { a.store.update((s) => ({ ...startEditing(inter), sample: s.sample })); }]) {
      disk.clear();
      const { a, first, second } = two(), b = tab();
      b.mine.openId(first); rest();
      a.space(11); vi.advanceTimersByTime(12); leave(a, second);
      b.space(42); b.mine.save(); a.told(); rest();
      expect(spaces()).toEqual([11, 20, 42]);
    }
  });

  it("leaves another tab's change whole when that font is opened here and undone", () => {
    const { a, first, second } = two(), b = tab();
    b.mine.openId(first); rest();
    a.mine.openId(second); rest();
    b.space(42); rest(); a.told();
    a.mine.openId(first); rest();
    a.steps.undo.click(); rest(); a.steps.undo.click(); rest();
    expect(spaces()).toContain(42);
  });

  it("leaves another tab's change whole when Undo goes back past it on the next visit", () => {
    const { a, first, second } = two(), b = tab();
    b.mine.openId(first); rest();
    a.mine.openId(second); rest();
    b.space(42); rest(); a.told();
    a.space(21); rest(); a.say("pagehide");
    const c = tab();
    c.mine.openLatest(); c.steps.begin(); c.steps.bring(catalog.fonts);
    c.steps.undo.click(); rest(); c.steps.undo.click(); rest();
    expect(spaces()).toContain(42);
  });

  it("keeps both where another tab changed the font while a language change loaded the page", async () => {
    const { a, first } = two(), b = tab();
    b.mine.openId(first); rest();
    vi.resetModules();
    (await import("./page")).carryPage(a.store, a.mine, {});
    vi.advanceTimersByTime(5);
    b.space(42); rest();
    vi.resetModules();
    const again = await import("./page"), c = tab();
    again.comeBack(c.store, catalog, c.mine); rest();
    expect(spaces()).toEqual([10, 20, 42]);
    expect(c.at).toBe(10);
  });

  it("comes back as the tab that changed it last left it", async () => {
    const { first, second } = two();
    vi.resetModules();
    const page = await import("./page"), idle = tab();
    idle.mine.openId(second); idle.steps.begin(); page.leavePage(idle.store, idle.mine); idle.say("pagehide");
    const active = tab();
    active.mine.openId(first); active.steps.begin(); page.leavePage(active.store, active.mine);
    active.space(44); rest(); active.say("pagehide"); idle.say("pagehide");
    vi.resetModules();
    const again = await import("./page"), c = tab();
    again.comeBack(c.store, catalog, c.mine); c.steps.begin(); c.steps.bring(catalog.fonts);
    expect([c.at, c.steps.undo.disabled]).toEqual([44, false]);
  });

  it("comes back reset after Reset all, which Undo takes back, My fonts still having the changes", async () => {
    vi.resetModules();
    const page = await import("./page"), a = tab();
    page.leavePage(a.store, a.mine);
    a.space(10); rest();
    a.store.update(resetSettings); rest(); a.say("pagehide");
    vi.resetModules();
    const again = await import("./page"), b = tab();
    expect(again.comeBack(b.store, catalog, b.mine)).toBe(true);
    b.steps.begin(); b.steps.bring(catalog.fonts); rest();
    expect([b.at, b.mine.currentId(), spaces()]).toEqual([0, a.mine.currentId(), [10]]);
    b.steps.undo.click();
    expect(b.at).toBe(10);
  });

  it("is written as soon as the page is hidden", () => {
    const a = tab();
    a.space(55); a.say("visibilitychange");
    expect(spaces()).toEqual([55]);
  });

  it("holds a font whose only change is a letter option or a name", () => {
    tab().store.update((s) => setOption(s, "tnum", true)); rest();
    expect(kept()).toHaveLength(1);
    tab().store.update((s) => ({ ...s, name: "Harbor" })); rest();
    expect(kept().map((e) => e.name).sort()).toEqual(["Harbor", null]);
  });

  it("comes back as it was after a language change, when My fonts had no room for it", async () => {
    const a = tab(), page = await import("./page");
    a.space(10); rest();
    full.add(KEY); a.space(88); rest();
    expect(page.carryPage(a.store, a.mine, {})).toBe(true);
    vi.resetModules();
    const again = await import("./page"), b = tab();
    expect(again.comeBack(b.store, catalog, b.mine)).toBe(true);
    expect(b.at).toBe(88);
    full.add("fontbend.carry");
    expect(again.carryPage(b.store, b.mine, {})).toBe(false);
  });
});

describe("History and versions", () => {
  it("keeps the saved version focused after restoring it", async () => {
    const a = tab();
    a.space(10); rest();
    a.mine.setVersions([versionOf(a.store.get(), "Draft", 1)]);
    a.space(20); rest();
    const view = a.steps.view as unknown as Fake;
    view.hidden = false; a.steps.render();
    const version = () => view.kids[0]!.kids[1]!.kids[1]!.kids[0]!;
    Object.assign(document, { activeElement: version() });
    version().onclick!();
    await vi.advanceTimersByTimeAsync(1);
    a.steps.render();
    expect(a.at).toBe(10);
    expect(document.activeElement === (version() as unknown)).toBe(true);
  });

  it("takes a version back as one step, the sample left as it is", async () => {
    const a = tab();
    a.space(10); rest();
    a.mine.setVersions([versionOf(a.store.get(), "Draft", 1)]);
    a.space(20); rest();
    a.store.update((s) => ({ ...s, text: "Kahve" }));
    a.space(30);
    const view = a.steps.view as unknown as Fake;
    view.hidden = false; a.steps.render();
    view.kids[0]!.kids[1]!.kids[1]!.kids[0]!.onclick!();
    await vi.advanceTimersByTimeAsync(1);
    expect([a.at, a.store.get().text]).toEqual([10, "Kahve"]);
    view.hidden = true;
    a.steps.undo.click();
    expect(a.at).toBe(30);
  });

  it("keeps a version an AI added while another one was renamed", () => {
    const a = tab();
    a.space(10); rest();
    a.mine.setVersions([versionOf(a.store.get(), "Draft", 1)]);
    const list = versionList({ ...a.mine, on: true, stateOf: async () => null }, a.store.get, noop, String);
    list.render();
    const rows = (list.el as unknown as Fake).kids[1]!;
    rows.kids[1]!.kids[1]!.kids[0]!.onclick!();
    a.mine.setVersions([versionOf(a.store.get(), "Before AI", 2), ...a.mine.versions()]);
    list.render();
    const form = rows.kids[1]! as Fake & { onsubmit(e: object): void };
    form.kids[0]!.value = "Renamed";
    form.onsubmit({ preventDefault: noop });
    expect(a.mine.versions().map((v) => v.label)).toEqual(["Before AI", "Renamed"]);
  });

  it("are not written over by a tab where nothing was done", () => {
    const a = tab();
    a.space(17); rest(); a.say("pagehide");
    const idle = tab();
    idle.mine.openLatest(); idle.steps.begin(); idle.steps.bring(catalog.fonts);
    a.space(43); rest(); a.say("pagehide");
    idle.say("pagehide");
    expect(stepsFrom(catalog.fonts, readSteps(disk.get("fontbend.history")!), a.store.get())).not.toBeNull();
    expect(linkText(a.store.get())).toBe(kept()[0]!.link);
  });
});

it("keeps a borrowed letter when renamed before its font loads", () => {
  const link = linkText(startEditing(inter)) + "&mix=missing.A";
  disk.set(KEY, JSON.stringify({ v: 1, entries: [{ id: "a", at: 1, name: null, link }] }));
  const a = tab();
  a.mine.openLatest();
  a.store.update((s) => ({ ...s, name: "Next" }));
  rest();
  expect(kept().map((e) => e.id)).toEqual(["a"]);
  const fonts = [...catalog.fonts, { ...inter, id: "missing" }];
  expect(openLink(fonts, kept()[0]!.link).state.settings.mix.A).toBe("missing");
  a.store.update((s) => setMix(s, "A", "fraunces", fonts));
  a.store.update((s) => setMix(s, "A", null, fonts));
  rest();
  expect(openLink(fonts, kept()[0]!.link).state.settings.mix).toEqual({});
});

it("brings versions through a language change when My fonts is full", async () => {
  const a = tab(), page = await import("./page");
  a.space(10); rest();
  full.add(KEY);
  a.mine.setVersions([versionOf(a.store.get(), "Draft", 1)]);
  expect(page.carryPage(a.store, a.mine, {})).toBe(true);
  vi.resetModules();
  const again = await import("./page"), b = tab();
  again.comeBack(b.store, catalog, b.mine);
  expect(b.mine.versions().map((v) => v.label)).toEqual(["Draft"]);
});

it("keeps versions here after another tab renames the font", () => {
  const a = tab();
  a.space(10); rest();
  a.mine.setVersions([versionOf(a.store.get(), "Draft", 1)]);
  const b = tab();
  b.mine.openLatest();
  b.store.update((s) => ({ ...s, name: "Elsewhere" }));
  rest(); a.told();
  expect(a.mine.versions()[0]?.label).toBe("Draft");
  a.space(20); rest();
  expect(a.mine.versions()[0]?.label).toBe("Draft");
});

it("keeps a new font in a full list after the clock goes back", () => {
  const link = linkText(startEditing(inter));
  const entries = Array.from({ length: 100 }, (_, i) => ({ id: String(i), at: Date.now() + 500 - i, name: null, link }));
  disk.set(KEY, JSON.stringify({ v: 1, entries }));
  const a = tab();
  a.space(25); rest();
  expect(spaces()).toContain(25);
  expect(kept()).toHaveLength(100);
});

it("saves the next edit separately after another tab deletes the font", () => {
  const a = tab();
  a.space(10); rest();
  const id = a.mine.currentId();
  disk.set(KEY, JSON.stringify({ v: 1, entries: [], deleted: [{ id, at: Date.now() + 500 }] }));
  a.told();
  a.space(20); rest();
  expect(spaces()).toEqual([20]);
  expect(kept()[0]!.id).not.toBe(id);
});

it("remembers the download characters without replacing a reset design", () => {
  const a = tab();
  const choose = () => a.store.update((s) => setSubsetText(setSubset(s, "text"), "QW"));
  choose(); rest();
  expect(kept()).toHaveLength(0);
  a.mine.keep(); rest();
  const b = tab();
  b.mine.openLatest();
  b.store.update((s) => setSubsetText(s, "AB"));
  b.mine.keep(); rest();
  expect(openLink(catalog.fonts, kept()[0]!.link).state.settings.subsetText).toBe("AB");
  b.space(30); rest();
  b.store.update(resetSettings);
  b.store.update((s) => setSubsetText(s, "CD"));
  rest();
  expect(spaces()).toEqual([30]);
});

it("deletes only the version with the chosen family name", () => {
  const a = tab(), v = versionOf(a.store.get(), "Draft", 1);
  a.mine.setVersions([{ ...v, name: "First" }, { ...v, name: "Second" }]);
  const list = versionList({ ...a.mine, on: true, stateOf: async () => null }, a.store.get, noop, String);
  list.render();
  const rows = (list.el as unknown as Fake).kids[1]!;
  rows.kids[1]!.kids[1]!.kids[1]!.onclick!();
  rows.kids[1]!.kids[2]!.kids[1]!.onclick!();
  expect(a.mine.versions().map((x) => x.name)).toEqual(["Second"]);
});

it("keeps the suggested name after clearing the only edit", () => {
  const a = tab();
  a.store.update((s) => ({ ...s, name: "Custom" }));
  rest();
  a.store.update((s) => ({ ...s, name: null }));
  rest();
  const b = tab();
  expect(b.mine.openLatest()).toBe(true);
  expect(b.store.get().name).toBeNull();
});

it.each(["gone", null])("leaves a deleted name-only font out on return (entry %s)", async (entry) => {
  disk.set("fontbend.page", JSON.stringify({ entry, name: "Deleted", link: linkText(startEditing(inter)) }));
  vi.resetModules();
  const page = await import("./page"), a = tab();
  expect(page.comeBack(a.store, catalog, a.mine)).toBe(false);
  rest();
  expect(kept()).toHaveLength(0);
});

it("keeps both visits' edits when leaving before History loads", () => {
  const a = tab();
  a.space(10); rest(); a.say("pagehide");
  const b = tab();
  b.mine.openLatest(); b.steps.begin();
  b.space(20); b.say("pagehide");
  const c = tab();
  c.mine.openLatest(); c.steps.begin(); c.steps.bring(catalog.fonts);
  expect(c.at).toBe(20);
  c.steps.undo.click();
  expect(c.at).toBe(10);
  c.steps.undo.click();
  expect(c.at).toBe(0);
});

it("saves History when space returns without another edit", () => {
  const a = tab();
  a.space(10);
  full.add("fontbend.history");
  a.say("visibilitychange");
  full.clear();
  a.say("pagehide");
  const b = tab();
  b.mine.openLatest(); b.steps.begin(); b.steps.bring(catalog.fonts);
  expect(b.at).toBe(10);
  b.steps.undo.click();
  expect(b.at).toBe(0);
});

it("keeps both version lists when another tab saves during a language change", async () => {
  const a = tab(), page = await import("./page");
  a.space(10); rest();
  a.mine.setVersions([versionOf(a.store.get(), "Here", 1)]);
  page.carryPage(a.store, a.mine, {});
  const b = tab();
  b.mine.openLatest();
  b.mine.setVersions([versionOf(b.store.get(), "There", 2)]);
  vi.resetModules();
  const again = await import("./page"), c = tab();
  again.comeBack(c.store, catalog, c.mine);
  expect(c.mine.versions()[0]?.label).toBe("Here");
  expect(c.mine.openId(b.mine.currentId()!)).toBe(true);
  expect(c.mine.versions()[0]?.label).toBe("There");
});
