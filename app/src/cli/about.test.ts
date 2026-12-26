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
});
