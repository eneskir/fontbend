/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { glyphMap } from "./cmap";
import { catalogFiles, checksumOk, inter, places, shaper } from "./fixtures";
import { loadInstancer } from "./harfbuzz";
import { readTables } from "./sfnt";
import { subsetCodePoints } from "./subsets";
import { cutTo, unicodeRange, webParts } from "./webparts";

const hb = await loadInstancer(await initWasm({}));
const chars = (font: Uint8Array) => [...glyphMap(readTables(font).get("cmap")!).keys()];

describe("a font in parts for the web", () => {
  it("writes runs of characters the way CSS reads them", () => {
    expect(unicodeRange([0x20, 0x21, 0x22, 0x41, 0x11e, 0x11f])).toBe("U+20-22, U+41, U+11E-11F");
    expect(unicodeRange([])).toBe("");
  });

  it("puts every character of every catalog font in a part, and shares only accents", () => {
    for (const [name, font] of catalogFiles) {
      const all = chars(font), parts = webParts(all), seen = parts.flatMap((p) => p.codes);
      expect(new Set(seen), name).toEqual(new Set(all));
      expect(seen.filter((c, i) => seen.indexOf(c) !== i).every((c) => c >= 0x300 && c < 0x370), name).toBe(true);
      expect(parts[0]!.id, name).toBe("latin");
      const latin = String.fromCodePoint(...parts[0]!.codes);
      for (const c of "Ağ ışŞİé€₺“”…–") if (all.includes(c.codePointAt(0)!)) expect(latin, name).toContain(c);
    }
  });

  it("leaves a font of one script in one part", () => {
    expect(webParts([..."Hello, world"].map((c) => c.charCodeAt(0))).map((p) => p.id)).toEqual(["latin"]);
    for (const set of ["western-turkish", "western", "basic"] as const) expect(webParts(subsetCodePoints(set)!).map((p) => p.id), set).toEqual(["latin"]);
  });

  it("draws each part's text as the whole font does, at every slider value", async () => {
    const parts = webParts(chars(inter)), text: Record<string, string> = { latin: "AVATAR Tş. “fjord” 1/2", "latin-ext": "ŁóđŽ Ấằ", cyrillic: "Това́ри ГА", greek: "ΑΥΤΟ άλφα" };
    expect(parts.map((p) => p.id)).toEqual(["latin", "latin-ext", "greek", "cyrillic", "symbols"]);
    for (const { id, codes } of parts) {
      const part = cutTo(hb, inter, codes);
      expect(checksumOk(part)).toBe(true);
      expect(new Set(chars(part))).toEqual(new Set(codes));
      expect(part.length).toBeLessThan(inter.length * 0.75);
      const own = [...(text[id] ?? "")].filter((c) => codes.includes(c.codePointAt(0)!)).join("");
      for (const at of places(inter, 1)) {
        const spots = async (f: Uint8Array) => (await shaper(f, at))(own, "en").split(" ").map((g) => g.split("@")[1]);
        if (own) expect(await spots(part), id).toEqual(await spots(inter));
      }
    }
  }, 60000);
});
