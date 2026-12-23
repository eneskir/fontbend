import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { addScript } from "./addScript";
import { parseCatalog } from "./catalog";
import { glyphMap } from "./cmap";
import { catalogFiles, checksumOk, inter, places, shaper } from "./fixtures";
import { readGsub } from "./gsub";
import { SCRIPT_IDS, scriptDonors, scriptOffers, SCRIPTS, writes } from "./scripts";
import { readTables, view } from "./sfnt";
import { inkAt } from "./stem";
import { variableGlyph } from "./variation";

const fonts = parseCatalog(data).fonts;
const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const mapOf = (font: Uint8Array) => glyphMap(readTables(font).get("cmap")!);
const hosts = fonts.flatMap((f) => { const { lacks, serif } = scriptOffers(file(f.id)); return lacks.map((script) => [f.id, script, scriptDonors(f, script, fonts, serif)[0]!.id] as const); });

describe("an alphabet added to a font", () => {
  it.each(hosts)("%s gets %s from %s, as tall and as thick as its own letters at every slider end", (id, script, from) => {
    const font = file(id), made = addScript(font, script, file(from)), before = mapOf(font), map = mapOf(made);
    expect(writes(map, script)).toBe(true);
    expect(checksumOk(made)).toBe(true);
    for (const [c, gid] of before) if (gid !== map.get(c)) expect(String.fromCodePoint(c), "taken anew").toMatch(/[\p{Script=Greek}µΩ∆]/u);
    const [big, small] = script === "cyrillic" ? ["П", "п"] : ["Π", "ι"];
    const at = (c: string, where: Record<string, number>) => variableGlyph(made, c.codePointAt(0)!)!(where);
    const top = (c: string, where: Record<string, number>) => Math.max(...at(c, where).points.map((p) => p.y));
    for (const where of places(font, 2)) {
      const note = `${id} ${JSON.stringify(where)}`, tall = top("H", where), stem = (c: string) => { const [l, r] = inkAt(at(c, where), tall * 0.2)[0]!; return r - l; };
      expect(Math.abs(top(big, where) / tall - 1), `${note} height`).toBeLessThan(0.02);
      expect(top(small, where) / top("x", where), `${note} small height`).toBeGreaterThan(0.97);
      expect(Math.abs(stem(big) / stem("H") - 1), `${note} stem`).toBeLessThan(0.08);
    }
  }, 30000);

  it("draws a letter that looks as a Latin one does with that one", () => {
    const made = addScript(file("fraunces"), "cyrillic", file("literata")), map = mapOf(made), gid = (c: string) => map.get(c.codePointAt(0)!);
    for (const [c, latin] of Object.entries(SCRIPTS.cyrillic.latin)) if (gid(latin) !== undefined) expect(gid(c), c + latin).toBe(gid(latin));
  });

  it("keeps the cell of a font of one width", async () => {
    const made = addScript(file("sono"), "cyrillic", file("commissioner")), mono = { MONO: 1 }, shape = await shaper(made, mono);
    const step = (c: string) => Number(shape(c, "ru").split("@")[1]!.split(",")[0]);
    for (const c of "жшщыюЖШЩЫЮ") {
      expect(step(c), c).toBe(step("n"));
      const xs = variableGlyph(made, c.codePointAt(0)!)!(mono).points.map((p) => p.x);
      expect(Math.min(...xs), c).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs), c).toBeLessThanOrEqual(step("n"));
    }
  });

  it("is listed for systems and set by HarfBuzz with room of its own", async () => {
    const made = addScript(addScript(file("fraunces"), "cyrillic", file("literata")), "greek", file("literata")), tables = readTables(made), os2 = view(tables.get("OS/2")!);
    for (const script of SCRIPT_IDS) {
      expect((os2.getUint32(42) >>> SCRIPTS[script].block) & 1).toBe(1);
      expect((os2.getUint32(78) >>> SCRIPTS[script].page) & 1).toBe(1);
      for (const [tag, extension] of [["GSUB", undefined], ["GPOS", 9]] as const) expect(readGsub(tables.get(tag)!, extension).scripts.some((s) => s.tag === SCRIPTS[script].tag || s.tag === "DFLT"), `${tag} ${script}`).toBe(true);
    }
    const shape = await shaper(made);
    for (const [text, lang] of [["Живи Любовь", "ru"], ["Θάλασσα Ψυχή", "el"]] as const) expect(shape(text, lang)).not.toMatch(/(^| )0@/);
    expect(shape("ГА", "ru")).not.toBe(shape("ГА", "ru", ["-kern"]));
  });

  it("changes nothing where the donor lacks the letters and the font has their twins", () => {
    expect(addScript(inter, "cyrillic", file("fraunces"))).toBe(inter);
  });
});
