import { describe, expect, it } from "vitest";
import script from "../public/boot.js?raw";
import page from "../index.html?raw";
import theme from "./ui/theme.ts?raw";
import { LANGS, pickLang } from "./i18n";

type Page = { stored?: Record<string, string>; search?: string; languages?: string[]; systemLight?: boolean; storageBlocked?: boolean };

/** Runs boot.js on a stand-in page and returns what it set on <html>. */
function boot({ stored = {}, search = "", languages = ["en"], systemLight = false, storageBlocked = false }: Page) {
  const root = { dataset: {} as Record<string, string>, lang: "en" }, meta = { content: "" };
  const localStorage = { getItem: (key: string) => { if (storageBlocked) throw new Error("blocked"); return stored[key] ?? null; } };
  const matchMedia = () => ({ matches: systemLight });
  new Function("document", "localStorage", "location", "navigator", "matchMedia", script)(
    { documentElement: root, querySelector: () => meta }, localStorage, { search }, { languages, language: languages[0] }, matchMedia);
  return { theme: root.dataset.theme, canvas: root.dataset.canvas, lang: root.lang, bar: meta.content };
}

describe("boot.js, before the app loads", () => {
  it("opens dark unless Light, or System on a light computer, was saved", () => {
    expect(boot({}).theme).toBe("dark");
    expect(boot({ stored: { "fontbend.theme": "light" } }).theme).toBe("light");
    expect(boot({ stored: { "fontbend.theme": "system" }, systemLight: true }).theme).toBe("light");
    expect(boot({ stored: { "fontbend.theme": "system" } }).theme).toBe("dark");
    expect(boot({ storageBlocked: true }).theme).toBe("dark");
  });

  it("colours the window's bar as the top row", () => {
    const [dark, light] = [boot({}).bar, boot({ stored: { "fontbend.theme": "light" } }).bar];
    expect(page).toContain(`<meta name="theme-color" content="${dark}">`);
    expect(theme).toContain(`light ? "${light}" : "${dark}"`);
  });

  it("gives the canvas its own saved colours", () => {
    expect(boot({ stored: { "fontbend.canvas": "light" } }).canvas).toBe("light");
    expect(boot({ stored: { "fontbend.canvas": "same" } }).canvas).toBeUndefined();
  });

  it("picks the language the app will pick", () => {
    const cases: [string | null, string[]][] = [
      ...LANGS.map(({ code }): [string, string[]] => [code.toUpperCase(), ["en"]]),
      ...LANGS.map(({ code }): [null, string[]] => [null, ["zh-CN", `${code}-XX`]]),
      ["xx", ["tr-TR"]], [null, ["zh", "ar"]], [null, []],
    ];
    for (const [chosen, languages] of cases) {
      expect(boot({ stored: chosen ? { "fontbend.lang": chosen } : {}, languages }).lang, `${chosen} ${languages}`).toBe(pickLang(chosen, languages));
    }
  });

  it("lets ?lang= win over the saved language, as the app does", () => {
    expect(boot({ search: "?lang=de", stored: { "fontbend.lang": "tr" } }).lang).toBe("de");
  });
});
