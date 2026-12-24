import { expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { glyphMap } from "./cmap";
import { catalogFiles } from "./fixtures";
import { glyphData, parseGlyph } from "./glyf";
import { loadInstancer } from "./harfbuzz";
import { readTables, view, writeFont } from "./sfnt";
import { canSharpen, sharpen } from "./sharpen";

const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const heights = (t: ReadonlyMap<string, Uint8Array>) => { const c = t.get("cvt ")!; return Array.from({ length: c.length / 2 }, (_, i) => view(c).getInt16(i * 2)); };
const glyph = (t: Map<string, Uint8Array>, c: string) => parseGlyph(glyphData(t, glyphMap(t.get("cmap")!).get(c.codePointAt(0)!)!)!)!;
const top = (t: Map<string, Uint8Array>, c: string) => Math.max(...glyph(t, c).points.map((p) => p.y));

it("gives letters instructions and leaves their drawing and widths alone", () => {
  for (const id of ["inter", "literata", "jetbrains-mono"]) {
    const plain = readTables(file(id)), sharp = readTables(writeFont(file(id), sharpen(plain)));
    for (const c of "HaegT2") {
      expect(glyph(sharp, c).points, `${id} ${c}`).toEqual(glyph(plain, c).points);
      const data = glyphData(sharp, glyphMap(sharp.get("cmap")!).get(c.codePointAt(0)!)!)!;
      expect(view(data).getUint16(10 + 2 * view(data).getInt16(0)), `${id} ${c}`).toBeGreaterThan(0);
    }
    expect(sharp.get("hmtx")).toEqual(plain.get("hmtx"));
    expect(sharp.get("gvar")).toEqual(plain.get("gvar"));
  }
});

it("clears the font's old instructions from letters it gives none", () => {
  const plain = readTables(file("inter")), sharp = sharpen(plain), gid = glyphMap(plain.get("cmap")!).get("é".codePointAt(0)!)!;
  const flagged = (t: Map<string, Uint8Array>) => { const d = glyphData(t, gid)!; return view(d).getInt16(0) < 0 && (view(d).getUint16(10) & 0x100) !== 0; };
  const old = new Map(plain), glyf = plain.get("glyf")!.slice(), at = glyphData(plain, gid)!.byteOffset - plain.get("glyf")!.byteOffset;
  view(glyf).setUint16(at + 10, view(glyf).getUint16(at + 10) | 0x100);
  old.set("glyf", glyf);
  expect([flagged(old), flagged(sharpen(old)), flagged(sharp)]).toEqual([true, false, false]);
});

it("takes the shared heights from the letters", () => {
  const plain = readTables(file("inter")), all = heights(sharpen(plain));
  for (const y of [0, top(plain, "x"), top(plain, "H")]) expect(all).toContain(y);
});

it("moves the heights with the sliders", async () => {
  const hb = await loadInstancer(await initWasm({})), plain = file("literata"), sharp = writeFont(plain, sharpen(readTables(plain)));
  for (const at of [{ wght: 200, opsz: 7 }, { wght: 900, opsz: 72 }]) {
    const one = readTables(hb.instance(sharp, at, {}, [..."HIEZTFxzvuwy"].map((c) => c.codePointAt(0)!))), all = heights(one);
    // Each height is one letter's, so it is that letter's at any weight too.
    for (const like of ["HIEZTF", "xzvuwy"]) expect(Math.min(...[...like].flatMap((c) => all.map((v) => Math.abs(v - top(one, c))))), `${like} at ${at.wght}`).toBeLessThanOrEqual(1);
  }
});

it("leaves a font with its own instructions as it is", () => {
  const own = new Map(readTables(file("inter"))).set("fpgm", new Uint8Array(4));
  expect(canSharpen(own)).toBe(false);
  expect(sharpen(own)).toBe(own);
});
