import { describe, expect, it } from "vitest";
import { inter, recursive } from "./fixtures";
import { menuFamily, pruneStat, readNames, writeNames } from "./names";
import { readTables } from "./sfnt";

const old = readTables(inter).get("name")!;
const names = { family: "Marrow Lane", style: "Regular" as const, code: "wght654", variable: false };
const texts = (table: Uint8Array) => Object.fromEntries(readNames(table).filter((r) => r.platform === 3).map((r) => [r.id, r.text]));

describe("the names of a made font", () => {
  it("keeps Upright and Italic when all Recursive sliders stay", () => {
    const tables = readTables(recursive), stat = tables.get("STAT")!;
    expect(pruneStat(stat, tables.get("fvar"))).toEqual(stat);
  });

  it("keep the original's copyright and say the font was modified", () => {
    const said = texts(writeNames(old, { ...names, info: { designer: "A Studio", year: 2026 } }))[0]!.split("\n");
    expect(said[0]).toMatch(/^Copyright .*Inter/);
    expect(said.slice(1)).toEqual(["Copyright 2026 A Studio", "Modified with Fontbend (fontbend.com)."]);
  });

  it("keep a copyright that only the Mac's records hold", () => {
    const text = "Copyright 1994 A Foundry", v = new Uint8Array(6 + 12 + text.length), w = new DataView(v.buffer);
    w.setUint16(2, 1); w.setUint16(4, 18); w.setUint16(6, 1); w.setUint16(14, text.length);
    v.set(new TextEncoder().encode(text), 18);
    expect(texts(writeNames(v, names))[0]).toBe(`${text}\nModified with Fontbend (fontbend.com).`);
  });

  it("say a font drawn in Fontbend from nothing was made with it, once, however often it is saved", () => {
    const blank = writeNames(new Uint8Array([0, 0, 0, 0, 0, 6]), names);
    expect(texts(blank)[0]).toBe("Made with Fontbend (fontbend.com).");
    const signed = writeNames(blank, { ...names, info: { designer: "A Studio", year: 2026 } });
    expect(texts(signed)[0]).toBe("Copyright 2026 A Studio\nMade with Fontbend (fontbend.com).");
    expect(texts(writeNames(signed, names))[0]).toBe("Copyright 2026 A Studio\nMade with Fontbend (fontbend.com).");
  });

  it("show menus the name alone when asked, with the settings left in the PostScript name", () => {
    const alone = texts(writeNames(old, { ...names, menu: "" }));
    expect(alone).toMatchObject({ 1: "Marrow Lane", 4: "Marrow Lane", 6: "MarrowLane-wght654" });
    expect(alone[16]).toBeUndefined();
    expect(texts(writeNames(old, names))[1]).toBe("Marrow Lane wght654");
  });
});

describe("Names of every script", () => {
  it("are never cut inside a character", () => {
    expect(menuFamily(`${"A".repeat(25)}🌟`, "Weight 620 Width 90")).toMatch(/^A{25} [0-9A-F]{4}$/);
  });
  it("read a Mac name as the Mac wrote it", () => {
    const text = [0x43, 0x61, 0x66, 0x8e];
    expect(readNames(Uint8Array.from([0, 0, 0, 1, 0, 18, 0, 1, 0, 0, 0, 0, 0, 1, 0, 4, 0, 0, ...text]))[0]!.text).toBe("Café");
  });

  it("tell apart two families that have no Latin letter, by all but the PostScript name", () => {
    const [a, b] = ["\u661f", "\u6708"].map((family) => texts(writeNames(old, { family, style: "Regular", variable: true }))) as [Record<number, string>, Record<number, string>];
    expect(a[6]).toBe(b[6]);
    expect(a[3]).not.toBe(b[3]);
    expect(a[25]).not.toBe(b[25]);
    expect(a[25]).toMatch(/^[A-Za-z0-9]+$/);
  });
});
