import { describe, expect, it } from "vitest";
import catalog from "../catalog.json";
import { parseCatalog } from "./catalog";
import { setAxis, setMix, setTweak, startEditing } from "./editor";
import { linkText, openLink } from "./link";
import { readProject, withLocalFont, writeProject } from "./project";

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

  it("carry the user's own font file byte for byte", () => {
    const state = startEditing(fonts[0]!);
    const bytes = Uint8Array.from({ length: 70000 }, (_, i) => (i * 37) & 255);
    const p = readProject(writeProject(state, linkText(state), { fileName: "Mine.woff2", bytes }))!;
    expect(p.font!.fileName).toBe("Mine.woff2");
    expect(p.font!.bytes).toEqual(bytes);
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
