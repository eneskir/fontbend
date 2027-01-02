import { beforeAll, describe, expect, it } from "vitest";
import { compress, decompress } from "woff2-encoder";
import { glyphMap } from "./cmap";
import { inter } from "./fixtures";
import { writeNames } from "./names";
import { claimedName, licenseOf, oflText, OPEN_MAX, openedFont, readFontFile } from "./open";
import { readTables, view, writeFont } from "./sfnt";
import { variableGlyph } from "./variation";

const read = (bytes: Uint8Array) => readFontFile(bytes, decompress);

/** A WOFF 1.0 file of a font, its tables zlib-compressed, as font tools write them. */
async function woff(font: Uint8Array): Promise<Uint8Array> {
  const tables = [...readTables(font)];
  // As the format asks, a table that doesn't get smaller is stored as it is.
  const packed = await Promise.all(tables.map(async ([, data]) => {
    const z = new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    return z.length < data.length ? z : data;
  }));
  let at = 44 + tables.length * 20;
  const out = new Uint8Array(at + packed.reduce((n, p) => n + ((p.length + 3) & ~3), 0));
  const v = view(out);
  out.set([0x77, 0x4f, 0x46, 0x46]);
  v.setUint32(4, view(font).getUint32(0));
  v.setUint16(12, tables.length);
  tables.forEach(([tag, data], i) => {
    const d = 44 + i * 20;
    for (let k = 0; k < 4; k++) out[d + k] = tag.charCodeAt(k);
    v.setUint32(d + 4, at); v.setUint32(d + 8, packed[i]!.length); v.setUint32(d + 12, data.length);
    out.set(packed[i]!, at);
    at += (packed[i]!.length + 3) & ~3;
  });
  return out;
}

const without = (font: Uint8Array, ...tags: string[]) => {
  const tables = readTables(font);
  for (const t of tags) tables.delete(t);
  return writeFont(font, tables);
};

describe("the name a trademark notice claims", () => {
  it("is the family's where the notice says it, else the one the notice says, else none", () => {
    expect(claimedName("Inter UI and Inter is a trademark of rsms.", "Inter")).toBe("Inter");
    expect(claimedName("Roboto is a trademark of Google.", "My Sans")).toBe("Roboto");
    expect(claimedName("Book Antiqua® is a registered trademark of The Monotype Corporation.", "My Serif")).toBe("Book Antiqua");
    expect(claimedName("Arial ® Trademark of Monotype Typography ltd", "My Sans")).toBe("Arial");
    expect(claimedName("All rights reserved. BerlinSans is a trademark of The Font Bureau, Inc.", "My Sans")).toBe("BerlinSans");
    expect(claimedName("The Font Bureau, Inc.", "My Sans")).toBeNull();
    expect(claimedName("", "My Sans")).toBeNull();
  });
});

describe("opening a font file", () => {
  it("reads a variable TrueType font: names, glyphs, axes and its OFL license", async () => {
    const r = await read(inter);
    if (!r.ok) throw new Error(JSON.stringify(r.problem));
    expect(r.file.family).toBe("Inter");
    expect(r.file.license).toBe("ofl");
    expect(r.file.trademark).toBe(true);
    expect(r.file.mark).toBe("Inter");
    expect(r.file.glyphs).toBe(view(readTables(inter).get("maxp")!).getUint16(4));
    expect(r.file.axes.map((a) => a.tag)).toEqual(["opsz", "wght"]);
    expect(r.file.bytes).toBe(inter);
  });

  it("unpacks WOFF and WOFF2 to the same tables", async () => {
    for (const packed of [await woff(inter), await compress(inter)]) {
      const r = await read(packed);
      if (!r.ok) throw new Error(JSON.stringify(r.problem));
      expect(r.file.family).toBe("Inter");
      const a = readTables(inter), b = readTables(r.file.bytes);
      expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
      // WOFF2 stores glyf in its own form, so glyf and loca come back laid out anew, drawing the same letters.
      for (const [tag, data] of a) if (!["head", "glyf", "loca"].includes(tag)) expect(b.get(tag), tag).toEqual(data);
      for (const c of "HRxo") expect(variableGlyph(r.file.bytes, c.codePointAt(0)!)!({ wght: 700 }), `${String.fromCharCode(...packed.subarray(0, 4))} ${c}`).toEqual(variableGlyph(inter, c.codePointAt(0)!)!({ wght: 700 }));
    }
  }, 60_000); // Brotli takes seconds to pack the test's WOFF2

  // A few kilobytes of zlib can stand for gigabytes of zeros: a WOFF file must not unpack past what it declares,
  // nor declare more than a font Fontbend works with; it says so at once, before unpacking gigabytes.
  let zeros = new Uint8Array();
  beforeAll(async () => {
    zeros = new Uint8Array(await new Response(new Blob([new Uint8Array(16 * 1024 * 1024)]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  });
  it("refuses a WOFF file that unpacks to more than it says or than a font needs", async () => {
    const bomb = (tables: number, declared: number) => {
      const out = new Uint8Array(44 + tables * 20 + zeros.length), v = view(out);
      out.set([0x77, 0x4f, 0x46, 0x46]);
      v.setUint32(4, 0x00010000);
      v.setUint16(12, tables);
      for (let i = 0; i < tables; i++) {
        const d = 44 + i * 20;
        out.set([0x7a, 0x7a, 0x7a, 0x61 + (i % 26)], d);
        v.setUint32(d + 4, 44 + tables * 20); v.setUint32(d + 8, zeros.length); v.setUint32(d + 12, declared);
      }
      out.set(zeros, 44 + tables * 20);
      return out;
    };
    expect(zeros.length).toBeLessThan(25_000);
    for (const file of [bomb(128, 16 * 1024 * 1024), bomb(1, 1000)]) {
      const r = await read(file);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.problem.kind).toBe("broken");
    }
  }, 4000);

  it("gives a font without an OS/2 table one, so it can be downloaded", async () => {
    const was = view(readTables(inter).get("OS/2")!), r = await read(without(inter, "OS/2"));
    if (!r.ok) throw new Error("not opened");
    const now = view(readTables(r.file.bytes).get("OS/2")!);
    for (const [at, off] of [[4, 0], [62, 0], [68, 0], [70, 0], [86, 20], [88, 20]] as const) expect(Math.abs(now.getInt16(at) - was.getInt16(at)), `at ${at}`).toBeLessThanOrEqual(at === 62 ? 0x80 : off);
  });

  it("says no to a character map that stands for more characters than there are", async () => {
    const cmap = new Uint8Array(12 + 16 + 12), w = view(cmap);
    w.setUint16(2, 1); w.setUint16(4, 3); w.setUint16(6, 10); w.setUint32(8, 12);
    w.setUint16(12, 12); w.setUint32(16, 28); w.setUint32(24, 1); w.setUint32(32, 0xffffffff); w.setUint32(36, 1);
    const r = await read(writeFont(inter, readTables(inter).set("cmap", cmap)));
    expect(r.ok).toBe(false);
  });

  it("reads the character map of an old font, a short list", async () => {
    const cmap = new Uint8Array(12 + 12), w = view(cmap);
    w.setUint16(2, 1); w.setUint16(4, 3); w.setUint16(6, 1); w.setUint32(8, 12);
    w.setUint16(12, 6); w.setUint16(14, 12); w.setUint16(18, 0x41); w.setUint16(20, 1); w.setUint16(22, 5);
    expect([...glyphMap(cmap)]).toEqual([[0x41, 5]]);
    expect((await read(writeFont(inter, readTables(inter).set("cmap", cmap)))).ok).toBe(true);
  });

  it("gives a WOFF back as a font file any program reads", async () => {
    const r = await read(await woff(inter));
    expect(r.ok && r.file.bytes).toEqual(writeFont(inter, readTables(inter)));
  });

  it("names what it can't open", async () => {
    const problem = async (bytes: Uint8Array) => { const r = await read(bytes); return r.ok ? "opened" : r.problem.kind; };
    expect(await problem(new Uint8Array(OPEN_MAX + 1))).toBe("too-big");
    expect(await problem(inter.slice(0, inter.length / 2))).toBe("broken");
    expect(await problem(new TextEncoder().encode("this is not a font, only some text"))).toBe("broken");
    expect(await problem(without(inter, "gvar"))).toBe("broken");
    const otto = without(inter, "glyf");
    otto.set([0x4f, 0x54, 0x54, 0x4f]);
    expect(await problem(otto)).toBe("broken");
    expect(await problem(writeFont(otto, readTables(otto).set("CFF2", Uint8Array.of(2, 0, 5, 0, 0))))).toBe("outlines");
    const damagedWoff = await woff(inter);
    expect(await problem(damagedWoff.slice(0, 2000))).toBe("broken");
  });

  it("tells OFL, OFL with a Reserved Font Name and other licenses apart", () => {
    const ofl = "This Font Software is licensed under the SIL Open Font License, Version 1.1. https://openfontlicense.org";
    expect(licenseOf("Copyright 2020 The Inter Project Authors", ofl)).toBe("ofl");
    expect(licenseOf("Copyright 2010 Firstname Lastname, with Reserved Font Name \"Sample\"", ofl)).toBe("reserved");
    expect(licenseOf("Copyright 2010 Example Foundry", "Licensed under the Apache License, Version 2.0")).toBe("unknown");
    expect(licenseOf("", "")).toBe("unknown");
    expect(licenseOf("Copyright 2026 The Fontbend Project Authors", "MIT No Attribution: anyone may use, change and sell this font. https://opensource.org/license/mit-0")).toBe("free");
  });

  it("keeps restrictions even if an example, question or line break looks like permission", () => {
    for (const text of [
      "Personal use only. All other uses, including commercial projects, are prohibited.",
      "Personal use only. Commercial use is allowed\nwith a paid license.",
      "Personal use only. Free for commercial use? No.",
      "Free for personal use. Commercial use is allowed\nwith a paid license.",
      "Free for personal use. Free for commercial use? No.",
    ]) expect(licenseOf("", text), text).toBe("personal");
    expect(licenseOf("", "Free for personal use. Also permitted for commercial use.")).toBe("unknown");
  });

  it("reads the last sentence of the license separately from its URL", async () => {
    const tables = readTables(inter);
    const info = { license: "Free for personal use. Commercial use is permitted", licenseUrl: "https://example.org/terms" };
    tables.set("name", writeNames(tables.get("name")!, { family: "Sample", style: "Regular", variable: true, info }));
    const result = await read(writeFont(inter, tables));
    expect(result.ok && result.file.license).toBe("unknown");
  });

  it("checks the license when commercial permission is in a separate sentence", () => {
    for (const text of ["Free for personal use. Free for commercial use.", "Free for personal use. Commercial use is also free.", "Commercial use is permitted. Free for personal use.", "Free for personal use, including commercial projects."])
      expect(licenseOf("", text), text).toBe("unknown");
    for (const text of ["Personal use only. Not free for commercial use.", "Free for personal use. Commercial use is not permitted.", "Personal use only. Contact us for commercial use.", "Personal use only. Commercial use is allowed with a paid license."])
      expect(licenseOf("", text), text).toBe("personal");
  });

  it("tells a font for personal use only, wherever its file says so", () => {
    for (const [copyright, license, description] of [["", "Free for personal use. For commercial use, contact the maker.", ""], ["Copyright 2015 A Studio. PERSONAL USE ONLY", "", ""], ["", "", "This demo font is for personal use only"], ["", "https://creativecommons.org/licenses/by-nc/4.0/", ""], ["", "Non-commercial", ""]] as const)
      expect(licenseOf(copyright, license, description), license + copyright + description).toBe("personal");
    for (const both of ["Free for personal and commercial use", "Free for personal use and commercial use", "For commercial or personal use", "Free for commercial and personal use only."]) expect(licenseOf("", both), both).toBe("unknown");
    expect(licenseOf("", "SIL Open Font License, Version 1.1", "Made for my personal projects")).toBe("ofl");
  });

  it("knows a font drawn in Fontbend from nothing, and only that, as the user's own", () => {
    const line = "Fontbend (fontbend.com).";
    expect(licenseOf(`Made with ${line}`, "")).toBe("own");
    expect(licenseOf(`Copyright 2026 A Studio\nMade with ${line}`, "")).toBe("own");
    expect(licenseOf(`Copyright 2010 Example Foundry\nModified with ${line}`, "")).toBe("unknown");
    expect(licenseOf(`Copyright 2010 Example Foundry\nCopyright 2026 A Studio\nMade with ${line}`, "")).toBe("unknown");
    expect(licenseOf(`Made with ${line}`, "All rights reserved")).toBe("unknown");
  });

  it("knows a bold italic for what it is", async () => {
    const styled = async (bits: number) => {
      const tables = readTables(inter), os2 = tables.get("OS/2")!.slice();
      view(os2).setUint16(62, bits);
      const r = await read(writeFont(inter, tables.set("OS/2", os2)));
      if (!r.ok) throw new Error();
      return openedFont(r.file, { sha256: "ab".repeat(32), fileName: "Sample.ttf", url: "blob:x", oflTemplate: "" }).local;
    };
    expect(await styled(0x21)).toMatchObject({ bold: true, italic: true });
    expect(await styled(0x40)).toMatchObject({ bold: false, italic: false });
  });

  it("becomes a font beside the catalog's, and its OFL.txt carries its own copyright", async () => {
    const r = await read(inter);
    if (!r.ok) throw new Error();
    const font = openedFont(r.file, { sha256: "ab".repeat(32), fileName: "Inter.ttf", url: "blob:x", oflTemplate: "catalog/inter/OFL.txt" });
    expect(font.id).toBe(`local-${"ab".repeat(8)}`);
    expect(font.category).toBeNull();
    expect(font.axes.map((a) => a.tag)).toEqual(["opsz", "wght", "wdth", "slnt", "SERF", "SOFT", "DOTP", "DOTG", "DOTZ", "DOTS", "YTUC", "YTLC", "YTAS", "YTDE"]);
    // A font file has no kind, so its Serifs only adds them.
    expect(font.axes.find((a) => a.tag === "SERF")!.min).toBe(0);
    expect(font.local).toEqual({ sha256: "ab".repeat(32), fileName: "Inter.ttf", license: "ofl", bold: false, italic: false });
    expect(font.trademark).toBe(r.file.trademark);
    const template = "Copyright 2014 Other Authors\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nPREAMBLE";
    expect(oflText("Copyright 2020 The Inter Project Authors", template)).toBe("Copyright 2020 The Inter Project Authors\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nPREAMBLE");
  });
});
