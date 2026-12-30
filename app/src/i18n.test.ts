import { afterEach, describe, expect, it } from "vitest";
import { fold, LANGS, listText, MESSAGES, num, pickLang, t, tn, useLang, withUnit } from "./i18n";

const placeholders = (text: string) => new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

afterEach(() => useLang("en"));

describe("interface languages", () => {
  it("has every English key in every language, and no other", () => {
    const keys = Object.keys(MESSAGES.en).sort();
    for (const { code } of LANGS) expect(Object.keys(MESSAGES[code]).sort(), code).toEqual(keys);
  });

  it("fills only values the English text has, and leaves no text empty", () => {
    for (const { code } of LANGS) {
      for (const [key, text] of Object.entries(MESSAGES[code])) {
        expect(text.trim(), `${code} ${key}`).not.toBe("");
        for (const p of placeholders(text)) expect(placeholders(MESSAGES.en[key]!), `${code} ${key} {${p}}`).toContain(p);
      }
    }
  });

  it("keeps a range of letters whole where a line ends", () => {
    // A line may end after a hyphen that a letter follows ("A-" then "Z"); a word joiner after the hyphen forbids it.
    for (const { code } of LANGS) {
      for (const [key, text] of Object.entries(MESSAGES[code])) expect(text, `${code} ${key}`).not.toMatch(/\p{Lu}-\p{Lu}/u);
      for (const key of ["preview.breaksBelowOther", "preview.breaksAboveOther"] as const) expect(MESSAGES[code][key], `${code} ${key}`).toContain("A-\u2060Z");
    }
  });

  it("explains nothing at length", () => {
    // The screen shows what a control does; a text names it, warns or says what went wrong, in one short line.
    const long = Object.entries(MESSAGES.en).filter(([, text]) => text.length > 90);
    expect(long).toEqual([]);
  });

  it("gives every counted text both forms", () => {
    const bases = Object.keys(MESSAGES.en).filter((k) => k.endsWith(".one")).map((k) => k.slice(0, -4));
    for (const b of bases) expect(MESSAGES.en, b).toHaveProperty(`${b}.other`);
  });

  it("picks the saved language, else the browser's first known one, else English", () => {
    expect(pickLang("tr", ["en-US"])).toBe("tr");
    expect(pickLang(null, ["de-DE", "tr-TR", "en"])).toBe("de");
    expect(pickLang(null, ["pt-BR", "en"])).toBe("pt");
    expect(pickLang(null, ["zh-CN", "ru"])).toBe("zh");
    expect(pickLang("xx", ["TR"])).toBe("tr");
    expect(pickLang(null, ["vi", "ar", "hi"])).toBe("en");
    expect(pickLang(null, [])).toBe("en");
  });

  it("fills values and writes numbers, counts, units and lists as each language does", () => {
    expect(t("fonts.showAll", { n: 20 })).toBe("Show all 20");
    expect(tn("share.changes", 1, { family: "Inter" })).toBe("Inter with 1 change.");
    expect(tn("share.changes", 3, { family: "Inter" })).toBe("Inter with 3 changes.");
    expect([num(1.5), withUnit("75", "%"), withUnit("+5", "%"), withUnit("12", "°")]).toEqual(["1.5", "75%", "+5%", "12°"]);
    expect(listText(["Grade", "Wonky", "Flare"])).toBe("Grade, Wonky, and Flare");
    useLang("tr");
    expect(t("fonts.showAll", { n: 20 })).toBe("20 fontun hepsini göster");
    expect([num(1.5), withUnit("75", "%"), withUnit("+5", "%"), withUnit("-3", "%"), withUnit("12", "°")]).toEqual(["1,5", "%75", "+%5", "-%3", "12°"]);
    // Megabytes keep their one decimal (ui/preview.ts).
    expect([num(2, 1, 1), num(1.25, 1, 1)]).toEqual(["2,0", "1,3"]);
    expect(listText(["Derece", "Oynaklık"])).toBe("Derece ve Oynaklık");
    useLang("fr");
    expect([withUnit("75", "%"), withUnit("12", "°")]).toEqual(["75\u202F%", "12°"]);
    useLang("de");
    expect(withUnit("75", "%")).toBe("75\u00A0%");
  });

  it("folds Turkish letters right", () => {
    expect(["İnter", "ınter", "INTER", "Ínter"].map(fold)).toEqual(["inter", "inter", "inter", "inter"]);
  });
});
