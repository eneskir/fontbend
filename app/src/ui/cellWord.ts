/** The first word the user typed, in place of "Ag" in the font list's cells: each cell's comes once the cell is in view. */
import type { CatalogFont } from "../core/catalog";
import { cellSize, firstWord } from "../core/cellWord";
import { firstLookDraws } from "../core/samples";
import type { Store } from "../store";
import { h } from "./dom";
import { firstLookFamily, fontChars, lettersFamily, loadFirstLook, loadLetters, loadPreview, previewFamily } from "./faces";
import { lettersFile } from "./library";

/** How long the typing rests before the cells follow it. */
const REST_MS = 300;
/** The letters each library font has in the file of letters (scripts/build-library.py). */
const PACKED = /^[!"%&'()*+,./0-9:;<=>?A-WYZ[\]a-z{|}¡«»¿ÇÖÜßàáâãäçèéêëíñóôõöúüĞğİıœŞş–—‘’“”…-]+$/;

/** Brings what draws the word in the font, as little of it as there is; its family, or null where the font lacks a letter. */
async function familyFor(font: CatalogFont, word: string): Promise<string | null> {
  if (firstLookDraws(font, word)) return loadFirstLook(font).then(() => firstLookFamily(font));
  const file = lettersFile(), part = PACKED.test(word) ? file?.of.find((l) => l.id === font.id) : undefined;
  if (file && part) return loadLetters(font, file.path, part.from, part.to).then(() => lettersFamily(font));
  const has = await fontChars(font);
  if ([...word].some((c) => !has.has(c.codePointAt(0)!))) return null;
  return loadPreview(font).then(() => previewFamily(font));
}

/** Keeps the cells in step with the text; returns what to call when `cells` has more of them. */
export function cellWord(store: Store, list: HTMLElement, cells: () => readonly (readonly [CatalogFont, HTMLElement])[]): () => void {
  const fonts = new WeakMap<Element, CatalogFont>(), plain = new WeakMap<Element, Element>();
  let word = "", rest = 0;
  const say = async (button: HTMLElement) => {
    const now = button.firstElementChild as HTMLElement, asked = word;
    if ((now.dataset.word ?? "") === asked) return;
    if (now.dataset.word) now.replaceWith(plain.get(button)!);
    if (!asked) return;
    const family = await familyFor(fonts.get(button)!, asked).catch(() => null), at = button.firstElementChild as HTMLElement;
    if (!family || word !== asked || at.dataset.word) return;
    plain.set(button, at);
    const sample = h("span", { class: "font-cell-sample is-word", "data-word": asked, "aria-hidden": "true" }, asked);
    sample.style.fontFamily = `"${family}", "Recursive Text", sans-serif`;
    at.replaceWith(sample);
    // The widest fonts step down until the word is whole.
    const share = sample.clientWidth / sample.scrollWidth;
    if (share < 1) sample.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(sample).fontSize) * share)}px`;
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
  store.subscribe((now, before) => { if (now.text !== before.text) { clearTimeout(rest); rest = window.setTimeout(read, REST_MS); } });
  read();
  return () => { if (word) watch(); };
}
