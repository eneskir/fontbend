import { describe, expect, it } from "vitest";
import { setAxis } from "../core/editor";
import { readEffect } from "../core/effects";
import { paper, photo, WRITTEN } from "../core/handPaper.fixture";
import type { Gray } from "../core/handwriting";
import { lettersOf } from "../core/letters";
import { outlineOf } from "../core/shapes";
import { inkAt } from "../core/stem";
import { readOutline } from "../core/svg";
import { readTables } from "../core/sfnt";
import { axisRanges } from "../core/variation";
import { variantKey } from "../core/variants";
import { charsOf, pathIn } from "./engine";
import { folder } from "./folder.fixture";
import { engineOf, HELP, LOOKS } from "./run";
import { readSource } from "./source";

describe("the commands", () => {
  it("take a font from nothing to one a person has changed", async () => {
    const f = folder();
    await f.run("new", "harbor-line.json", "--like", "heavy");
    expect(JSON.parse(f.text("harbor-line.json"))).toMatchObject({ name: "Harbor Line", alphabet: { stem: 205 } });
    const l = JSON.parse(`{${(await f.run("letter", "harbor-line.json", "l")).say}}`);
    expect(l.l.shapes).toHaveLength(1);
    l.l.advance += 40;
    await f.put("harbor-line.json", JSON.stringify({ ...JSON.parse(f.text("harbor-line.json")), letters: l }));
    expect((await f.run("look", "harbor-line.json", "--letters", "la", "--text", "Harbor line", "-o", "a.png")).data).toMatchObject({ file: "a.png" });
    expect([...f.files.get("a.png")!.subarray(1, 4)]).toEqual([..."PNG"].map((c) => c.charCodeAt(0)));
    expect((await f.run("check", "harbor-line.json")).data).toEqual([]);
    await f.run("make", "harbor-line.json");
    expect(charsOf(f.files.get("harbor-line.ttf")!).size).toBeGreaterThan(300);
    expect((await f.run("take", "harbor-line.json", "harbor-line.fontbend")).say).toBe("nothing changed");
    await f.put("theirs.fontbend", f.text("harbor-line.fontbend").replace("Harbor Line", "Harbor"));
    expect((await f.run("take", "harbor-line.json", "theirs.fontbend")).say).toContain("Harbor");
    expect(JSON.parse(f.text("harbor-line.json")).name).toBe("Harbor");
  }, 60000);

  it("make a font of the letters drawn so far, with no boxes for the rest", async () => {
    const f = folder(), l = { advance: 260, shapes: ["60,0 60,700 200,700 200,0"] };
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: "none", letters: { H: l, I: l } }));
    await f.run("make", "a.json");
    const has = charsOf(f.files.get("a.ttf")!), is = (c: string) => has.has(c.codePointAt(0)!);
    expect([..."HI "].every(is)).toBe(true);
    expect([..."Aaz09."].filter(is)).toEqual([]);
  });

  it("make a font with a Weight slider, its letters as they were where it starts", async () => {
    const f = folder();
    await f.run("new", "a.json");
    await f.put("a.json", JSON.stringify({ ...JSON.parse(f.text("a.json")), letters: { l: { advance: 210, shapes: ["60,0 60,740 150,740 150,0"] } } }));
    await f.run("make", "a.json");
    const plain = f.files.get("a.ttf")!;
    await f.run("make", "a.json", "--weights");
    const sliding = f.files.get("a.ttf")!, wide = (w: number) => { const xs = lettersOf(sliding)("l", { wght: w })!.ink.flat().map((s) => s.x1); return Math.max(...xs) - Math.min(...xs); };
    expect(readTables(plain).has("fvar")).toBe(false);
    expect(axisRanges(readTables(sliding))).toEqual([{ tag: "wght", min: 100, def: 400, max: 900 }]);
    // The same shape, begun at another point: its room, its box and how much ink it has.
    const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;
    const shape = (font: Uint8Array, c: string) => { const { advance, ink } = lettersOf(font)(c, {})!, s = ink.flat(), xs = s.map((p) => p.x1), ys = s.map((p) => p.y1);
      return { room: [advance, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], area: s.reduce((n, p) => n + cross(p.x0, p.y0, p.x1, p.y1) / 2 + (p.cx === null || p.cy === null ? 0 : cross(p.cx - p.x0, p.cy - p.y0, p.x1 - p.x0, p.y1 - p.y0) / 3), 0) }; };
    for (const c of "lnaR") {
      const now = shape(sliding, c), was = shape(plain, c);
      expect(now.room, c).toEqual(was.room);
      expect(Math.abs(now.area / was.area - 1), c).toBeLessThan(0.005);
    }
    expect(wide(100)).toBeLessThan(40);
    expect(wide(900)).toBeGreaterThan(170);
  }, 60000);

  it("make the file the help shows, and draw it beside an earlier one", async () => {
    const f = folder(), example = HELP.slice(HELP.indexOf("{ \"name\""), HELP.indexOf("\n\nalphabet"));
    await f.put("a.json", example);
    await f.put("b.json", example.replace("0,0 380,top", "0,0 360,top/170"));
    expect((await f.run("check", "a.json")).data).toEqual([]);
    const plain = (await f.run("look", "a.json", "--letters", "né"), f.files.get("a.png")!);
    await f.run("look", "a.json", "--letters", "né", "--before", "b.json");
    expect(f.files.get("a.png")).not.toEqual(plain);
    expect(HELP.length).toBeLessThan(3072);
  }, 60000);

  it("mark the points of a letter with an accent made from a drawn one, and leave the alphabet out when asked", async () => {
    const f = folder(), points = () => { const b = f.files.get("c.png")!; let n = 0; for (let i = 0; i + 2 < b.length; i++) if (b[i] === 0 && b[i + 1] === 102 && b[i + 2] === 204) n++; return n; };
    await f.put("c.json", JSON.stringify({ name: "C", letters: { e: { sides: [40, 40], shapes: ["0,0 0,500 400,500 400,0"] } } }));
    const whole = (await f.run("look", "c.json", "--letters", "é", "--text", "e")).data as { height: number };
    expect(points()).toBeGreaterThan(4 * 16);
    const only = (await f.run("look", "c.json", "--letters", "é", "--text", "e", "--only")).data as { height: number };
    expect(only.height).toBeLessThan(whole.height);
    // One that comes from the alphabet has no points of its own.
    await f.run("look", "c.json", "--letters", "á");
    expect(points()).toBe(0);
  }, 60000);

  it("tell how good letters are drawn", async () => {
    const f = folder(), { say } = await f.run("help", "drawing");
    expect(say).toMatch(/^Drawing letters[.]/);
    expect(say.length).toBeLessThan(3072);
    expect((await f.run("help")).say).toContain("help drawing");
    const one = (await f.run("help", "look")).say;
    expect(one).toMatch(/^look <file>/);
    expect(one).toContain("the alphabet, your lines");
    expect(one).not.toContain("check <file>");
    expect((await f.run("help", "change")).say).toContain("The file:");
    // Every example of the settings' help is one the font takes.
    const settings = (await f.run("help", "settings")).say, examples = [...settings.matchAll(/(?:outline|inline|stencil|shadow|glitch)[.][0-9.a-z]+/g)].map((m) => m[0]);
    expect(examples.length).toBe(7);
    for (const fx of examples) expect(readEffect(fx), fx).not.toBeNull();
  });

  it("find open fonts by how they look, each of them there", async () => {
    const f = folder(), ids = async (word: string) => ((await f.run("fonts", word)).data as { id: string }[]).map((x) => x.id);
    for (const [words, listed] of Object.entries(LOOKS)) for (const word of words.split(" ")) expect(await ids(word), word).toEqual(expect.arrayContaining(listed.split(" ")));
    expect((await f.run("fonts", "zzz")).say).toContain("rounded");
  });

  it("find fonts that fit every word, and take -o for look alone", async () => {
    const f = folder(), ids = async (...words: string[]) => ((await f.run("fonts", ...words)).data as { id: string }[]).map((x) => x.id);
    const serif = await ids("serif"), rounded = await ids("rounded");
    expect(await ids("sans", "serif")).toEqual(await ids("sans"));
    expect(await ids("rounded", "serif")).toEqual(rounded.filter((id) => serif.includes(id)));
    await f.run("new", "o.json");
    await expect(f.run("make", "o.json", "-o", "x.ttf")).rejects.toThrow("-o names look's picture");
  });

  it("show a drawn letter as the font makes it once its Weight has moved, and say so", async () => {
    const f = folder(), R = { advance: 640, shapes: ["80,0 80,700 230,700 230,0"] }, file = (wght: number) => JSON.stringify({ name: "Own", font: "inter", axes: { wght }, letters: { R }, settings: "dw=52.850&sub=western" });
    await f.put("a.json", file(850));
    await f.put("b.json", file(400));
    expect((await f.run("look", "a.json", "--letters", "R", "--only")).say).not.toContain("another Weight");
    expect((await f.run("look", "b.json", "--letters", "R", "--only")).say).toContain("R: drawn at another Weight, shown as made at 400");
    expect(f.files.get("b.png")).not.toEqual(f.files.get("a.png"));
    const own = (await f.run("letter", "a.json", "R")).say;
    expect(own).toMatch(/The font's own: stem of H [0-9]+, of n [0-9]+, H stands [0-9]+, x [0-9]+, h [0-9]+$/);
    expect((await f.run("check", "a.json")).say).toMatch(/^missing .*"sub=western" in its settings leaves some out/m);
  }, 60000);

  it("list open fonts and start from one", async () => {
    const f = folder(), { data, say } = await f.run("fonts", "slab");
    expect(say).toMatch(/^[a-z-]+ {2}slab {2}wght/m);
    expect((data as { id: string }[]).length).toBeGreaterThan(3);
    await f.run("new", "mine.json", "--font", "inter");
    await f.run("make", "mine.json");
    expect(f.files.get("mine.ttf")!.length).toBeGreaterThan(50000);
    // The license of the open font goes with what is made of it.
    expect(f.text("mine-OFL.txt")).toMatch(/^Copyright .*Inter[^]*SIL OPEN FONT LICENSE/);
  }, 60000);

  it("say that the picture is an earlier one when a new one fails", async () => {
    const f = folder();
    await f.run("new", "a.json");
    await expect(f.run("look", "a.json", "--letters", "Ж")).rejects.toThrow(/Ж$/);
    await f.run("look", "a.json");
    await expect(f.run("look", "a.json", "--letters", "Ж")).rejects.toThrow("a.png still shows the font as it was");
  });

  it("say what is wrong and what to do", async () => {
    const f = folder();
    await f.run("new", "a.json");
    await expect(f.run("new", "a.json")).rejects.toThrow("a.json is there already");
    await expect(f.run("new", "b.json", "--like", "round")).rejects.toThrow("--like takes plain, narrow");
    await expect(f.run("new", "b.json", "--font", "helvetica")).rejects.toThrow("fontbend fonts lists them");
    await expect(f.run("draw", "a.json")).rejects.toThrow('there is no "draw"');
    await expect(f.run("look")).rejects.toThrow("look needs the font's file");
    await expect(f.run("look", "a.json", "--letters", "C:/Program Files/Git/+=")).rejects.toThrow("MSYS_NO_PATHCONV=1");
    await expect(f.run("look", "a.json", "--size", "9")).rejects.toThrow("there is no --size");
    await expect(f.run("look", "a.json", "--letters", "Ж")).rejects.toThrow("the font has no Ж");
    await expect(f.run("letter", "a.json", "Ж")).rejects.toThrow("the font has no Ж");
    await expect(f.run("check", "none.json")).rejects.toThrow("none.json can't be read");
  }, 60000);

  it("keep the font's own file and what a person saved in their project", async () => {
    const f = folder();
    for (const name of ["a.ttf", "a.fontbend", "a.png"]) await expect(f.run("new", name)).rejects.toThrow("ends in .json");
    await f.run("new", "a.json");
    await expect(f.run("look", "a.json", "-o", "a.json")).rejects.toThrow("ends in .png");
    await f.run("make", "a.json");
    expect((await f.run("make", "a.json")).data).not.toHaveProperty("kept");
    // The page writes a project without the line that says who made it.
    const { madeBy, ...saved } = JSON.parse(f.text("a.fontbend"));
    expect(madeBy).toBe("fontbend make");
    await f.put("a.fontbend", JSON.stringify({ ...saved, name: "Theirs" }));
    const { say } = await f.run("make", "a.json");
    expect(say).toContain("a-theirs.fontbend");
    expect(JSON.parse(f.text("a-theirs.fontbend")).name).toBe("Theirs");
    expect((await f.run("take", "a.json", "a-theirs.fontbend")).say).toContain("name: A -> Theirs");
  }, 60000);

  it("take every sign as a letter to ask for, and say what a font lacks or can't do", async () => {
    const f = folder();
    await f.run("new", "a.json");
    expect((await f.run("letter", "a.json", "-a")).data).toMatchObject({ "-": {}, a: {} });
    await expect(f.run("letter", "a.json", "")).rejects.toThrow("which letter?");
    await expect(f.run("look", "a.json", "--text", "漢 a")).rejects.toThrow("the font has no 漢");
    await expect(f.run("new", "b.json", "--like", "heavy", "--font", "inter")).rejects.toThrow("not from both");
    await expect(f.run("change", "a.json", '{"zz": null}')).rejects.toThrow('no "zz"');
    await expect(f.run("change", "a.json", '{"letters": {"R": null}}')).rejects.toThrow('letters: there is no "R"');
  }, 60000);

  it("keep the space through a change and tell the name programs show", async () => {
    const f = folder();
    await f.put("a.json", JSON.stringify({ name: "A", font: "inter", space: 300, letters: {} }));
    await f.run("change", "a.json", '{"name": "B"}');
    expect(JSON.parse(f.text("a.json"))).toMatchObject({ name: "B", space: 300 });
    expect((await f.run("make", "a.json")).say).toMatch(/listed in programs as "B wsp[0-9]+"/);
  }, 60000);
});

describe("photos of the handwriting sheet", () => {
  /** A grey PNG, as the folder's own inflate takes it: not packed. */
  const png = ({ width, height, data }: Gray) => {
    const rows = new Uint8Array((width + 1) * height), part = (type: string, body: Uint8Array) => { const out = new Uint8Array(body.length + 12); new DataView(out.buffer).setUint32(0, body.length); out.set([...type].map((c) => c.charCodeAt(0)), 4); out.set(body, 8); return out; };
    for (let y = 0; y < height; y++) rows.set(data.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
    const head = new Uint8Array(13), v = new DataView(head.buffer);
    v.setUint32(0, width); v.setUint32(4, height); head[8] = 8;
    const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", rows), part("IEND", new Uint8Array())], out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };
  const page = (n: number, written: typeof WRITTEN) => png(photo(paper(n, written, "pt"), 1000, 1400, [{ x: 80, y: 90 }, { x: 900, y: 80 }, { x: 920, y: 1290 }, { x: 100, y: 1300 }], n + 1));

  it("become a font of those letters, which take turns where they were written twice", async () => {
    const f = folder(), second = variantKey("l", 1);
    await f.around.write("1.png", page(0, { O: WRITTEN.O!, l: WRITTEN.l! }));
    await f.around.write("2.png", page(1, { [second]: WRITTEN.i! }));
    await f.around.write("3.jpg", new Uint8Array(30));
    const { say, data } = await f.run("hand", "my-hand.json", "1.png", "2.png", "3.jpg");
    expect(say).toContain("3 letters from 2 pages are in my-hand.json");
    expect(say).toContain("3.jpg: it is not a JPEG or PNG photo");
    expect((data as { letters: string[] }).letters.sort()).toEqual(["O", "l", second].sort());
    const file = JSON.parse(f.text("my-hand.json"));
    expect(file).toMatchObject({ name: "My Hand", alphabet: "none" });
    expect(file.settings).toContain("live=hand");
    await f.run("make", "my-hand.json");
    const font = f.files.get("my-hand.ttf")!;
    expect(charsOf(font).has(79)).toBe(true);
    expect(new TextDecoder("latin1").decode(readTables(font).get("GSUB")!)).toContain("calt");
  }, 60000);

  it("change only the letters they show in a font that is there, and say what is wrong with them", async () => {
    const f = folder();
    await f.run("new", "a.json");
    await f.around.write("1.png", page(0, { O: WRITTEN.O! }));
    await f.run("hand", "a.json", "1.png");
    expect(JSON.parse(f.text("a.json"))).toMatchObject({ alphabet: { stem: expect.any(Number) }, letters: { O: { shapes: expect.any(Array) } } });
    await f.around.write("desk.png", png({ width: 60, height: 60, data: new Uint8Array(3600).fill(200) }));
    await expect(f.run("hand", "a.json", "desk.png")).rejects.toThrow("desk.png: no sheet found");
    await expect(f.run("hand", "a.json")).rejects.toThrow("which photos");
  }, 60000);

  it("say how many letters came, one as one", async () => {
    const f = folder();
    await f.around.write("1.png", page(0, { O: WRITTEN.O! }));
    expect((await f.run("hand", "a.json", "1.png")).say).toMatch(/^1 letter from 1 page is in a[.]json\n/);
  }, 60000);

  const box = (l: number, r: number) => ({ advance: r + l, shapes: [`${l},0 ${l},700 ${r},700 ${r},0`, `cut ${l + 100},100 ${l + 100},600 ${r - 100},600 ${r - 100},100`] });
  it.each([
    ["an empty alphabet", { alphabet: "none", letters: { O: box(60, 660) } }],
    ["an alphabet made from numbers", { alphabet: {}, letters: {} }],
    ["an open font", { font: "inter", axes: { wght: 700 }, letters: {} }],
    ["an open font with a letter that stays as drawn", { font: "inter", axes: { wght: 700 }, letters: { O: box(60, 660) }, settings: "dw=4f.0" }],
  ])("leave a locked accented letter of %s as it was", async (_, start) => {
    const f = folder(), make = async () => { await f.run("make", "a.json"); return f.files.get("a.ttf")!; };
    // Its room and where its edges are at several heights, whatever point its outline begins at.
    const look = (font: Uint8Array, c: string) => { const { ink, advance } = lettersOf(font)(c, {})!, glyph = readOutline(outlineOf(ink), 1000)!; return [advance, ...[50, 200, 350, 500, 650, 760, 820].flatMap((y) => [y, ...inkAt(glyph, y + 0.5).flat()])]; };
    await f.around.write("1.png", page(0, { O: WRITTEN.O! }));
    await f.put("a.json", JSON.stringify({ name: "A", ...start, locked: ["Ó"] }));
    const before = await make(), { say } = await f.run("hand", "a.json", "1.png"), after = await make(), was = look(before, "Ó"), now = look(after, "Ó");
    expect(say).toContain("Ó: locked, so drawn as before");
    expect(now.length).toBe(was.length);
    // Drawn anew within a fraction of a unit, which comes to more across an edge that is nearly level.
    now.forEach((v, i) => expect(Math.abs(v - was[i]!)).toBeLessThan(3));
    expect(look(after, "O")).not.toEqual(look(before, "O"));
    expect(look(after, "Ô")).not.toEqual(look(before, "Ô"));
    // It goes on through the weights only where the letter it stood on did.
    if ("settings" in start) expect(new URLSearchParams(JSON.parse(f.text("a.json")).settings).get("dw")).toBe("4f.0,d3.0");
  }, 60000);

  it("leave the file as it was when a change can't be made, and take an option's value after a sign", async () => {
    const f = folder(), box = "60,0 60,740 150,740 150,0";
    await f.put("a.json", JSON.stringify({ name: "A", font: "jetbrains-mono" }));
    const was = f.text("a.json");
    await expect(f.run("change", "a.json", JSON.stringify({ space: 900 }))).rejects.toThrow("every letter of this font is");
    expect(f.text("a.json")).toBe(was);
    await expect(f.run("show", "a.json", "n")).rejects.toThrow("takes one file");
    await expect(f.run("look", "a.json", "--before", "a.json")).rejects.toThrow("--letters");
    await f.put("b.json", JSON.stringify({ name: "B", alphabet: {}, letters: { l: { advance: 210, shapes: [box] } } }));
    await f.run("make", "b.json", "--weights=true");
    expect(axisRanges(readTables(f.files.get("b.ttf")!)).map((a) => a.tag)).toEqual(["wght"]);
    await f.run("make", "b.json", "--weights=false");
    expect(readTables(f.files.get("b.ttf")!).has("fvar")).toBe(false);
  }, 60000);

  it("name the letters that stop before the ends of a Weight slider", async () => {
    const f = folder(), block = "0,0 0,700 400,700 400,0", slit = "cut 100,335 300,335 300,365 100,365";
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: { stem: 90 }, letters: { O: { advance: 420, shapes: [block, slit] } } }));
    expect((await f.run("make", "a.json", "--weights")).say).toMatch(/O: stopped before Black/);
    await f.put("b.json", JSON.stringify({ name: "B", alphabet: { stem: 90 }, letters: { l: { advance: 210, shapes: ["60,0 60,740 150,740 150,0"] } } }));
    expect((await f.run("make", "b.json", "--weights")).say).not.toContain("stopped");
  }, 60000);
});

describe("letters the person locked", () => {
  const box = { advance: 400, shapes: ["50,0 50,700 350,700 350,0"] }, read = (f: ReturnType<typeof folder>) => JSON.parse(f.text("a.json"));

  it("stay when another letter of a broken file is mended, and it says so when they can't be read", async () => {
    const f = folder();
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: "none", letters: { R: box, B: { advance: 400, shapes: ["nonsense"] } }, locked: ["R"] }));
    await f.run("change", "a.json", '{"letters": {"B": null}}');
    expect(read(f)).toMatchObject({ letters: { R: box }, locked: ["R"] });
    expect(read(f).letters.B).toBeUndefined();
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: "none", letters: { R: { advance: 400, shapes: ["nonsense"] } }, locked: ["R"] }));
    await expect(f.run("change", "a.json", '{"letters": {"R": null}}')).rejects.toThrow("R: locked, but the file can't be read");
  });

  it("keep their look when no one drew them and the letter they are made from changes", async () => {
    const f = folder();
    await f.run("new", "a.json");
    await f.put("a.json", JSON.stringify({ ...read(f), locked: ["á"] }));
    const was = (await f.run("letter", "a.json", "á")).data;
    expect((await f.run("change", "a.json", JSON.stringify({ letters: { a: box } }))).say).toContain("á: locked, so drawn as before");
    expect((await f.run("letter", "a.json", "á")).data).toEqual(was);
    await f.run("change", "a.json", '{"alphabet": {"stem": 130}}');
  });

  it("are not taken from another font, nor swapped for a letter that reads alike", async () => {
    const f = folder();
    await f.put("a.json", JSON.stringify({ name: "A", font: "inter", letters: {}, locked: ["R"] }));
    await expect(f.run("change", "a.json", '{"settings": "mix=fraunces.R"}')).rejects.toThrow("R: locked");
    await expect(f.run("change", "a.json", '{"font": "fraunces"}')).rejects.toThrow("R: locked");
    await f.run("change", "a.json", '{"settings": "mix=fraunces.g"}');
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: "none", letters: {}, locked: ["a", "b"] }));
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: "none", letters: { R: box }, locked: ["R"] }));
    await expect(f.run("change", "a.json", JSON.stringify({ letters: { R: [box, { ...box, advance: 900 }] } }))).rejects.toThrow(/locked|connected/);
    await f.put("a.json", JSON.stringify({ name: "A", alphabet: "none", letters: {}, locked: ["a", "b"] }));
    await expect(f.run("change", "a.json", '{"locked": ["a,b"]}')).rejects.toThrow("only the person locks");
  });
});

describe("what would be lost without a word", () => {
  it("is refused: a second change, a setting given twice, a note out of reach", async () => {
    const f = folder();
    await f.put("a.json", JSON.stringify({ name: "A", font: "inter", letters: {}, notes: { R: ["1,2 older"] } }));
    await expect(f.run("change", "a.json", "{}", "{}")).rejects.toThrow("one JSON");
    await expect(f.run("change", "a.json", '{"settings": "trk=10&trk=40"}')).rejects.toThrow("twice");
    await expect(f.run("change", "a.json", '{"axes": {"wght": 300}, "settings": "wght=850"}')).rejects.toThrow('"axes" too');
    await expect(f.run("change", "a.json", '{"notes": {"R": ["99999,0 far"]}}')).rejects.toThrow("notes: R");
    expect(JSON.parse(f.text("a.json")).notes).toEqual({ R: ["1,2 older"] });
  });
});

describe("drawing and project integrity", () => {
  const bar = { advance: 220, shapes: ["0,0 0,700 100,700 100,0"] };
  const wide = { advance: 220, shapes: ["0,0 0,700 160,700 160,0"] };
  const base = { name: "Trial", alphabet: "none", parts: { stem: bar.shapes }, letters: { I: bar } };
  const file = (rest: object = {}) => JSON.stringify({ ...base, ...rest });

  it.each(["@stem 2..2,0", "@stem 200,0 9..0%", "@stem 200,0 3..0deg", "M0 0 C0 50000 100 50000 100 0 L100 -20 L0 -20Z", "stroke 80 0,0 100,500 (200,400 200,100)"])("rejects %s before replacing the source", async (line) => {
    const f = folder();
    await f.put("a.json", file());
    await expect(f.run("change", "a.json", JSON.stringify({ letters: { I: { ...bar, shapes: line.startsWith("@") ? ["@stem", line] : [line] } } }))).rejects.toThrow("I");
    expect(f.text("a.json")).toBe(file());
  });

  it("keeps a locked accent drawn from a blank alphabet when its base changes", async () => {
    const f = folder();
    await f.put("a.json", file({ locked: ["Í"] }));
    await f.run("make", "a.json");
    const before = pathIn(f.files.get("a.ttf")!, "Í");
    expect(before).toBeTruthy();
    await f.run("change", "a.json", JSON.stringify({ letters: { I: wide } }));
    await f.run("make", "a.json");
    expect(pathIn(f.files.get("a.ttf")!, "Í")).toBe(before);
    expect(JSON.parse(f.text("a.json")).letters.I).toEqual(wide);
  });

  it("keeps the imported drawing even with spaces before a reference", async () => {
    const f = folder();
    await f.put("a.json", file({ letters: { I: wide, J: bar } }));
    await f.run("make", "a.json");
    await f.put("a.json", file({ letters: { I: bar, J: { ...bar, shapes: ["  @I"] } } }));
    await f.run("take", "a.json", "a.fontbend");
    expect(JSON.parse(f.text("a.json")).letters.J).toEqual(bar);
  });

  it("takes an offset reference after its side bearings bring it into range", async () => {
    const f = folder(), sides = [20, 20];
    await f.put("a.json", file({ letters: { I: wide, J: { sides, shapes: bar.shapes } } }));
    await f.run("make", "a.json");
    const expected = pathIn(f.files.get("a.ttf")!, "J");
    await f.put("a.json", file({ letters: { I: bar, J: { sides, shapes: ["  @I 4950,0"] } } }));
    await f.run("take", "a.json", "a.fontbend");
    await f.run("make", "a.json");
    expect(pathIn(f.files.get("a.ttf")!, "J")).toBe(expected);
  });

  it.each(["mix=inter.g", "add=greek.inter"])("takes a first borrowed source with %s", async (settings) => {
    const f = folder();
    await f.put("a.json", file({ settings }));
    await f.run("make", "a.json");
    await f.put("a.json", file());
    await f.run("take", "a.json", "a.fontbend");
    expect(JSON.parse(f.text("a.json")).settings).toBe(settings);
  });

  it("keeps the weight of a letter drawn in an alphabet made from numbers", async () => {
    const f = folder(), app = await engineOf(f.around), wideI = (font: Uint8Array) => { const xs = lettersOf(font)("I", {})!.ink.flat().map((s) => s.x1); return Math.max(...xs) - Math.min(...xs); };
    await f.put("a.json", file({ alphabet: {} }));
    const page = setAxis(await app.stateOf(readSource(f.text("a.json"))), "wght", 700), there = wideI((await app.make(page)).bytes);
    expect(there).toBeGreaterThan(150);
    await f.put("theirs.fontbend", await app.projectOf(page));
    await f.run("take", "a.json", "theirs.fontbend");
    expect(JSON.parse(f.text("a.json")).axes).toEqual({ wght: 700 });
    await f.run("make", "a.json");
    expect(wideI(f.files.get("a.ttf")!)).toBe(there);
    expect((await f.run("take", "a.json", "a.fontbend")).say).toBe("nothing changed");
  });

  it.each([["axes", { axes: { wght: 800 } }], ["settings", { settings: "wght=800" }], ["a figure drawn", { axes: { wght: 800 }, letters: { 1: { advance: 300, shapes: ["100,0 100,700 200,700 200,0"] } } }]])("makes an alphabet from numbers at the Weight asked for, without a letter drawn in it: %s", async (_how, more) => {
    const f = folder(), wide = (c: string) => { const xs = lettersOf(f.files.get("a.ttf")!)(c, {})!.ink[0]!.map((s) => s.x1); return Math.max(...xs) - Math.min(...xs); };
    const made = async (set: object) => { await f.put("a.json", file({ alphabet: { stem: 90 }, letters: {}, ...set })); await f.run("make", "a.json"); return wide("l"); };
    const plain = await made({});
    expect(await made(more)).toBeGreaterThan(plain * 1.4);
    expect(readTables(f.files.get("a.ttf")!).get("OS/2")!.slice(4, 6)).toEqual(new Uint8Array([800 >> 8, 800 & 255]));
    expect((await f.run("take", "a.json", "a.fontbend")).say).toBe("nothing changed");
  });

  it("takes a Weight the person put back out of an alphabet made from numbers", async () => {
    const f = folder(), app = await engineOf(f.around);
    await f.put("a.json", file({ alphabet: { stem: 90 }, letters: {} }));
    await f.put("theirs.fontbend", await app.projectOf(await app.stateOf(readSource(f.text("a.json")))));
    await f.put("a.json", file({ alphabet: { stem: 90 }, letters: {}, axes: { wght: 800 } }));
    await f.run("take", "a.json", "theirs.fontbend");
    expect(JSON.parse(f.text("a.json")).axes?.wght).toBeUndefined();
  });

  it.each(["dw=49.400.900", "dw=49.400,49.700", "dw=49.1001", "dw=49.400,", "dw=52.1001"])("refuses the drawing weights %s", async (settings) => {
    const f = folder(), was = file({ alphabet: undefined, font: "inter" });
    await f.put("a.json", was);
    await expect(f.run("change", "a.json", JSON.stringify({ settings }))).rejects.toThrow("dw");
    expect(f.text("a.json")).toBe(was);
  });

  it("lets a drawn letter go though the settings still name its weight", async () => {
    const f = folder();
    await f.put("a.json", file({ alphabet: undefined, font: "inter", settings: "dw=49.700" }));
    await f.run("change", "a.json", '{"letters": {"I": null}}');
    await f.run("make", "a.json");
    expect(f.files.has("a.ttf")).toBe(true);
  });

  it("counts duplicate notes on both sides of an import", async () => {
    const f = folder(), a = "1,2 first", b = "3,4 second";
    await f.put("a.json", file({ notes: { I: [a, b, b] } }));
    await f.run("make", "a.json");
    await f.put("a.json", file({ notes: { I: [a, a, b] } }));
    const { say } = await f.run("take", "a.json", "a.fontbend");
    expect(say).toContain("note taken back: I at 1,2 first");
    expect(say).toContain("note on I at 3,4 second");
    expect(JSON.parse(f.text("a.json")).notes.I).toEqual([a, b, b]);
  });
});
