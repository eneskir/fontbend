/** The start screen's drawn words (scripts/build-start.py): one file for each interface language, with all six tasks in it. */
import { describe, expect, it } from "vitest";

const files = import.meta.glob<Record<string, { w: number; d: string; on?: string; frames?: string }>>("../start/*.json", { import: "default", eager: true });
const locales = Object.keys(import.meta.glob("../locales/*.json")).map((path) => path.split("/").at(-1)!).sort();

describe("the start screen's words", () => {
  it("are drawn for every interface language the fonts have letters of", () => {
    expect(Object.keys(files).map((path) => path.split("/").at(-1)!).sort()).toEqual(locales.filter((name) => !["ja.json", "ko.json", "zh.json"].includes(name)));
  });
  it("hold the six tasks, Draw with its points and Find with its frames", () => {
    for (const [path, words] of Object.entries(files)) {
      expect(Object.keys(words), path).toEqual(["change", "ask", "draw", "write", "find", "open"]);
      for (const word of Object.values(words)) expect(word.w > 500 && word.d.startsWith("M"), path).toBe(true);
      expect(words.draw!.on && words.find!.frames, path).toBeTruthy();
    }
  });
});
