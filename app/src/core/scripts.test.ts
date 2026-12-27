import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "./catalog";
import { codePoints, glyphMap } from "./cmap";
import { resetAxes, setScript, setTweak, startEditing } from "./editor";
import { catalogFiles, inter, only } from "./fixtures";
import { outline } from "./glyf";
import { linkText, openLink } from "./link";
import { creditsOf } from "./mixing";
import { readScripts, SCRIPT_IDS, scriptChars, scriptDonors, scriptOffers, SCRIPTS, scriptsText, writes, type Scripts } from "./scripts";
import { readTables } from "./sfnt";
import { droppedLetters, LANGUAGE_LETTERS } from "./subsets";
import { stepChange } from "./summary";
import { NO_TWEAK } from "./tweak";

const fonts = parseCatalog(data).fonts;
const font = (id: string) => fonts.find((f) => f.id === id)!;
const file = (id: string) => catalogFiles.find(([n]) => n.startsWith(`${id}.`))![1];
const chars = (id: string) => new Set(codePoints(readTables(file(id)).get("cmap")!));

describe("alphabets in a link", () => {
  it("writes them in one order and reads them back", () => {
    expect(scriptsText({ greek: "inter", cyrillic: "literata" })).toBe("cyrillic.literata,greek.inter");
    for (const s of [{}, { greek: "inter" }, { cyrillic: "roboto-flex", greek: "commissioner" }] as Scripts[]) expect(readScripts(scriptsText(s))).toEqual(s);
  });
  it("refuses what it does not write", () => {
    for (const bad of ["cyrillic", "cyrillic.", "latin.inter", "greek.inter,cyrillic.inter", "greek.inter,greek.inter", "greek.Inter!", "greek.inter,", "__proto__.inter"]) expect(readScripts(bad), bad).toBeNull();
  });
});

describe("the fonts an alphabet can come from", () => {
  it("are those that write it whole, for every catalog font without it", () => {
    for (const script of SCRIPT_IDS) for (const f of fonts) {
      const able = fonts.filter((d) => d.id !== f.id && writes(chars(d.id), script)).map((d) => d.id);
      expect(scriptDonors(f, script, fonts, false).map((d) => d.id).sort(), `${f.id} ${script}`).toEqual(able.sort());
    }
  });
  it("start with one of the same kind", () => {
    const first = (id: string, script: "cyrillic" | "greek") => scriptDonors(font(id), script, fonts, false)[0]!.id;
    expect(["fraunces", "montagu-slab", "newsreader", "bricolage-grotesque", "sono", "instrument-sans", "big-shoulders"].map((id) => first(id, "cyrillic"))).toEqual(["literata", "literata", "literata", "commissioner", "commissioner", "inter", "science-gothic"]);
    const mine = { ...font("fraunces"), id: "mine", category: null };
    expect(scriptDonors(mine, "greek", fonts, true)[0]!.id).toBe("literata");
    expect(scriptDonors(mine, "greek", fonts, false)[0]!.id).toBe("commissioner");
  });
  it("are offered for what a font lacks, and none to a font without letters to fit them to", () => {
    expect(scriptOffers(inter)).toMatchObject({ lacks: [], fits: true });
    expect(scriptOffers(file("fraunces"))).toEqual({ lacks: ["cyrillic", "greek"], serif: true, fits: true });
    expect(scriptOffers(file("instrument-sans"))).toEqual({ lacks: ["cyrillic", "greek"], serif: false, fits: true });
    expect(scriptOffers(only(inter, (c) => c >= 0x30 && c <= 0x39))).toMatchObject({ lacks: [], fits: false });
  });
});

describe("letters an alphabet shares with Latin", () => {
  it("are drawn alike in fonts that have both", () => {
    const box = (bytes: Uint8Array, c: string) => { const { points } = outline(readTables(bytes), glyphMap(readTables(bytes).get("cmap")!).get(c.codePointAt(0)!)!)!, xs = points.map((p) => p.x), ys = points.map((p) => p.y); return [Math.max(...xs) - Math.min(...xs), Math.min(...ys), Math.max(...ys)]; };
    for (const id of ["inter", "commissioner", "literata"]) {
      const bytes = file(id), map = glyphMap(readTables(bytes).get("cmap")!), off: string[] = [];
      for (const script of SCRIPT_IDS) for (const [c, latin] of Object.entries(SCRIPTS[script].latin)) {
        if (!map.has(c.codePointAt(0)!) || !map.has(latin.codePointAt(0)!)) continue;
        const a = box(bytes, c), b = box(bytes, latin);
        if (a.some((v, i) => Math.abs(v - b[i]!) > 0.06 * Math.max(...b))) off.push(c + latin);
      }
      expect(off, id).toEqual([]);
    }
  });
});

describe("an alphabet as a change to a font", () => {
  const added = (scripts: Scripts) => SCRIPT_IDS.reduce((s, id) => (scripts[id] ? setScript(s, id, scripts[id], fonts) : s), startEditing(font("fraunces")));
  it("comes back from a shared link, with the fonts it is from credited", () => {
    const s = added({ cyrillic: "literata", greek: "inter" }), { state, opened } = openLink(fonts, linkText(s));
    expect(linkText(s)).toContain("add=cyrillic.literata%2Cgreek.inter");
    expect(state.font).toBe(s.font);
    expect(opened).toEqual({ kind: "shared", changes: 2 });
    expect(creditsOf(s.font)).toEqual([font("literata").copyright, font("inter").copyright]);
    expect(creditsOf(setTweak(s, "b", { ...NO_TWEAK, size: 120 }).font)).toEqual(creditsOf(s.font));
    expect(stepChange(startEditing(font("fraunces")), s)).toBe("Cyrillic Literata, Greek Inter");
  });
  it("leaves out a font that does not write it, and says so", () => {
    const { state, opened } = openLink(fonts, "v=1&f=fraunces&add=cyrillic.fraunces%2Cgreek.nunito&sub=all&out=ttf");
    expect(opened).toEqual({ kind: "older", skipped: ["add:cyrillic.fraunces", "add:greek.nunito"] });
    expect(state.font.id).toBe("fraunces");
  });
  it("goes with a reset or when turned off", () => {
    const s = added({ cyrillic: "literata" });
    expect(resetAxes(s).font).toBe(font("fraunces"));
    expect(resetAxes(s).settings.scripts).toEqual({});
    expect(setScript(s, "cyrillic", null, fonts).font).toBe(font("fraunces"));
    expect(setScript(s, "cyrillic", "fraunces", fonts)).toBe(s);
  });
  it("is kept in every character set, with no warning about its letters", () => {
    const all = new Set([...chars("fraunces"), ...[...scriptChars({ greek: "inter" })].map((c) => c.codePointAt(0)!)]);
    expect(droppedLetters("western", "el", all)).toEqual(LANGUAGE_LETTERS.el!.letters);
    expect(droppedLetters("western", "el", all, scriptChars({ greek: "inter" }))).toEqual([]);
  });
});
