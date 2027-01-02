import { describe, expect, it } from "vitest";
import { LANGS } from "../i18n";
import data from "../catalog.json";
import { parseCatalog } from "./catalog";
import { firstLookDraws, LANG_SAMPLE, missingLetters, oneLine, SAMPLES, SAMPLE_IDS, typedLines } from "./samples";

describe("the opening sample", () => {
  it("is written in each interface language the fonts have letters of", () => {
    for (const { code } of LANGS) expect(SAMPLES[LANG_SAMPLE[code]].lang).toBe(["ja", "ko", "zh"].includes(code) ? "en" : code);
  });
});

describe("letters a font lacks for a sample", () => {
  // Printable ASCII and Latin-1: what a Latin font without Cyrillic holds, near enough.
  const latin = new Set(Array.from({ length: 0x24f - 0x20 }, (_, i) => i + 0x20).concat([0x2019, 0x201c, 0x201d, 0x2018, 0xab, 0xbb]));

  it("finds none in the English sample and only the Cyrillic ones in the Russian", () => {
    expect(missingLetters("pangram", latin)).toEqual([]);
    const ru = missingLetters("russian", latin);
    expect(ru).toContain("ж");
    expect(ru.every((c) => /[Ѐ-ӿ]/.test(c))).toBe(true);
  });

  it("counts no space as a letter", () => {
    const noSpace = new Set([...latin].filter((c) => c !== 0x20));
    expect(missingLetters("pangram", noSpace)).toEqual([]);
  });
});

describe("the user's own text on one line", () => {
  it("has a space where a line ends, so two prices do not run together", () => {
    expect(oneLine({ text: "1.111,10\n4.840,75\n", sample: "pangram" })).toBe("1.111,10 4.840,75");
    expect(oneLine({ text: null, sample: "pangram" })).toBe(SAMPLES.pangram.line);
    expect(typedLines({ text: "Ayşe \n\n ve Ali\n", sample: "pangram" })).toBe("Ayşe\nve Ali");
  });
});

describe("a font's first look", () => {
  const fonts = parseCatalog(data).fonts;
  const text = (id: keyof typeof SAMPLES) => SAMPLES[id].line + SAMPLES[id].paragraph;

  it("draws every sample but the Russian and Greek ones and code, in every catalog font", () => {
    for (const font of fonts) {
      for (const id of SAMPLE_IDS) expect(firstLookDraws(font, text(id)), `${font.id} ${id}`).toBe(id !== "russian" && id !== "greek" && id !== "code");
    }
  });

  it("does not draw text with a letter it lacks, and a font without a first look draws nothing", () => {
    const font = fonts[0]!;
    expect(firstLookDraws(font, "Sphinx of black quartz")).toBe(true);
    expect(firstLookDraws(font, "Sphinx of black quartz @")).toBe(false);
    const { firstLook: _, ...opened } = font;
    expect(firstLookDraws(opened, "Sphinx")).toBe(false);
  });
});
