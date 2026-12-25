import initShaper from "harfbuzzjs/dist/harfbuzz.wasm?init";
import initWasm from "harfbuzzjs/dist/harfbuzz-subset.wasm?init";
import { describe, expect, it } from "vitest";
import data from "../catalog.json";
import { parseCatalog } from "../core/catalog";
import { catalogFiles } from "../core/fixtures";
import { loadInstancer } from "../core/harfbuzz";
import { KITS } from "../core/kit";
import { loadShaper } from "../core/shaper";
import { check } from "./check";
import { engine } from "./engine";
import { drawnLetter, readSource } from "./source";

const shaper = loadShaper(initShaper), hb = initWasm({}).then(loadInstancer), file = (id: string) => catalogFiles.find(([name]) => name.startsWith(`${id}.`))![1];
const app = engine({ fonts: parseCatalog(data).fonts, read: async () => { throw new Error("no file is asked for"); }, instancer: () => hb });
/** What the check says of an alphabet with these letters drawn into it, one line each. */
const said = async (rest: object, kinds?: string) => {
  const s = readSource(JSON.stringify({ name: "Trial", alphabet: KITS.heavy, ...rest })), { bytes } = await app.make(await app.stateOf(s));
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
    expect(pair).toMatch(/^pair [^:]*AV[^:]*: [0-9]+ pairs stand out; .*AV -[0-9]+/);
    expect(pair).toMatch(/Ko [+][0-9]+ [(]they touch[)]/);
    expect(more).toEqual([]);
  });

  it("names the characters a font lacks", async () => {
    const [first] = check(file("instrument-sans"), await shaper);
    expect(first).toMatchObject({ kind: "missing", of: expect.stringContaining("ĝ") });
  });

  it("has little to say of well-made fonts", async () => {
    for (const id of ["inter", "roboto-flex", "literata"]) expect(check(file(id), await shaper).length, id).toBeLessThanOrEqual(5);
  });
});
