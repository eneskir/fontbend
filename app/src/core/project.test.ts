import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { withAbout, setAxis, setDrawing, setMix, setTweak, startEditing, withShapes } from "./editor";
import { linkText, openLink } from "./link";
import { readProject, withLocalFont, writeProject } from "./project";
import { drawnOutline, type Shape } from "./shapes";
import { versionOf } from "./versions";

const fonts = parseCatalog(catalog).fonts;

describe("project files", () => {
  it("keep the settings, name, sample, text and size, and open as the same font", () => {
    let state = startEditing(fonts.find((f) => f.id === "fraunces")!, "legibility");
    state = setTweak(setMix(setAxis(state, "wght", 700), "a", "inter", fonts), "R", { size: 110, width: 90, up: 0, left: 10, right: 0 });
    state = { ...state, name: "Shop Sign", text: "Çay Ocağı", size: 128 };
    const p = readProject(writeProject(state, linkText(state), null))!;
    expect(p).toMatchObject({ name: "Shop Sign", sample: "legibility", text: "Çay Ocağı", size: 128, font: null });
    const opened = openLink(fonts, p.link).state;
    expect(opened.font.id).toBe(state.font.id);
    expect(opened.settings).toEqual(state.settings);
  });

  it("keep the shapes of a drawn letter, so it can still be edited", () => {
    const shapes: Shape[] = [{ ink: "add", nodes: [{ x: 50, y: 0 }, { x: 170, y: 0 }, { x: 170, y: 700 }, { x: 50, y: 700 }] }];
    const state = setDrawing(startEditing(fonts[0]!), "l", { ...drawnOutline({ shapes, advance: 220 })!, shapes });
    const p = readProject(writeProject(state, linkText(state), null))!, opened = openLink(fonts, p.link).state;
    expect(opened.settings.drawings.l!.shapes).toBeUndefined();
    expect(withShapes(opened, p.shapes).settings).toEqual(state.settings);
    expect(withShapes(opened, p.shapes).font.id).toBe(state.font.id);
    // The font is made from the shapes, not taken from the one the link alone made first.
    expect(opened.font.mixed!.drawings.l!.shapes).toBeUndefined();
    expect(withShapes(opened, p.shapes).font.mixed!.drawings.l!.shapes).toEqual(shapes);
  });

  it("carry the user's own font file byte for byte", () => {
    const state = startEditing(fonts[0]!);
    const bytes = Uint8Array.from({ length: 70000 }, (_, i) => (i * 37) & 255);
    const p = readProject(writeProject(state, linkText(state), { fileName: "Mine.woff2", bytes }))!;
    expect(p.font!.fileName).toBe("Mine.woff2");
    expect(p.font!.bytes).toEqual(bytes);
  });

  it("carry the versions saved under a name", () => {
    const state = setAxis(startEditing(fonts[0]!), "wght", 700), before = setAxis(state, "wght", 300);
    const versions = [versionOf(state, "Heavy", 2000), versionOf(before, "Light", 1000)];
    expect(readProject(writeProject(state, linkText(state), null, versions))!.versions).toEqual(versions);
    expect(readProject(writeProject(state, linkText(state), null))!.versions).toEqual([]);
  });

  it("carry the family and the sliders of its download", () => {
    const state = startEditing(fonts[0]!), download = { family: { weights: true, italics: false }, sliders: ["wght"] }, text = writeProject(state, linkText(state), null, [], false, download);
    expect(readProject(text)!.download).toEqual(download);
    // One saved before says nothing of them.
    expect("download" in readProject(writeProject(state, linkText(state), null))!).toBe(false);
    expect("download" in readProject(JSON.stringify({ ...JSON.parse(text), download: { family: "all" } }))!).toBe(false);
  });

  it("carry who made the font and its license, and nothing malformed", () => {
    const state = startEditing(fonts[0]!), about = { designer: "Firstname Lastname", url: "https://example.com", version: "2.5", license: "OFL" } as const;
    const text = writeProject(withAbout(state, about), linkText(state), null), plain = writeProject(state, linkText(state), null);
    expect(readProject(text)!.about).toEqual(about);
    expect(JSON.parse(text).link).not.toContain("Firstname");
    // A project saved before says nothing, and a live link says that there is nothing.
    expect("about" in readProject(plain)!).toBe(false);
    expect(readProject(writeProject(state, linkText(state), null, [], true))!.about).toBeNull();
    const read = (said: unknown) => readProject(JSON.stringify({ ...JSON.parse(plain), about: said }))!.about;
    expect(read({ designer: "Two\nlines", url: "nowhere", version: "one", license: "OFL" })).toEqual({});
    expect(read({ designer: " Firstname ", version: 2, license: "MIT" })).toEqual({ designer: "Firstname" });
    expect(read("me")).toBeUndefined();
  });

  it("open after an editor put its mark before the text", () => {
    const state = startEditing(fonts[0]!), text = writeProject(state, linkText(state), null);
    expect(readProject(text)).not.toBeNull();
    expect(readProject(`\ufeff${text}`)).toEqual(readProject(text));
  });

  it("refuse anything else", () => {
    for (const bad of ["", "{}", "[1]", '{"fontbend":2,"link":"v=1"}', '{"fontbend":1,"link":"v=1","name":null,"sample":"nope","text":null,"size":null,"font":null}',
      '{"fontbend":1,"link":"v=1","name":null,"sample":"pangram","text":null,"size":3,"font":null}', '{"fontbend":1,"link":"v=1","name":null,"sample":"pangram","text":null,"size":null,"font":{"file":"a.ttf","base64":"%%"}}']) {
      expect(readProject(bad)).toBeNull();
    }
  });

  it("point a link at the reopened font file", () => {
    const sha = "a".repeat(64);
    expect(new URLSearchParams(withLocalFont(`v=1&f=local:${"b".repeat(64)}&wght=700`, sha)).get("f")).toBe(`local:${sha}`);
    expect(withLocalFont("v=1&f=inter", sha)).toBe("v=1&f=inter");
  });
});
