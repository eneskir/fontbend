/** The first word the user typed, in place of "Ag" in the font list's cells: each cell's comes once the cell is in view. */
import type { CatalogFont } from "../core/catalog";
import { cellSize, firstWord, UNSEEN } from "../core/cellWord";
import { firstLookDraws, SAMPLES } from "../core/samples";
import type { Store } from "../store";
import { h } from "./dom";
import { firstLookFamily, fontChars, lettersFamily, loadFirstLook, loadLetters, loadPreview, previewFamily, startedLoad } from "./faces";
import { lettersFile, libraryFonts } from "./library";

/** How long the typing rests before the cells follow it. */
const REST_MS = 300;
/** The letters each library font has in the file of letters (scripts/build-library.py). */
const PACKED = /^[!"%&'()*+,./0-9:;<=>?A-Z[\]a-z{|}¡«»¿ÇÖÜßàáâãäçèéêëíñóôõöúüĞğİıœŞş–—‘’“”…-]+$/;
/** No smaller than this, so a wide font doesn't look like a small one. */
const SMALLEST = 12;

/** Whether the font is made for an alphabet the word is written in. */
const writes = (font: CatalogFont, word: string) => { try { return !!font.script && new RegExp(`\\p{Script=${font.script}}`, "u").test(word); } catch { return false; } };

/**
 * Brings what draws the word in the font, as little of it as there is; its family, or null where the font lacks a letter.
 * A library font's whole file is no price for a cell: it comes only for a word in the alphabet it is made for.
 */
async function familyFor(font: CatalogFont, word: string): Promise<string | null> {
  const seen = [...word].filter((c) => !UNSEEN.test(c)).join(""), whole = previewFamily(font), here = startedLoad(whole);
  if (!here || !(await here.then(() => true, () => false))) {
    if (firstLookDraws(font, seen)) return loadFirstLook(font).then(() => firstLookFamily(font));
    const file = lettersFile(), part = PACKED.test(seen) ? file?.of.find((l) => l.id === font.id) : undefined;
    if (file && part) return loadLetters(font, file.path, part.from, part.to).then(() => lettersFamily(font));
    if (libraryFonts().includes(font) && !writes(font, seen)) return null;
  }
  const has = await fontChars(font);
  if ([...seen].some((c) => !has.has(c.codePointAt(0)!))) return null;
  return loadPreview(font).then(() => whole);
}

/** Keeps the cells in step with the text; returns what to call when `cells` has more of them. */
export function cellWord(store: Store, list: HTMLElement, cells: () => readonly (readonly [CatalogFont, HTMLElement])[]): () => void {
  const fonts = new WeakMap<Element, CatalogFont>(), plain = new WeakMap<Element, Element>();
  let word = "", rest = 0;
  // The widest fonts step down until the word is whole, again whenever their cell changes its width or comes back.
  const fit = (sample: HTMLElement) => {
    if (!sample.dataset.word || !sample.clientWidth) return;
    sample.style.fontSize = "";
    const share = sample.clientWidth / sample.scrollWidth;
    if (share < 1) sample.style.fontSize = `${Math.max(SMALLEST, Math.floor(cellSize(sample.dataset.word) * share))}px`;
  };
  const widths = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((all) => { for (const e of all) fit(e.target.firstElementChild as HTMLElement); });
  const say = async (button: HTMLElement) => {
    const now = button.firstElementChild as HTMLElement, asked = word;
    if ((now.dataset.word ?? "") === asked) return;
    if (now.dataset.word) now.replaceWith(plain.get(button)!);
    if (!asked) return;
    const family = await familyFor(fonts.get(button)!, asked).catch(() => null), at = button.firstElementChild as HTMLElement;
    if (!family || word !== asked || at.dataset.word) return;
    plain.set(button, at);
    const sample = h("span", { class: "font-cell-sample is-word", "data-word": asked, "aria-hidden": "true", lang: SAMPLES[store.get().sample].lang }, asked);
    sample.style.fontFamily = `"${family}", "Recursive Text", sans-serif`;
    at.replaceWith(sample);
    fit(sample);
    widths?.observe(button);
  };
  const seen = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) void say(e.target as HTMLElement); });
  const watch = () => {
    if (!seen) return;
    seen.disconnect();
    for (const [font, button] of cells()) { fonts.set(button, font); seen.observe(button); }
  };
  const read = () => {
    const next = firstWord(store.get().text);
    if (next === word) return;
    word = next;
    list.style.setProperty("--word", `${cellSize(word)}px`);
    watch();
  };
  store.subscribe((now, before) => {
    if (now.sample !== before.sample) for (const el of list.querySelectorAll<HTMLElement>(".is-word")) el.lang = SAMPLES[now.sample].lang;
    if (now.text !== before.text) { clearTimeout(rest); rest = window.setTimeout(read, REST_MS); }
  });
  read();
  return () => { if (word) watch(); };
}
