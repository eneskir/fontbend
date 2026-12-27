import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "../core/catalog";
import { catalogFiles } from "../core/fixtures";
import { loadInstancer } from "../core/harfbuzz";
import { glyphMap } from "../core/cmap";
import { KITS } from "../core/kit";
import { readTables, view } from "../core/sfnt";
import { loadShaper } from "../core/shaper";
import { check } from "./check";
import { engine } from "./engine";
import { drawnLetter, readSource } from "./source";

const shaper = loadShaper(initShaper), hb = initWasm({}).then(loadInstancer), file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
const app = engine({ fonts: parseCatalog(data).fonts, read: async () => { throw new Error("no file is asked for"); }, instancer: () => hb });
/** What the check says of an alphabet with these letters drawn into it, one line each. */
const said = async (rest: object, kinds?: string, em?: number) => {
  const s = readSource(JSON.stringify({ name: "Trial", alphabet: KITS.heavy, ...rest })), { bytes } = await app.make(await app.stateOf(s));
  if (em) view(readTables(bytes).get("head")!).setUint16(18, em);
  return check(bytes, await shaper, Object.fromEntries(Object.keys(s.letters).map((c) => [c, drawnLetter(s, c)!.shapes]))).filter((f) => !kinds || kinds.includes(f.kind)).map((f) => `${f.kind} ${f.of}: ${f.say}`);
};

describe("the check of a font", () => {
  it("has nothing to say of a ready alphabet", async () => {
    expect(await said({})).toEqual([]);
  });

  it("names a stroke of another thickness, a letter off the line and points that nothing needs", async () => {
    const { stem } = KITS.heavy, thin = Math.round(stem / 2), left = 250 - stem / 2, right = 250 + stem / 2;
    const [stroke, height, points, ...more] = await said({ letters: {
      I: { sides: [60, 60], shapes: [`0,0 0,700 ${thin},700 ${thin},0`] },
      L: { sides: [60, 30], shapes: [`0,0 0,688 ${stem},688 ${stem},120 400,120 400,0`] },
      T: { sides: [30, 30], shapes: [`0,700 100,700 200,700 300,700 500,700 500,580 ${right},580 ${right},300 ${right},200 ${right},0 ${left},0 ${left},580 0,580`] },
    } }, "stroke height points");
    expect(stroke).toMatch(new RegExp(`^stroke I: its thickest upright stroke is ${thin}, most others' [0-9]+$`));
    expect(height).toBe("height L: its flat top is at 688, short of the capitals' line at 700");
    expect(points).toBe("points T: 13 points draw it, 8 draw the same");
    expect(more).toEqual([]);
  });

  it("names figures that are hard to tell apart", async () => {
    const ring = "ring 100 0,-10/250,360 0,710/250,360 500,710/250,360 500,-10/250,360", bar = "100,300 100,400 400,400 400,300", letters = { 8: { sides: [40, 40], shapes: [ring, bar] } };
    const six = { sides: [40, 40], shapes: [ring, bar, "cut 390,450 390,560 510,560 510,450"] }, narrow = { sides: [40, 40], shapes: ["ring 100 0,-10/190,250 0,440/190,250 380,440/190,250 380,-10/190,250", "0,200 0,480 180,710 300,710 100,440 100,200"] };
    expect((await said({ letters: { ...letters, 6: six } }, "alike"))[0]).toMatch(/^alike 68: laid over each other they share 9[0-9]% of their ink, where good fonts stay under 8[59]%/);
    expect((await said({ letters: { ...letters, 6: narrow } }, "alike")).filter((f) => f.startsWith("alike 68"))).toEqual([]);
  });

  it("measures in thousandths of an em whatever a font's own em is", async () => {
    // Half as many units to the em: everything is twice as large.
    const letters = { I: { sides: [60, 60], shapes: ["0,0 0,700 60,700 60,0"] } }, [one, two] = [await said({ letters }, "stroke"), await said({ letters }, "stroke", 500)];
    expect(one[0]).toMatch(/^stroke I: its thickest upright stroke is 60,/);
    expect(two[0]).toMatch(/^stroke I: its thickest upright stroke is 120,/);
  });

  it("measures S across its spine, not at the end of its serif", async () => {
    // Its two ends hang down 40 thick and upright; the spine is as thick as the pen.
    const S = (pen: string) => ({ sides: [40, 40] as const, shapes: [`stroke ${pen} 390,560 (340,680 80,700) 80,520 (80,340 390,380) 390,190 (390,0 100,10) 40,150`, "360,480 360,690 400,690 400,480", "20,20 20,230 60,230 60,20"] });
    const { stem, bar } = KITS.plain, alphabet = KITS.plain;
    expect(await said({ alphabet, letters: { S: S(`${stem},${bar}`) } }, "stroke")).toEqual([]);
    expect(await said({ alphabet, letters: { S: S(`${Math.round(stem * 0.6)},${Math.round(bar * 0.6)}`) } }, "stroke")).toEqual([expect.stringMatching(/^stroke S: its thickest stroke is [5-9][0-9], most others'/)]);
    expect(await said({ alphabet, letters: { I: { sides: [60, 60], shapes: ["0,0 0,700 40,700 40,0"] } } }, "stroke")).toEqual([expect.stringMatching(/^stroke I: its thickest upright stroke is 40,/)]);
  });

  it("leaves alone what well-made letters do too: a wide dot, short runs between small round corners, a slope in steps", async () => {
    const { stem, bar } = KITS.plain;
    expect(await said({ alphabet: KITS.plain, letters: { j: { sides: [20, 50], shapes: [`stroke ${stem},${bar} outside 178,500 178,-200/120 0,-200`, `${178 - stem * 2},560 ${178 - stem * 2},760 178,760 178,560`] } } }, "stroke")).toEqual([]);
    expect(await said({ letters: { I: { sides: [40, 40], shapes: ["0,0/40 0,700/40 118,700/40 118,0/40"] } } }, "points")).toEqual([]);
    expect(await said({ letters: { x: { sides: [20, 20], shapes: ["0,0 0,140 70,140 70,210 140,210 140,280 70,280 70,350 0,350 0,490 140,490 140,350 280,350 280,490 420,490 420,350 350,350 350,280 280,280 280,210 350,210 350,140 420,140 420,0 280,0 280,140 140,140 140,0"] } } }, "stroke")).toEqual([]);
    // Pointed letters go as far past the line as round ones.
    expect(await said({ letters: { v: { sides: [8, 8], shapes: ["0,500 125,500 235,120 345,500 470,500 295,-12 175,-12"] } } }, "height")).toEqual([]);
    expect(await said({ letters: { v: { sides: [8, 8], shapes: ["0,500 125,500 235,120 345,500 470,500 295,-24 175,-24"] } } }, "height")).toHaveLength(1);
  });

  it("names a stem in two pieces and not one with a gap that was meant", async () => {
    const l = (from: number) => ({ letters: { l: { sides: [50, 50], shapes: ["0,0 0,350 118,350 118,0", `0,${from} 0,740 118,740 118,${from}`] } } });
    expect(await said(l(353), "gap")).toEqual(["gap l: two parts of it stand 3 apart at 50,353; let them overlap, or open the gap to 30 and more"]);
    expect(await said(l(390), "gap")).toEqual([]);
    expect(await said(l(340), "gap")).toEqual([]);
  });

  it("names a small step beside a curve too", async () => {
    const h = (x: number) => ({ letters: { r: { sides: [50, 20], shapes: ["0,0 0,500 118,500 118,0", `${x},500 (${x},640 300,640) 300,640 300,540 (200,540 0,540) 0,500`] } } });
    expect(await said(h(112), "step")).toEqual([expect.stringMatching(/^step r: /)]);
  });

  it("names the one foot whose serif hangs out unevenly", async () => {
    const foot = (l: number, r: number) => [`${60 - l},0 ${60 - l},60 60,60 60,640 ${60 - l},640 ${60 - l},700 ${178 + r},700 ${178 + r},640 178,640 178,60 ${178 + r},60 ${178 + r},0`], small = (l: number, r: number) => [`${60 - l},0 ${60 - l},60 60,60 60,500 178,500 178,60 ${178 + r},60 ${178 + r},0`];
    const letters = (l: number, r: number) => ({ I: { sides: [30, 30], shapes: foot(l, r) }, T: { sides: [30, 30], shapes: foot(50, 50) }, i: { sides: [30, 30], shapes: small(50, 50) }, l: { sides: [30, 30], shapes: small(50, 50) }, Y: { sides: [30, 30], shapes: foot(50, 50) } });
    expect(await said({ letters: letters(50, 62) }, "foot")).toEqual(["foot I: the serif at its foot hangs out 50 at the left and 62 at the right, most others as far on both sides"]);
    expect(await said({ letters: letters(50, 50) }, "foot")).toEqual([]);
  });

  it("names an asterisk that has run together", async () => {
    const star = (thick: number) => ({ letters: { "*": { sides: [30, 30], shapes: [`stroke ${thick} 150,400 150,700`, `stroke ${thick} 20,475 280,625`, `stroke ${thick} 20,625 280,475`] } } });
    expect(await said(star(50), "dark")).toEqual([]);
    expect(await said(star(160), "dark")).toEqual([expect.stringMatching(/^dark [*]: its arms have run together: ink fills ([89][0-9]|100)% of the space around it/)]);
  });

  it("names accents that run into the letter beside them", async () => {
    const wide = { letters: { ï: { advance: 250, shapes: ["70,0 70,500 180,500 180,0", "-40,580 -40,680 80,680 80,580", "170,580 170,680 290,680 290,580"] } } };
    expect((await said({ ...wide, evenPairs: false }, "pair")).filter((s) => s.includes("accents"))).toEqual([expect.stringMatching(/^pair .*ïï.*: the accents run into the letter beside them; .*ïï [+][0-9]+/)]);
    expect((await said({}, "pair")).filter((s) => s.includes("accents"))).toEqual([]);
  });

  it("asks for no pairs where every letter is as wide as the others", async () => {
    const all = (wide: number) => Object.fromEntries([..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].map((c) => [c, { advance: c === "n" ? wide : 700, shapes: ["100,0 100,500 600,500 600,0"] }]));
    const slanted = { V: { advance: 700, shapes: ["20,700 120,700 350,0 250,0", "680,700 580,700 250,0 350,0"] }, A: { advance: 700, shapes: ["20,0 120,0 350,700 250,700", "680,0 580,0 250,700 350,700"] } };
    expect(await said({ evenPairs: false, letters: { ...all(700), ...slanted } }, "pair")).toEqual([]);
    expect(await said({ evenPairs: false, letters: { ...all(720), ...slanted } }, "pair")).not.toEqual([]);
  });

  it("names a bar thicker than the others", async () => {
    const { stem, bar } = KITS.plain, four = (b: number) => ({ alphabet: KITS.plain, letters: { 4: { sides: [20, 20], shapes: [`stroke ${stem},${bar} 330,0 330,700`, `stroke ${stem},${bar} left ${stem / 2},180 330,700`, `0,150 0,${150 + b} 480,${150 + b} 480,150`] } } });
    expect(await said(four(bar * 1.6), "stroke")).toEqual([expect.stringMatching(new RegExp(`^stroke 4: its thickest level stroke is ${Math.round(bar * 1.6)}, most others' (${bar}|${bar + 1})$`))]);
    expect(await said(four(bar), "stroke")).toEqual([]);
    const w = (thin: number) => ({ letters: {
      V: { sides: [4, 4] as const, shapes: ["0,700 184,700 356,0 268,0", "626,700 462,700 272,0 356,0"] },
      W: { sides: [6, 6] as const, shapes: ["0,700 176,700 314,0 226,0", `506,700 ${506 - thin},700 244,0 314,0`, `442,700 ${442 + thin},700 722,0 640,0`, "940,700 776,700 648,0 722,0"] } } });
    expect((await said(w(66), "stroke")).filter((s) => s.startsWith("stroke W"))).toEqual([expect.stringMatching(/^stroke W: its thinnest stroke is 6[0-9], that of V 12[0-9], so it looks lighter/)]);
    expect((await said(w(120), "stroke")).filter((s) => s.includes("thinnest"))).toEqual([]);
    // The ends of c, s and S in square letters are as wide as they are tall, no bars.
    for (const alphabet of Object.values(KITS)) expect(await said({ alphabet }, "stroke")).toEqual([]);
  });

  it("names an arch that leans, and none that grows out of its stem as arch does", async () => {
    const letters = (arch: string, cup: string) => ({ n: { sides: [50, 45], shapes: ["0,0 0,500 118,500 118,0", arch] }, u: { sides: [45, 50], shapes: ["262,0 262,500 380,500 380,0", cup] } });
    const square = letters("stroke 118,98 outside 0,0 0,510 380,510/190 380,0", "stroke 118,98 outside 380,500 380,-10 0,-10/190 0,500"), even = letters("arch 118,98 0,0 380,510", "arch 118,98 380,500 0,-10");
    expect(await said({ letters: square }, "arch")).toEqual([expect.stringMatching(/^arch n: the space inside is highest at [123][0-9] %/), expect.stringMatching(/^arch u: the space inside is deepest at [123][0-9] %/)]);
    expect(await said({ letters: even }, "arch")).toEqual([]);
    // A notch at the stem is drawn on purpose.
    for (const alphabet of Object.values(KITS)) expect(await said({ alphabet }, "arch")).toEqual([]);
  });

  it("names a small step in an edge, and none where two shapes meet in one point or a letter has a serif", async () => {
    const five = (x: number) => ({ letters: { l: { sides: [50, 50], shapes: ["0,0 0,350 118,350 118,0", `0,350 0,720 ${x},720 ${x},350`] } } });
    expect(await said(five(125), "step")).toEqual([expect.stringMatching(/^step l: its edge has a small step at 1[0-9][0-9],350; /)]);
    expect(await said(five(118), "step")).toEqual([]);
    expect(await said(five(160), "step")).toEqual([]);
    for (const alphabet of Object.values(KITS)) expect(await said({ alphabet }, "step")).toEqual([]);
  });

  it("names the letters left as they were once most are drawn", async () => {
    const drawn = (chars: string) => ({ letters: Object.fromEntries([...chars].map((c) => [c, { sides: [50, 50], shapes: ["0,0 0,500 118,500 118,0"] }])) }), small = "abcdefghijklmnopqrstuvwxyz";
    expect(await said(drawn(`${small}${small.toUpperCase()}012345678`), "undrawn")).toEqual([expect.stringMatching(/^undrawn 9: /)]);
    expect(await said(drawn("abc"), "undrawn")).toEqual([]);
  });

  it("names a shape whose edge crosses itself, and not a stroke that goes over itself", async () => {
    const drawn = (shape: string) => said({ letters: { J: { sides: [40, 40], shapes: [shape] } } }, "crossed");
    // The last two corners the wrong way round.
    expect(await drawn("0,0 0,700 300,0 300,700")).toEqual(["crossed J: the edge of a shape crosses itself at 190,350; look at the points beside it"]);
    expect(await drawn("stroke 100,80 outside 300,150 300,0/140 0,0/140 0,500/140 300,500/140 300,200 40,200")).toEqual([]);
  });

  it("names a waist that bends too sharply, and not one that arrives on long handles", async () => {
    const b = (waist: string) => ({ letters: { B: { sides: [50, 30], shapes: [`246,0 50,0 50,700 234,700 (342,700 414,636) 414,518 ${waist} 436,160 (436,64 360,0)`, "cut 168,376 168,598 300,598/70,72 300,408/70", "cut 168,102 168,276 318,276/80 318,102/84,76"] } } });
    // As drawn it is 18; the font's own curves are as close to that as their pieces are long.
    expect(await said(b("(414,447 392,393) 370,386 (403,386 436,326) 436,236"), "waist")).toEqual([expect.stringMatching(/^waist B: beside the notch at 370,386 its curve bends with a radius of (1[6-9]|20) /)]);
    expect(await said(b("(414,450 380,386) 330,372 (390,362 436,310) 436,236"), "waist")).toEqual([]);
  });

  it("names a dot that reads as an accent, and not a level one", async () => {
    const i = (dot: string) => ({ alphabet: KITS.narrow, letters: { i: { advance: 200, shapes: ["40,0 40,500 158,500 158,0", dot] } } });
    expect((await said(i("40,560 40,680 158,716 158,596"), "dot")).length).toBe(1);
    expect(await said(i("40,580 40,700 158,700 158,580"), "dot")).toEqual([]);
  });

  it("names the pairs that stand out in one line, with what puts them right", async () => {
    const [pair, ...more] = await said({ pairs: { AV: 180, Ko: -190 } }, "pair");
    expect(pair).toMatch(/^pair [^:]*AV[^:]*: [0-9]+ pairs stand out; "pairs": [{].*"AV":-[0-9]+/);
    expect(pair).toMatch(/"Ko":[0-9]+.*; .*Ko.* touch$/);
    expect(more).toEqual([]);
  });

  it("names the characters a font lacks", async () => {
    const [first] = check(file("instrument-sans"), await shaper);
    expect(first).toMatchObject({ kind: "missing", of: expect.stringContaining("ĝ") });
  });

  it("has little to say of well-made fonts", async () => {
    for (const id of ["inter", "roboto-flex", "literata"]) expect(check(file(id), await shaper).length, id).toBeLessThanOrEqual(5);
  });

  it("names a letter of another height, one beside its room and an accent inside the letters", async () => {
    const box = (l: number, b: number, r: number, t: number) => `${l},${b} ${l},${t} ${r},${t} ${r},${b}`;
    expect(await said({ letters: { E: { advance: 400, shapes: [box(50, 0, 350, 600)] } } }, "height")).toEqual([expect.stringMatching(/^height E: its top is at 600, far from the capitals' line at 700/)]);
    expect(await said({ letters: { n: { advance: 500, shapes: [box(900, 0, 1100, 500)] } } }, "place")).toEqual([expect.stringContaining("place n: its ink goes from 900 to 1100")]);
    expect(await said({ letters: { 9: { advance: 500, shapes: ["@6 0,700 mirror flip"] } } }, "place")).toEqual([expect.stringMatching(/^place 9: it stands at 6[0-9]{2} to/)]);
    expect(await said({ letters: { 9: { advance: 500, shapes: ["@6 mirror flip"] } } }, "place")).toEqual([]);
    expect(await said({ letters: { "¨": { advance: 300, shapes: [box(20, 400, 120, 500), box(160, 400, 260, 500)] } } }, "accent")).toEqual([expect.stringContaining("accent ¨: it starts at 400")]);
    expect(await said({ letters: { "¨": { advance: 300, shapes: [box(20, 580, 120, 680), box(160, 580, 260, 680)] } } }, "accent")).toEqual([]);
  });

  it("names the one letter of another width in a font of one width", () => {
    const font = file("jetbrains-mono").slice(), t = readTables(font), g = glyphMap(t.get("cmap")!).get(0x6e)!;
    view(t.get("hmtx")!).setUint16(g * 4, 700);
    const odd = async (bytes: Uint8Array) => check(bytes, await shaper).filter((f) => f.kind === "width").map((f) => f.of);
    return Promise.all([odd(font), odd(file("jetbrains-mono")), odd(file("inter"))]).then((all) => expect(all).toEqual([["n"], [], []]));
  });
});
