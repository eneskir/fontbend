import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { parseCatalog, type FontFile } from "../core/catalog";
import { catalogFiles } from "../core/fixtures";
import { setAxis, setDrawing, setKern, setOneWidth, startEditing, setKit, setPairing, setWordSpacing, type EditorState } from "../core/editor";
import { loadInstancer, type Instancer } from "../core/harfbuzz";
import { drawnOf, KITS } from "../core/kit";
import { lettersOf } from "../core/letters";
import { openedFont, readFontFile } from "../core/open";
import { readTables, view, writeFont } from "../core/sfnt";
import { drawnOutline } from "../core/shapes";
import { charsOf, engine, pathIn } from "./engine";
import { readSource, writeSource, type Source } from "./source";

let hb: Promise<Instancer> | null = null;
const instancer = () => hb ??= initWasm({}).then(loadInstancer);
const fonts = parseCatalog(data).fonts, read = async (file: FontFile) => catalogFiles.find(([name]) => file.path.endsWith(`/${name}`))![1];
const app = engine({ fonts, read, instancer });

const STEM = "50,0 50,700 150,700 150,0";
const source = (rest: object): Source => readSource(JSON.stringify({ name: "Trial", ...rest }));
const own = source({
  alphabet: KITS.narrow, parts: { bowl: ["0,0 0,500 300,500/200 300,0/200", "cut 90,90 90,410 210,410/110 210,90/110"] },
  letters: { b: { advance: 420, shapes: [STEM, "@bowl 60,0"] }, l: { sides: [50, 40], shapes: [STEM] }, d: { advance: 400, shapes: ["250,0 250,700 350,700 350,0", "0,0 0,500/200 260,500 260,0"] } },
  pairs: { AV: -20 },
});
/** What someone does on the page with the font open, saved there and taken back into the file. */
const back = async (s: Source, edit: (state: EditorState) => EditorState) => app.take(s, await app.projectOf(edit(await app.stateOf(s))));

describe("a font file made into a font", () => {
  it("has the letters it draws and the alphabet's others, named after it", async () => {
    const { bytes, stem } = await app.make(await app.stateOf(own));
    expect(stem).toContain("Trial");
    expect([..."AbldğŞ7"].every((c) => pathIn(bytes, c))).toBe(true);
    expect(pathIn(bytes, "l")).toBe("M50 700L150 700L150 0L50 0L50 700Z");
    expect(charsOf(bytes).size).toBeGreaterThan(100);
  });

  it("stands in columns once every letter and figure is drawn to one width", async () => {
    const letters = Object.fromEntries([..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].map((c) => [c, { advance: 600, shapes: ["200,0 200,500 400,500 400,0"] }]));
    const flags = async (s: Source) => { const { bytes } = await app.make(await app.stateOf(s)), t = readTables(bytes); return { fixed: view(t.get("post")!).getUint32(12), panose: t.get("OS/2")![35], pairs: t.has("GPOS"), all: lettersOf(bytes) }; };
    const even = await flags(source({ alphabet: KITS.plain, letters, space: 600 }));
    expect([even.fixed, even.panose, even.pairs]).toEqual([1, 9, false]);
    for (const c of ["a", " ", "!", "%", "…", "½", "Å", "Æ"]) expect(even.all(c, {})!.advance, c).toBe(600);
    const uneven = await flags(source({ alphabet: KITS.plain, letters: { ...letters, m: { advance: 800, shapes: ["200,0 200,500 600,500 600,0"] } } }));
    expect([uneven.fixed, uneven.pairs]).toEqual([0, true]);
    const { bytes } = await app.make(await app.stateOf(source({ alphabet: KITS.plain, letters, space: 600 })), undefined, true), at = lettersOf(bytes), tables = readTables(bytes);
    expect([view(tables.get("post")!).getUint32(12), tables.has("GPOS")]).toEqual([1, false]);
    for (const wght of [100, 400, 900]) for (const c of ["a", " ", "!", "%", "…", "½", "Å", "Æ"]) expect(at(c, { wght })!.advance, `${c} ${wght}`).toBe(600);
    // Where it starts it draws the same signs, begun at another point.
    const points = (font: Uint8Array) => [...new Set(pathIn(font, "%").match(/-?[0-9]+ -?[0-9]+/g))].sort();
    expect(points(bytes)).toEqual(points((await app.make(await app.stateOf(source({ alphabet: KITS.plain, letters, space: 600 })))).bytes));
  });

  it("is the same font once it went through a project and back", async () => {
    const state = await app.stateOf(own), again = await app.openProject(await app.projectOf(state));
    expect((await app.make(again)).bytes).toEqual((await app.make(state)).bytes);
  });

  it("starts from an open font too, at the settings it gives", async () => {
    const s = source({ font: "fraunces", axes: { wght: 700 }, letters: { l: { advance: 200, shapes: [STEM] } } });
    const heavy = await app.make(await app.stateOf(s)), plain = await app.make(await app.stateOf(source({ font: "fraunces" })));
    // Fraunces is drawn on 2000 units, the file on 1000.
    expect(pathIn(heavy.bytes, "l")).toBe("M100 1400L300 1400L300 0L100 0L100 1400Z");
    expect(pathIn(heavy.bytes, "o")).not.toBe(pathIn(plain.bytes, "o"));
    await expect(app.stateOf(source({ font: "frauncs" }))).rejects.toThrow('there is no "frauncs"');
    await expect(app.stateOf(source({ font: "fraunces", axes: { XXXX: 1 } }))).rejects.toThrow("Fraunces has no XXXX; it has");
  });
});

describe("a letter to draw on from", () => {
  it("is as the file writes it, else the alphabet's or the font's own", async () => {
    expect(await app.letter(own, "b")).toBe(own.letters.b);
    expect((await app.letter(own, "n"))!.shapes.length).toBeGreaterThan(0);
    expect((await app.letter(source({ font: "fraunces" }), "g"))!.shapes.length).toBeGreaterThan(1);
    expect(await app.letter(own, "漢")).toBeNull();
  });
});

describe("what a person changed on the page", () => {
  it("is nothing where they changed nothing", async () => {
    const { changes, source: s } = await back(own, (x) => x);
    expect(changes).toEqual([]);
    expect(writeSource(s)).toBe(writeSource(own));
  });

  it("comes back told in words, and leaves every line they did not touch", async () => {
    const { changes, source: s } = await back(own, (x) => {
      const l = drawnOf(x.settings.drawings["d"]!)!, moved = { ...l, shapes: [l.shapes[0]!, { ...l.shapes[1]!, nodes: l.shapes[1]!.nodes.map((p, i) => (i ? p : { ...p, y: p.y - 12 })) }] };
      return { ...setPairing(setKern(setKit(setDrawing(x, "d", { ...drawnOutline(moved)!, shapes: moved.shapes }), { ...KITS.narrow, stem: KITS.narrow.stem + 8 }), "To", -30), { even: false }), name: "Theirs" };
    });
    expect(changes).toEqual(["name: Trial -> Theirs", `alphabet stem: ${KITS.narrow.stem} -> ${KITS.narrow.stem + 8}`, "d: 1 point moved", "pair To: none -> -30", "evenPairs: true -> false"]);
    expect(s.letters.d!.shapes[0]).toBe(own.letters.d!.shapes[0]);
    expect(s.letters.d!.shapes[1]).not.toBe(own.letters.d!.shapes[1]);
    expect(s.letters.b).toBe(own.letters.b);
    expect(s.pairs).toEqual({ AV: -20, To: -30 });
    // The file now is what they saw.
    expect((await back(s, (x) => x)).changes).toEqual([]);
  });

  it("keeps a letter's room at its sides, and takes a slider and a letter they drew or dropped", async () => {
    const wide = await back(own, (x) => { const l = drawnOf(x.settings.drawings["l"]!)!; return setDrawing(x, "l", { ...drawnOutline({ ...l, advance: l.advance + 15 })!, shapes: l.shapes }); });
    expect(wide.source.letters.l).toEqual({ sides: [50, 55], shapes: [STEM] });
    expect(wide.changes).toEqual(["l: advance 190 -> 205"]);
    const gone = await back(own, (x) => setDrawing(x, "b", null));
    expect(gone.source.letters.b).toBeUndefined();
    const open = await back(source({ font: "fraunces" }), (x) => setAxis(x, "wght", 650));
    expect(open).toMatchObject({ changes: ["slider wght: none -> 650"], source: { axes: { wght: 650 } } });
    expect((await back(open.source, (x) => x)).changes).toEqual([]);
  });

  it("keeps a shared part shared until they change that part", async () => {
    const edit = (at: number) => (x: EditorState) => {
      const l = drawnOf(x.settings.drawings["b"]!)!, shapes = l.shapes.map((s, i) => (i === at ? { ...s, nodes: s.nodes.map((p, k) => (k ? p : { ...p, y: p.y - 12 })) } : s));
      return setDrawing(x, "b", { ...drawnOutline({ ...l, shapes })!, shapes });
    };
    const stem = await back(own, edit(0)), bowl = await back(own, edit(1));
    expect(stem).toMatchObject({ changes: ["b: 1 point moved"], source: { letters: { b: { shapes: [expect.not.stringContaining("@"), "@bowl 60,0"] } } } });
    expect(bowl.changes).toEqual(["b: 1 point moved; @bowl is its own drawing here now, other letters keep the shared one"]);
    expect(bowl.source.letters.b!.shapes.length).toBe(3);
    expect(bowl.source.letters.b!.shapes[0]).toBe(STEM);
    expect(bowl.source.parts).toEqual(own.parts);
    for (const { source: s } of [stem, bowl]) expect((await back(s, (x) => x)).changes).toEqual([]);
    // One they add stands after the letter's own lines.
    const more = await back(own, (x) => { const l = drawnOf(x.settings.drawings["b"]!)!, shapes = [...l.shapes, l.shapes[0]!]; return setDrawing(x, "b", { ...drawnOutline({ ...l, shapes })!, shapes }); });
    expect(more.source.letters.b!.shapes.slice(0, 2)).toEqual(own.letters.b!.shapes);
    expect(more.source.letters.b!.shapes.length).toBe(3);
  });

  it("has the space as wide as the file says in a font made narrower or half one width too", async () => {
    for (const [font, axes] of [["inter", { wght: 650, wdth: 85, slnt: -6 }], ["recursive", { MONO: 0.5 }]] as const) {
      const { bytes } = await app.make(await app.stateOf(source({ font, axes, space: 380 })));
      const wide = lettersOf(bytes)(" ", {})!.advance;
      expect(Math.abs(wide - 380)).toBeLessThanOrEqual(1);
    }
  });

  it("has the space between words as wide as the file says, and theirs once they changed it", async () => {
    const s = source({ alphabet: KITS.narrow, sizes: { x: 480 }, space: "x*.5" }), state = await app.stateOf(s), width = async (of: EditorState) => lettersOf((await app.make(of)).bytes)(" ", {})!.advance;
    expect(await width(state)).toBe(240);
    expect((await back(s, (x) => x)).changes).toEqual([]);
    const { changes, source: theirs } = await back(s, (x) => setWordSpacing(x, x.settings.wordSpacing + 25));
    expect([changes, theirs.space]).toEqual([["space: 240 -> 265"], 265]);
    expect(await width(await app.stateOf(theirs))).toBe(265);
    await expect(app.stateOf(source({ alphabet: KITS.narrow, space: 2000 }))).rejects.toThrow(/^space: it is 2000; in this font it goes from [0-9]+ to [0-9]+$/);
  });

  it("says where a stroke or a size by name became plain points, and keeps the words of all they left alone", async () => {
    const s = source({ alphabet: KITS.narrow, sizes: { S: 90, B: 78 }, letters: { o: { sides: ["S-50", 40], shapes: ["ring S,B 0,0 0,500 300,500 300,0", "S,0 S,20 200,20"] } } });
    const edit = (at: number) => (x: EditorState) => { const l = drawnOf(x.settings.drawings["o"]!)!, shapes = l.shapes.map((d, i) => (i === at ? { ...d, nodes: d.nodes.map((p, k) => (k === 1 ? { ...p, y: p.y - 6 } : p)) } : d)); return setDrawing(x, "o", { ...drawnOutline({ ...l, shapes })!, shapes }); };
    const ring = await back(s, edit(1)), foot = await back(s, edit(2));
    expect(ring.changes).toEqual([expect.stringMatching(/^o: 1 point moved; 1 line with strokes or sizes by name /)]);
    expect(ring.source.letters.o!.shapes.at(-1)).toBe("S,0 S,20 200,20");
    expect(foot.source.letters.o).toMatchObject({ sides: ["S-50", 40], shapes: ["ring S,B 0,0 0,500 300,500 300,0", expect.not.stringContaining("S")] });
  });

  it("is not taken from another font of theirs drawn from the same start, but is from a font renamed", async () => {
    const square = ["0,0 0,300 300,300 300,0"], letters = Object.fromEntries([..."bld"].map((c) => [c, { advance: 400, shapes: square }]));
    const other = await app.projectOf(await app.stateOf(source({ name: "Other", alphabet: KITS.heavy, letters })));
    await expect(app.take(own, other)).rejects.toThrow(/^the project is "Other" and shares 0 of the 3 letters of "Trial"/);
    expect((await back(own, (x) => ({ ...x, name: "Other" }))).source.name).toBe("Other");
  });

  it("goes as far as the page's sliders, and is made from there", async () => {
    const far = await back(source({ font: "fraunces" }), (x) => setAxis(x, "wght", 1100));
    expect(far.source.axes).toEqual({ wght: 1100 });
    expect((await app.stateOf(far.source)).settings.axes.wght).toBe(1100);
    await expect(app.stateOf(source({ font: "fraunces", axes: { wght: 5000 } }))).rejects.toThrow(/goes from 100 to 900, stretched from -?[0-9]+ to [0-9]+$/);
  });

  it("is not taken from a project of another font", async () => {
    const other = await app.projectOf(await app.stateOf(source({ font: "fraunces" })));
    await expect(app.take(own, other)).rejects.toThrow("another font");
    await expect(app.take(own, "{}")).rejects.toThrow("not a project");
  });

  it("keeps a letter made of another one as it stands when they change that one", async () => {
    const box = "0,0 0,500 200,500 200,0", s = source({ alphabet: KITS.narrow, letters: { o: { sides: [40, 40], shapes: [box] }, q: { sides: [30, 50], shapes: ["@o", "150,-200 150,0 200,0 200,-200"] }, p: { advance: 300, shapes: ["@l", "cut @o 20,20"] } } });
    const mine = await app.stateOf(s), look = (from: Source, c: string) => app.stateOf(from).then((state) => state.settings.drawings[c]!.d);
    const wide = (x: number) => drawnOutline({ shapes: [{ ink: "add", nodes: [{ x: 40, y: 0 }, { x: 40, y: 500 }, { x, y: 500 }, { x, y: 0 }] }], advance: x + 40 })!;
    const { source: next, changes } = await back(s, (state) => setDrawing(state, "o", { ...wide(400), shapes: [{ ink: "add", nodes: [{ x: 40, y: 0 }, { x: 40, y: 500 }, { x: 400, y: 500 }, { x: 400, y: 0 }] }] }));
    expect(await look(next, "o")).not.toBe(await look(s, "o"));
    for (const c of ["q", "p"]) expect(await look(next, c), c).toBe(mine.settings.drawings[c]!.d);
    expect(next.letters.p!.shapes[0]).toBe("@l");
    expect(changes.filter((line) => /^[qp]: written out/.test(line))).toHaveLength(2);
    // With their o gone, q still has the one it was drawn with.
    const gone = (await back(s, (state) => setDrawing(state, "o", null))).source;
    expect(await look(gone, "q")).toBe(mine.settings.drawings.q!.d);
  });

  it("sets the accents of an open font over a letter drawn in it, and the user's own accent over all", async () => {
    const box = "0,0 0,500 500,500 500,0", id = "inter", bytes = async (rest: object) => (await app.make(await app.stateOf(source({ font: id, ...rest })))).bytes;
    const plain = lettersOf(await bytes({ letters: {} })), e = lettersOf(await bytes({ letters: { e: { advance: 640, shapes: [box] } } })), sign = lettersOf(await bytes({ letters: { "´": { advance: 300, shapes: ["100,600 100,650 200,650 200,600"] } } }));
    expect(e("é", {})!.advance).toBeCloseTo(640, 0);
    expect(e("á", {})).toEqual(plain("á", {}));
    const top = (l: ReturnType<typeof plain>) => l!.ink.map((ring) => Math.max(...ring.map((s) => s.y0))).sort((a, b) => b - a)[0]!;
    expect(top(sign("á", {}))).toBeCloseTo(650, 0);
    expect(top(sign("Á", {}))).toBeGreaterThan(780);
    expect(sign("à", {})).toEqual(plain("à", {}));
  }, 60000);

  it("keeps pairs off accented letters where they turned that off, also after the AI's next change", async () => {
    const { source: made, changes } = await back(own, (s) => setPairing(s, { accents: false }));
    expect(changes).toEqual(["pairs hold for accented letters: true -> false"]);
    const next = await app.stateOf(readSource(writeSource({ ...made, pairs: { ...made.pairs, To: -10 } })));
    expect(next.settings.pairing.accents).toBe(false);
    expect((await back(made, (s) => setPairing(s, { accents: true }))).source.settings).toBeUndefined();
  });

  it("joins with a font of their own that has changes, and tells its mono slider from one width for all", async () => {
    const inter = catalogFiles.find(([n]) => n.startsWith("inter."))![1], tables = readTables(inter), fvar = tables.get("fvar")!.slice();
    fvar.set(new TextEncoder().encode("mono"), view(fvar).getUint16(4));
    const bytes = writeFont(inter, new Map(tables).set("fvar", fvar)), opened = await readFontFile(bytes, async (b) => b);
    if (!opened.ok) throw new Error("not read");
    const font = openedFont(opened.file, { sha256: "1".repeat(64), fileName: "Own.ttf", url: "", oflTemplate: "" }), theirs = engine({ fonts, read, instancer, own: [{ font, bytes }] });
    const set = setOneWidth(setAxis(startEditing(font), "mono", 20), true), made = await theirs.sourceOf(await theirs.projectOf(set, false)), again = await theirs.stateOf(readSource(writeSource(made)));
    expect([again.settings.axes, again.settings.oneWidth]).toEqual([{ mono: 20 }, true]);
  });
});
