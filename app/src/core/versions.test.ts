import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { setAxis, setDrawing, startEditing, type EditorState } from "./editor";
import { entryState, mergeRecent, parseRecent, serializeRecent } from "./recent";
import { drawnOutline, type Shape } from "./shapes";
import { isVersion, nextLabel, packVersions, readVersions, versionOf } from "./versions";

const fonts = parseCatalog(catalog).fonts, inter = startEditing(fonts.find((f) => f.id === "inter")!);
const stem = (x: number): Shape[] => [{ ink: "add", nodes: [{ x: 50, y: 0 }, { x, y: 0 }, { x, y: 700 }, { x: 50, y: 700 }] }];
const drawn = (s: EditorState, c: string, x: number) => setDrawing(s, c, { ...drawnOutline({ shapes: stem(x), advance: 260 })!, shapes: stem(x) });

describe("versions", () => {
  it("bring the font back as it was, its drawn letters and its name among them", () => {
    const first = { ...drawn(inter, "l", 170), name: "Harbor" }, second = setAxis(drawn(first, "l", 210), "wght", 700);
    const [late, early] = readVersions(packVersions([versionOf(second, "Wide", 2000), versionOf(first, "Narrow", 1000)]));
    expect([late!.label, late!.at, early!.label, early!.at]).toEqual(["Wide", 2000, "Narrow", 1000]);
    const back = entryState(fonts, { id: "", ...early! })!;
    expect(back.name).toBe("Harbor");
    expect(back.settings).toEqual(first.settings);
    expect(entryState(fonts, { id: "", ...late! })!.settings).toEqual(second.settings);
  });

  it("know the one the font stands at", () => {
    const heavy = setAxis(inter, "wght", 700), v = versionOf(heavy, "Heavy", 1);
    expect(isVersion(v, heavy)).toBe(true);
    expect(isVersion(v, setAxis(inter, "wght", 700))).toBe(true);
    expect(isVersion(v, inter)).toBe(false);
    expect(isVersion(v, { ...heavy, name: "Harbor" })).toBe(false);
  });

  it("take little room for a font with many letters drawn", () => {
    const full = [..."abcdefghijklmnopqrstuvwxyz"].reduce((s, c, i) => drawn(s, c, 170 + i), inter), one = packVersions([versionOf(full, "1", 1)]);
    const list = Array.from({ length: 10 }, (_, i) => versionOf(drawn(full, "m", 300 + i), String(i), i));
    expect(packVersions(list).length).toBeLessThan(one.length * 2);
  });

  it("stay with their font in My fonts", () => {
    const versions = packVersions([versionOf(inter, "First", 1)]), list = { entries: [{ id: "a", at: 5, link: "v=1&f=inter", name: null, versions }], deleted: [] };
    expect(readVersions(mergeRecent(parseRecent(serializeRecent(list))!, { entries: [], deleted: [] }).entries[0]!.versions)).toHaveLength(1);
  });

  it("are numbered past the names taken", () => {
    const named = (n: number) => `Version ${n}`, v = (label: string) => versionOf(inter, label, 1);
    expect(nextLabel([], named)).toBe("Version 1");
    expect(nextLabel([v("Version 2")], named)).toBe("Version 3");
    expect(nextLabel([v("Version 2"), v("For the poster")], named)).toBe("Version 3");
  });

  it("are none where the text can't be read", () => {
    for (const text of [undefined, "", "{", "null", "[]", '{"v":2,"versions":[]}', '{"v":1,"versions":[[1,2]]}', '{"v":1,"versions":[[[0,"a",0],[0,"",0],null,"x","A"]]}']) expect(readVersions(text), String(text)).toEqual([]);
  });
});

it("keeps the newest version without passing its settings to a damaged one", () => {
  const latest = versionOf(inter, "Latest", 2);
  const saved = JSON.parse(packVersions([latest, versionOf(setAxis(inter, "wght", 700), "Old", 1)]));
  saved.versions[1][0] = [latest.link.length + 1, "", 0];
  expect(readVersions(JSON.stringify(saved))).toEqual([latest]);
});
