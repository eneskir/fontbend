import { describe, expect, it } from "vitest";
import { changed, drawnLetter, keepLocked, marksOfSource, marksSaid, readSource, writeSource } from "./source";

const file = (rest: object) => JSON.stringify({ name: "Trial", ...rest });
const fails = (rest: object) => { try { readSource(file(rest)); } catch (e) { return (e as Error).message; } return ""; };
const STEM = "50,0 50,700 150,700 150,0";

describe("a font file", () => {
  it("is written as it reads, each shape on a line of its own", () => {
    const s = readSource(file({
      alphabet: { stem: 110 }, parts: { bowl: ["0,0 0,500 300,500/200 300,0/200"] },
      letters: { b: { advance: 480, shapes: [STEM, "@bowl 50,0"] }, l: { sides: [50, 50], shapes: STEM } }, pairs: { AV: -20 }, evenPairs: false, settings: "fx=stencil",
    }));
    const text = writeSource(s);
    expect(readSource(text)).toEqual(s);
    expect(writeSource(readSource(text))).toBe(text);
    expect(text.split("\n")).toContain(`      "${STEM}",`);
    expect(s.alphabet!.stem).toBe(110);
  });

  it("uses a part wherever a letter names it, moved, mirrored, flipped, scaled, turned or cut out", () => {
    const parts = { foot: "0,0 0,100 200,0" }, of = (shape: string) => drawnLetter(readSource(file({ parts, letters: { a: { advance: 500, shapes: [STEM, shape] } } })), "a")!.shapes[1]!;
    const at = (shape: string) => of(shape).nodes.map((p) => `${p.x},${p.y}`).join(" ");
    expect(at("@foot")).toBe("0,0 0,100 200,0");
    expect(at("@foot 30,-10")).toBe("30,-10 30,90 230,-10");
    expect(at("@foot mirror")).toBe("200,0 200,100 0,0");
    expect(at("@foot flip 0,600")).toBe("0,700 0,600 200,700");
    // Turned over where it stands, so the order of the words changes nothing.
    expect(at("@foot 30,-10 mirror")).toBe("230,-10 230,90 30,-10");
    expect(at("@foot mirror 30,-10")).toBe(at("@foot 30,-10 mirror"));
    // Smaller, larger or turned: its middle stays.
    expect(at("@foot 50%")).toBe("50,25 50,75 150,25");
    expect(at("@foot 100%,200%")).toBe("0,-50 0,150 200,-50");
    expect(at("@foot 90deg")).toBe("150,-50 50,-50 150,150");
    expect(of("cut @foot").ink).toBe("cut");
  });

  it("turns a letter over where its ink stands, however far a cut reaches past it", () => {
    const n = [STEM, "cut 90,-300 90,900 110,900 110,-300"], s = readSource(file({ letters: { n: { sides: [0, 0], shapes: n }, u: { sides: [0, 0], shapes: ["@n flip"] } } }));
    expect(drawnLetter(s, "u")!.shapes[0]!.nodes.map((p) => p.y)).toEqual([700, 0, 0, 700]);
  });

  it("mends a letter that can't be read", () => {
    const torn = file({ letters: { l: { advance: 200, shapes: [STEM] }, i: { advance: 200, shapes: ["0,0 9;9"] } } });
    expect(() => changed(torn, '{"letters": {"l": null}}')).toThrow('i: "9;9" is no corner');
    const { source, touched } = changed(torn, JSON.stringify({ letters: { i: { advance: 200, shapes: [STEM] } } }));
    expect(touched).toEqual(["i"]);
    expect(Object.keys(source.letters)).toEqual(["l", "i"]);
  });

  it("builds a letter on another, drawn in the file or the alphabet's own", () => {
    const s = readSource(file({ letters: { e: { advance: 500, shapes: [STEM] }, "é": { advance: 500, shapes: ["@e", "0,750 80,850 120,750"] }, "ó": { advance: 500, shapes: ["@o", "0,750 80,850 120,750"] } } }));
    expect(drawnLetter(s, "é")!.shapes.length).toBe(2);
    expect(drawnLetter(s, "ó")!.shapes.length).toBeGreaterThan(1);
  });

  it("gives room to the ink that is left, not to what is cut away", () => {
    const l = drawnLetter(readSource(file({ letters: { l: { sides: [70, 30], shapes: ["0,0 0,700 300,700 300,0", "cut 100,-10 100,710 310,710 310,-10"] } } })), "l")!;
    expect([l.shapes[0]!.nodes[0]!.x, l.advance]).toEqual([70, 200]);
  });

  it("gives a letter the room asked for at its sides", () => {
    const l = drawnLetter(readSource(file({ letters: { l: { sides: [70, 30], shapes: [STEM] } } })), "l")!;
    expect([l.shapes[0]!.nodes[0]!.x, l.advance]).toEqual([70, 200]);
  });

  it("says where a mistake is", () => {
    expect(fails({ letters: { B: { advance: 500, shapes: [STEM, "0,0 0;5 9,9"] } } })).toBe('B, shape 2: "0;5" is no corner: write x,y or x,y/radius');
    expect(fails({ letters: { B: { advance: 500, shapes: ["@bowl"] } } })).toBe('B: there is no part or letter "bowl"');
    // Every letter that can't be read is named, not only the first.
    expect(fails({ letters: { B: { advance: 9, shapes: ["@no1"] }, C: { advance: 9, shapes: ["0,0 mirror 9,9"] } } })).toMatch(/^B: .*no1.*\nC: "mirror" changes a part/);
    expect(fails({ letters: { B: { advance: 9, shapes: ["0,0/40 (0,10 5,20) 9,30 9,0"] } } })).toContain("as in /60,0");
    expect(fails({ parts: { a1: ["@b1"], b1: ["@a1"] }, letters: { B: { advance: 9, shapes: ["@a1"] } } })).toContain("is made of itself");
    expect(fails({ letters: { B: { shapes: [STEM] } } })).toContain('B: give its "advance"');
    expect(fails({ letters: { B: { advance: 9, width: 3, shapes: [STEM] } } })).toContain('"width" means nothing here');
    for (const room of [{ advance: "S-200" }, { sides: [-90, -90] }]) expect(() => drawnLetter(readSource(file({ sizes: { S: 90 }, letters: { B: { ...room, shapes: [STEM] } } })), "B")).toThrow(/^B: its width comes to -/);
    expect(fails({ alphabet: { stem: 9000 } })).toContain("alphabet: stem is 9000; it goes from");
    expect(fails({ alphabet: {}, font: "inter" })).toContain("not from both");
    expect(fails({ pairs: { AVA: -3 } })).toContain('pairs: "AVA"');
    expect(fails({ glyphs: {} })).toContain('"glyphs" means nothing here');
    expect(() => readSource("{ name: 1 }")).toThrow("not JSON");
  });

  it("says where a number is out of what a font holds, or means something else", () => {
    const read = (l: object, more: object = {}) => () => readSource(JSON.stringify({ name: "A", letters: { l }, ...more }));
    expect(read({ advance: 300, shapes: ["0,0 0,50000 90,50000 90,0"] })).toThrow("0,50000 is too far away");
    expect(read({ advance: 70000, shapes: ["0,0 0,500 90,500 90,0"] })).toThrow("the widest is 5000");
    expect(read({ advance: 90, shapes: ["0,h/2 90,h/2 90,0 0,0"] }, { sizes: { h: 500 } })).toThrow("h*.5");
    expect(read({ advance: 90, shapes: ["0,h/40 90,h/40 90,0 0,0"] }, { sizes: { h: 500 } })).not.toThrow();
    expect(read({ advance: 90, shapes: ["@constructor"] })).toThrow('no part or letter "constructor"');
    expect(read({ advance: 90, shapes: ["0,0 0,500 90,500 90,0"] }, { pairs: { AV: -900 } })).toThrow("from -300 to 300");
  });

  it("keeps a font's axes when its alphabet changes, and drops them with the font they were of", () => {
    const own = file({ alphabet: { stem: 90 }, axes: { SERF: 40 } }), taken = file({ font: "inter", axes: { wght: 300 } });
    expect(changed(own, '{"alphabet": {"stem": 120}}').source.axes).toEqual({ SERF: 40 });
    expect(changed(taken, '{"alphabet": {"stem": 120}}').source).not.toHaveProperty("axes");
    expect(changed(taken, '{"font": null, "alphabet": {"stem": 120}}').source).not.toHaveProperty("axes");
    expect(changed(taken, '{"alphabet": {"stem": 120}, "axes": {"SERF": 40}}').source.axes).toEqual({ SERF: 40 });
  });

  it("tells every mistake at once", () => {
    const said = fails({ letters: { a: { advance: 500, shapes: ["9;9 0,0 1,1"] }, b: { advance: 500, shapes: ["8;8 0,0 1,1"] } } });
    expect(said).toContain("9;9");
    expect(said).toContain("8;8");
  });
});

describe("letters the person locked", () => {
  const was = readSource(JSON.stringify({ name: "Harbor", sizes: { S: 90 }, letters: { l: { advance: 200, shapes: ["50,0 50,700 50+S,700 50+S,0"] }, i: { advance: 200, shapes: ["50,0 50,500 50+S,500 50+S,0"] } }, notes: { i: ["70,500 a dot"] }, locked: ["l"] }));

  it("stay as they were when a size they use changes", () => {
    const { source, kept } = keepLocked(was, { ...was, sizes: { S: 120 } });
    expect(kept).toEqual(["l"]);
    expect(drawnLetter(source, "l")).toEqual(drawnLetter(was, "l"));
    expect(drawnLetter(source, "i")).not.toEqual(drawnLetter(was, "i"));
  });

  it("are written and read again with the notes", () => {
    expect(readSource(writeSource(was))).toEqual(was);
    expect(() => readSource(JSON.stringify({ name: "Harbor", letters: {}, notes: { i: ["a dot"] } }))).toThrow("notes: write");
  });

  it("keeps a line drawn over a letter with its note, and says what it is", () => {
    const line = "460,283 (525,233 536,185) 569,115 722,47", notes = { R: [`722,47 [${line}] [0,0 10,10] like this`, `5,6 [${line}]`, "7,8 [sic] words"] }, source = readSource(JSON.stringify({ letters: {}, notes }));
    expect(marksOfSource(source).notes.R).toEqual([{ x: 722, y: 47, text: "like this", lines: [line, "0,0 10,10"] }, { x: 5, y: 6, text: "", lines: [line] }, { x: 7, y: 8, text: "[sic] words" }]);
    expect(source.notes).toEqual(notes);
    expect(marksSaid(source)).toContain("a line they drew");
    expect(marksSaid({ notes: { R: ["7,8 words"] } })).not.toContain("a line they drew");
    expect(() => readSource(JSON.stringify({ letters: {}, notes: { R: ["5,6"] } }))).toThrow("words or a line");
  });
});
