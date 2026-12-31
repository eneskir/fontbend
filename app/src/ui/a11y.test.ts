import { describe, expect, it } from "vitest";
import { gridStep } from "./dom";
import menu from "./menu.ts?raw";
import main from "../main.ts?raw";
import preview from "./preview.ts?raw";
import letterList from "./letterList.ts?raw";
import live from "./live.ts?raw";
import loupe from "./loupe.ts?raw";
import download from "./download.ts?raw";

describe("a grid's arrow keys", () => {
  it("move by the row's width and stop at the ends", () => {
    expect(gridStep("ArrowDown", 0, 32, 7)).toBe(7);
    expect(gridStep("ArrowUp", 7, 32, 7)).toBe(0);
    expect(gridStep("ArrowRight", 0, 32, 7)).toBe(1);
    expect(gridStep("ArrowLeft", 0, 32, 7)).toBe(0);
    expect(gridStep("ArrowDown", 30, 32, 7)).toBe(31);
    expect(gridStep("Tab", 3, 32, 7)).toBeNull();
  });
});

describe("keyboard and screen reader reach", () => {
  it("blocks the sidebar only behind the full-screen phone welcome", () => {
    expect(main).toContain("strip.inert = welcome.open() && phone.matches");
    expect(main).toContain('phone.addEventListener("change", syncStrip)');
  });

  it("listens for focus leaving either the menu or its trigger, even for a text-only popup", () => {
    expect(menu).toMatch(/(\w+) = h\("div", \{ class: "foot-item" \}, button, menu\);[\s\S]*\1\.addEventListener\("focusout"/);
  });

  it("puts the preview text in the Tab order", () => {
    expect(preview).toMatch(/main\.tabIndex\s*=\s*0/);
  });

  it("moves letter-grid arrows by the columns on show, not a fixed five", () => {
    expect(letterList).not.toMatch(/ArrowDown:\s*5/);
    expect(letterList).toMatch(/gridStep/);
  });

  it("keeps one Tab stop in the glyph grid and says when a character is copied", () => {
    expect(preview).toMatch(/glyph-note[\s\S]*role:\s*"status"/);
    expect(preview).toMatch(/glyphGrid[\s\S]*gridStep/);
  });

  it("keeps the AI note's status where a screen reader can hear the first update", () => {
    expect(live).toMatch(/heard/);
    expect(live).toMatch(/download\.copied/);
  });

  it("closes the magnifier on Escape", () => {
    expect(loupe).toMatch(/e\.key === "Escape"/);
    expect(loupe).toMatch(/setOpen\(false\)/);
  });

  it("puts the keyboard in the download dialog when it opens", () => {
    expect(download).toMatch(/tabs\[TABS\.indexOf\(tab\)\]!\.focus\(\)/);
  });
});
