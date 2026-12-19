/**
 * The top bar keeps one row: where it runs short (a narrow window, a long language), its buttons drop their words
 * for their icons first, then the Sample and Size fields drop their names and the gaps close, then a long document
 * name is cut short, and last Download keeps only its icon. Each step is taken only while the row still overflows,
 * so a wide window keeps every word. Before any of that, a control that has another home (`place`) moves out.
 */
const STEPS = ["is-short-1", "is-short-2", "is-short-3", "is-short-4"] as const;

export function compactBar(bar: HTMLElement, place?: (inBar: boolean) => void): void {
  const fit = () => {
    bar.classList.remove(...STEPS);
    place?.(true);
    if (place && bar.scrollWidth > bar.clientWidth + 1) place(false);
    for (const step of STEPS) {
      if (bar.scrollWidth <= bar.clientWidth + 1) break;
      bar.classList.add(step);
    }
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(fit).observe(bar);
  document.fonts?.addEventListener("loadingdone", fit);
}
