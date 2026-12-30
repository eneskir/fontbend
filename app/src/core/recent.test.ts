import { describe, expect, it } from "vitest";
import { parseCatalog } from "./catalog";
import { inter } from "./fixtures";
import { openedFont, readFontFile } from "./open";
import { byDay, copyName, deleteRecent, entryState, mergeRecent, NO_FONTS, parseRecent, RECENT_LIMIT, serializeRecent, type Deleted, type RecentEntry, type RecentList } from "./recent";
import data from "../catalog.json";

const entry = (id: string, at: number, name: string | null = null): RecentEntry => ({ id, at, link: `v=1&f=inter&wght=${at % 900 + 100}&sub=all&out=ttf`, name });

describe("recent fonts", () => {
  const list = (entries: RecentEntry[], deleted: Deleted[] = []): RecentList => ({ entries, deleted });

  it("reads back what it wrote", () => {
    const written = list([entry("a", 3, "My Headline"), entry("b", 2)], [{ id: "c", at: 4 }]);
    expect(parseRecent(serializeRecent(written))).toEqual(written);
  });

  it("starts empty from nothing or from text it can't read, and drops entries of the wrong shape", () => {
    for (const text of [null, "", "{", "[]", "42", '{"v":1}', '{"entries":[]}']) expect(parseRecent(text), String(text)).toEqual(NO_FONTS);
    const mixed = JSON.stringify({ v: 1, entries: [entry("a", 1), { id: "", at: 1, link: "x", name: null }, { id: "c", at: "1", link: "x", name: null }, { id: "d", at: 1, link: "x" }],
      deleted: [{ id: "e", at: 2 }, { id: "f" }, "g"] });
    expect(parseRecent(mixed)).toEqual(list([entry("a", 1)], [{ id: "e", at: 2 }]));
  });

  it("brings a font back with the shapes of its drawn letters", () => {
    const fonts = parseCatalog(data).fonts, e = { ...entry("a", 1), link: "v=1&f=inter&dr=6c.220.M50 0L50 700L170 700L170 0Z&sub=all&out=ttf", shapes: "6c.a50,0;170,0;170,700;50,700" };
    expect(parseRecent(serializeRecent(list([e])))!.entries).toEqual([e]);
    expect(entryState(fonts, e)!.settings.drawings.l!.shapes).toHaveLength(1);
    expect(parseRecent(serializeRecent(list([{ ...e, shapes: 3 as unknown as string }])))!.entries).toEqual([]);
  });

  it("reads a list written before fonts could be deleted", () => {
    expect(parseRecent(JSON.stringify({ v: 1, entries: [entry("a", 1)] }))).toEqual(list([entry("a", 1)]));
  });

  it("leaves a later version's list alone", () => {
    expect(parseRecent('{"v":2,"entries":[]}')).toBeNull();
  });

  it("merges two tabs' lists: each font once at its latest, newest first, at most the limit", () => {
    const mine = list([entry("a", 10), entry("b", 5)]), theirs = list([entry("b", 7, "Renamed"), entry("c", 1)]);
    expect(mergeRecent(mine, theirs)).toEqual(list([entry("a", 10), entry("b", 7, "Renamed"), entry("c", 1)]));
    const many = list(Array.from({ length: RECENT_LIMIT + 5 }, (_, i) => entry(`e${i}`, i)));
    const kept = mergeRecent(many, NO_FONTS).entries;
    expect(kept).toHaveLength(100);
    expect(kept[0]!.at).toBe(RECENT_LIMIT + 4);
  });

  it("deletes a font for good, even when another tab still has it", () => {
    const before = list([entry("a", 10), entry("b", 5)]);
    const after = deleteRecent(before, "b", 20);
    expect(after.entries).toEqual([entry("a", 10)]);
    // The other tab writes its older copy back: "b" stays deleted, in either order.
    expect(mergeRecent(after, before).entries).toEqual([entry("a", 10)]);
    expect(mergeRecent(before, after).entries).toEqual([entry("a", 10)]);
    expect(parseRecent(serializeRecent(mergeRecent(after, before)))?.entries).toEqual([entry("a", 10)]);
  });

  it("brings a deleted font back when another tab changes it afterwards", () => {
    const after = deleteRecent(list([entry("a", 10), entry("b", 5)]), "b", 20);
    expect(mergeRecent(after, list([entry("b", 30)])).entries).toEqual([entry("b", 30), entry("a", 10)]);
  });

  it("names a copy with the next number free, within the longest name", () => {
    expect(copyName("Halfmoon Sans", ["Halfmoon Sans"], 31)).toBe("Halfmoon Sans 2");
    expect(copyName("Halfmoon Sans 2", ["Halfmoon Sans", "Halfmoon Sans 2"], 31)).toBe("Halfmoon Sans 3");
    expect(copyName("A".repeat(31), [], 31)).toBe(`${"A".repeat(29)} 2`);
  });

  it("groups by day in the computer's time zone", () => {
    const now = new Date(2026, 10, 23, 9, 30);
    const at = (d: number, h: number) => new Date(2026, 10, d, h).getTime();
    const groups = byDay([entry("y", at(22, 23)), entry("t1", at(23, 0)), entry("old", at(20, 12)), entry("t2", at(23, 9))], now, (d) => `day ${d.getDate()}`);
    expect(groups.map((g) => [g.label, g.entries.map((e) => e.id)])).toEqual([["Today", ["t2", "t1"]], ["Yesterday", ["y"]], ["day 20", ["old"]]]);
  });

  it("brings back a catalog font or an open font file, and nothing in place of a file that isn't open", async () => {
    const fonts = parseCatalog(data).fonts;
    const at = (link: string): RecentEntry => ({ id: "x", at: 1, link, name: "Mine" });
    const fraunces = entryState(fonts, at("v=1&f=fraunces&wght=800&sub=all&out=ttf"));
    expect([fraunces?.font.id, fraunces?.settings.axes, fraunces?.name]).toEqual(["fraunces", { wght: 800 }, "Mine"]);

    const r = await readFontFile(inter, async () => { throw new Error("no WOFF2 here"); });
    if (!r.ok) throw new Error(JSON.stringify(r.problem));
    const own = openedFont(r.file, { sha256: "cd".repeat(32), fileName: "Inter.ttf", url: "blob:x", oflTemplate: "OFL.txt" });
    const file = at(`v=1&f=local:${"cd".repeat(32)}&wght=700&sub=all&out=ttf`);
    expect(entryState([...fonts, own], file)?.font).toBe(own);
    expect(entryState(fonts, file)).toBeNull();
    expect(entryState(fonts, at("v=9&f=fraunces"))).toBeNull();
    expect(entryState(fonts, at("not a link"))).toBeNull();
  });

  it("keeps a font whose time no calendar has", () => {
    const back = parseRecent(serializeRecent(list([entry("a", 1e16)])))!;
    expect(back.entries.map((e) => [e.id, e.at])).toEqual([["a", 0]]);
    expect(byDay(back.entries, new Date(), String)).toHaveLength(1);
  });
});

it("keeps both fonts when one version list is damaged", () => {
  const a = entry("a", 2), b = entry("b", 1, "Saved");
  const saved = JSON.stringify({ v: 1, entries: [a, { ...b, versions: 42 }] });
  expect(parseRecent(saved)?.entries).toEqual([a, b]);
});

it("keeps an idle tab from restoring any of the last 1000 deletions", () => {
  const deleted = Array.from({ length: 1001 }, (_, i) => ({ id: String(i), at: i + 1 }));
  const empty = mergeRecent(NO_FONTS, { entries: [], deleted });
  const idle = { entries: [entry("1", 1)], deleted: [] };
  expect(mergeRecent(empty, idle).entries).toEqual([]);
  expect(empty.deleted).toHaveLength(1000);
});

it("leaves a whole character before the copy number", () => {
  const stem = "R".repeat(28);
  expect(copyName(stem + "\u{1f31f}", [], 31)).toBe(stem + " 2");
});
