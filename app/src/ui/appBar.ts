/**
 * The top bar keeps one row: where it runs short (a narrow window, a long language), its buttons drop their words
 * for their icons first, then the Sample and Size fields drop their names and the gaps close, then a long document
 * name is cut at 160 px, then Download keeps only its icon, and last the canvas views, Compare and Lines do, the
 * Sample field is cut at 80 px and the name takes what room is left. Each step is taken only while the row still overflows, so a wide
 * window keeps every word. A phone's bar wraps instead: there Download keeps only its icon where the font's name
 * would be cut.
 */
const STEPS = ["is-short-1", "is-short-2", "is-short-3", "is-short-4", "is-short-5"] as const;

export function compactBar(bar: HTMLElement): void {
  const fit = () => {
    bar.classList.remove(...STEPS);
    for (const step of STEPS) {
      if (bar.scrollWidth <= bar.clientWidth + 1) break;
      bar.classList.add(step);
    }
    const name = bar.querySelector(".doc-name-short");
    if (name && name.scrollWidth > name.clientWidth + 1) bar.classList.add("is-short-4");
  };
  // The bar and each of its parts: a new document name, a longer value or the interface font arriving changes a
  // part's width. The same row always takes the same steps, so its own moves settle at once.
  if (typeof ResizeObserver === "undefined") return;
  const sizes = new ResizeObserver(fit);
  for (const part of [bar, ...bar.children]) sizes.observe(part);
  // A phone's name box keeps its width whatever its words, so a new name is watched by its words.
  const name = bar.querySelector(".doc-name");
  if (name) new MutationObserver(fit).observe(name, { childList: true, subtree: true, characterData: true });
}
