import { describe, expect, it } from "vitest";
import { charsOf } from "./engine";
import { folder } from "./folder.fixture";
import { HELP } from "./run";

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

  it("tell how good letters are drawn", async () => {
    const f = folder(), { say } = await f.run("help", "drawing");
    expect(say).toMatch(/^Drawing letters[.]/);
    expect(say.length).toBeLessThan(3072);
    expect((await f.run("help")).say).toContain("help drawing");
  });

  it("list open fonts and start from one", async () => {
    const f = folder(), { data, say } = await f.run("fonts", "slab");
    expect(say).toMatch(/^[a-z-]+ {2}slab {2}wght/m);
    expect((data as { id: string }[]).length).toBeGreaterThan(3);
    await f.run("new", "mine.json", "--font", "inter");
    await f.run("make", "mine.json");
    expect(f.files.get("mine.ttf")!.length).toBeGreaterThan(50000);
  }, 60000);

  it("say what is wrong and what to do", async () => {
    const f = folder();
    await f.run("new", "a.json");
    await expect(f.run("new", "a.json")).rejects.toThrow("a.json is there already");
    await expect(f.run("new", "b.json", "--like", "round")).rejects.toThrow("--like takes plain, narrow");
    await expect(f.run("new", "b.json", "--font", "helvetica")).rejects.toThrow("fontbend fonts lists them");
    await expect(f.run("draw", "a.json")).rejects.toThrow('there is no "draw"');
    await expect(f.run("look")).rejects.toThrow("look needs the font's file");
    await expect(f.run("look", "a.json", "--size", "9")).rejects.toThrow("there is no --size");
    await expect(f.run("look", "a.json", "--letters", "Ж")).rejects.toThrow("the font has no Ж");
    await expect(f.run("letter", "a.json", "Ж")).rejects.toThrow("the font has no Ж");
    await expect(f.run("check", "none.json")).rejects.toThrow("none.json can't be read");
  }, 60000);
});
