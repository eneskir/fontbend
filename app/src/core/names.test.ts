import { describe, expect, it } from "vitest";
import { inter } from "./fixtures";
import { menuFamily, postScriptName, readNames, writeNames } from "./names";
import { readTables } from "./sfnt";

const old = readTables(inter).get("name")!;
const names = { family: "Marrow Lane", style: "Regular" as const, code: "wght654", variable: false };
const texts = (table: Uint8Array) => Object.fromEntries(readNames(table).filter((r) => r.platform === 3).map((r) => [r.id, r.text]));

describe("the names of a made font", () => {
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
  it("are told apart by programs, and never cut inside a character", () => {
    expect(postScriptName("星", "Regular")).toMatch(/^Fontbend[0-9A-F]{4}-Regular$/);
    expect(postScriptName("星", "Regular")).not.toBe(postScriptName("月", "Regular"));
    expect(postScriptName("", "Regular")).toBe("Fontbend-Regular");
    expect(menuFamily(`${"A".repeat(25)}🌟`, "Weight 620 Width 90")).toMatch(/^A{25} [0-9A-F]{4}$/);
  });
  it("read a Mac name as the Mac wrote it", () => {
    const text = [0x43, 0x61, 0x66, 0x8e];
    expect(readNames(Uint8Array.from([0, 0, 0, 1, 0, 18, 0, 1, 0, 0, 0, 0, 0, 1, 0, 4, 0, 0, ...text]))[0]!.text).toBe("Café");
  });
});
