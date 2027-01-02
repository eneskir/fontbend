import { describe, expect, it } from "vitest";
import { readNames } from "../core/names";
import { readTables } from "../core/sfnt";
import { folder } from "./folder.fixture";
import { readSource, writeSource } from "./source";

const L = { l: { advance: 200, shapes: ["50,0 50,700 150,700 150,0"] } };
const file = (about: unknown, rest: object = {}) => JSON.stringify({ name: "Trial", letters: L, about, ...rest });
const says = (font: Uint8Array) => Object.fromEntries(readNames(readTables(font).get("name")!).filter((r) => r.platform === 3).map((r) => [r.id, r.text]));

describe("who made a font", () => {
  it("is in the font, with its license beside it", async () => {
    const f = folder();
    await f.put("trial.json", file({ designer: "A. Designer", url: "https://example.com", version: "1.2", license: "OFL" }));
    const { data } = await f.run("make", "trial.json");
    expect((data as { files: string[] }).files).toContain("trial-OFL.txt");
    const names = says(f.files.get("trial.ttf")!);
    expect(names[0]).toMatch(/^Copyright \d{4} A[.] Designer\nMade with Fontbend/);
    expect([names[5], names[9], names[12]]).toEqual(["Version 1.2", "A. Designer", "https://example.com"]);
    expect(names[13]).toContain("SIL Open Font License, Version 1.1");
    expect(names[14]).toBe("https://openfontlicense.org");
    expect(f.text("trial-OFL.txt")).toMatch(/^Copyright \d{4} A[.] Designer [(]https:[/][/]example[.]com[)]\n\nThis Font Software is licensed/);
    expect(f.text("trial-OFL.txt")).toContain("PERMISSION & CONDITIONS");
  }, 60000);

  it("is left out where the file doesn't say it", async () => {
    const f = folder();
    await f.put("trial.json", JSON.stringify({ name: "Trial", letters: L }));
    await f.run("make", "trial.json");
    expect([...f.files.keys()].some((k) => k.endsWith("OFL.txt"))).toBe(false);
    const names = says(f.files.get("trial.ttf")!);
    expect([names[9], names[13]]).toEqual([undefined, undefined]);
  }, 60000);

  it("reads as it is written, and stays when a person's changes are taken in", async () => {
    const about = { designer: "A. Designer", license: "OFL" }, f = folder();
    expect(readSource(writeSource(readSource(file(about)))).about).toEqual(about);
    await f.put("trial.json", file(about));
    await f.run("make", "trial.json");
    await f.put("theirs.fontbend", f.text("trial.fontbend").replace('"Trial"', '"Trial Two"'));
    await f.run("take", "trial.json", "theirs.fontbend");
    expect(JSON.parse(f.text("trial.json"))).toMatchObject({ name: "Trial Two", about });
  }, 60000);

  it("says what is wrong with it", () => {
    const bad = (about: unknown, rest?: object) => { try { readSource(file(about, rest)); } catch (e) { return (e as Error).message; } return ""; };
    expect(bad("me")).toContain("about: write");
    expect(bad({ maker: "x" })).toContain('"maker" means nothing');
    expect(bad({ version: "one" })).toContain("version");
    expect(bad({ url: "example" })).toContain("url");
    expect(bad({ designer: "x", license: "MIT" })).toContain('only "OFL"');
    expect(bad({ license: "OFL" })).toContain('needs the "designer"');
    expect(bad({ designer: "x", license: "OFL" }, { font: "inter" })).toContain("keeps its license");
  });

  it("goes with the project, and comes back from it into a file that lacks it", async () => {
    const about = { designer: "Firstname Lastname", url: "https://example.com", version: "2.5", license: "OFL" }, f = folder();
    await f.put("trial.json", file(about));
    await f.run("make", "trial.json");
    await f.put("bare.json", JSON.stringify({ name: "Trial", letters: L }));
    expect((await f.run("take", "bare.json", "trial.fontbend")).say).toContain("designer: none -> Firstname Lastname");
    expect(JSON.parse(f.text("bare.json")).about).toEqual(about);
    // A project that says nothing of its maker takes nothing away.
    const { about: _, ...silent } = JSON.parse(f.text("trial.fontbend")) as Record<string, unknown>;
    await f.put("silent.fontbend", JSON.stringify(silent));
    expect((await f.run("take", "trial.json", "silent.fontbend")).say).toBe("nothing changed");
    await f.put("emptied.fontbend", JSON.stringify({ ...silent, about: {} }));
    await f.run("take", "trial.json", "emptied.fontbend");
    expect(JSON.parse(f.text("trial.json")).about).toBeUndefined();
  }, 60000);

  it("may put a font made from one of Fontbend's own under the OFL, as its maker's alone", async () => {
    const f = folder();
    await f.put("trial.json", file({ designer: "Firstname Lastname", license: "OFL" }, { font: "moonrind-sans", letters: {} }));
    await f.run("make", "trial.json");
    const names = says(f.files.get("trial.ttf")!);
    expect(names[0]).toMatch(/^Copyright \d{4} Firstname Lastname\nMade with Fontbend/);
    expect(names[13]).toContain("SIL Open Font License, Version 1.1");
    expect(f.text("trial-OFL.txt")).toMatch(/^Copyright \d{4} Firstname Lastname\n\nThis Font Software is licensed/);
    expect(f.files.has("trial-License.txt")).toBe(false);
  }, 60000);

  it.each([["an open font", { font: "inter", letters: {} }], ["Fontbend's own with open letters", { font: "moonrind-sans", letters: {}, settings: "mix=inter.g" }]])("leaves %s under the OFL, whatever its maker says", async (_, rest) => {
    const f = folder();
    await f.put("trial.json", file({ designer: "Firstname Lastname" }, rest));
    await f.run("make", "trial.json");
    expect(says(f.files.get("trial.ttf")!)[13]).toContain("SIL Open Font License");
    expect(f.text("trial-OFL.txt")).toContain("Inter Project Authors");
    expect(f.files.has("trial-License.txt")).toBe(false);
  }, 60000);

  it("gives no open font a license from a changed project", async () => {
    const f = folder();
    await f.put("trial.json", file({ designer: "Firstname Lastname" }, { font: "inter", letters: {} }));
    await f.run("make", "trial.json");
    await f.put("theirs.fontbend", f.text("trial.fontbend").replace('"designer": "Firstname Lastname"', '"designer": "Firstname Lastname", "license": "OFL"'));
    await f.run("take", "trial.json", "theirs.fontbend");
    expect(JSON.parse(f.text("trial.json")).about).toEqual({ designer: "Firstname Lastname" });
  }, 60000);
});

describe("license files on export", () => {
  it.each(["mix=inter.g", "add=greek.inter", "add=cyrillic.inter"])("keeps the credits for %s with the designer's OFL", async (settings) => {
    const f = folder();
    await f.put("trial.json", file({ designer: "Test Studio", license: "OFL" }, { alphabet: "none", settings }));
    await f.run("make", "trial.json");
    const text = f.text("trial-OFL.txt");
    expect(text).toContain("Test Studio");
    expect(text.match(/Inter Project Authors/g)).toHaveLength(1);
    expect(text.match(/PERMISSION & CONDITIONS/g)).toHaveLength(1);
  });

  it("keeps one current license and backs up each earlier kind without replacing a backup", async () => {
    const f = folder();
    for (const settings of ["", "mix=inter.g", "", "mix=inter.g"]) {
      await f.put("trial.json", file(undefined, { alphabet: "none", settings }));
      await f.run("make", "trial.json");
      expect(f.files.has("trial-OFL.txt")).toBe(!!settings);
      expect(f.files.has("trial-License.txt")).toBe(!settings);
    }
    expect(f.text("trial-License.txt.bak")).toContain("Fontbend claims no rights");
    expect(f.text("trial-License.txt.2.bak")).toBe(f.text("trial-License.txt.bak"));
    expect(f.text("trial-OFL.txt.bak")).toContain("Inter Project Authors");
  });

  it.each(["trial-OFL.txt", "trial-License.txt"])("leaves unrelated %s and the old font untouched", async (path) => {
    const f = folder();
    await f.put("trial.json", file(undefined, { alphabet: "none" }));
    await f.put(path, "Personal notes");
    await f.put("trial.ttf", "Previous font");
    await expect(f.run("make", "trial.json")).rejects.toThrow(path);
    expect(f.text(path)).toBe("Personal notes");
    expect(f.text("trial.ttf")).toBe("Previous font");
  });
});

it("backs up a different attribution even when the OFL body matches", async () => {
  const f = folder(), about = { designer: "Test Studio", license: "OFL" };
  await f.put("trial.json", file(about, { alphabet: "none" }));
  await f.run("make", "trial.json");
  const other = f.text("trial-OFL.txt").replace("Test Studio", "Other Studio");
  await f.put("trial-OFL.txt", other);
  await f.run("make", "trial.json");
  expect(f.text("trial-OFL.txt.bak")).toBe(other);
  expect(f.text("trial-OFL.txt")).toContain("Test Studio");
  await f.run("make", "trial.json");
  expect(f.files.has("trial-OFL.txt.2.bak")).toBe(false);
});
