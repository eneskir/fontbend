import { movesDrawn, withoutDrawn } from "../core/editor";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { drawnSettings } from "./drawn";
import { drawnFamily, loadDrawn } from "./faces";

const SVG = "http://www.w3.org/2000/svg";
const FILTER = "fb-loupe-changed";

/**
 * Turns the difference of two white layers on black into blue where they differ and clear elsewhere:
 * luminance becomes alpha, a faint difference (the edge of a letter moved by a fraction of a pixel) drops
 * out, then the blue fills only that alpha.
 */
function changedFilter(): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "loupe-defs");
  svg.setAttribute("aria-hidden", "true");
  const filter = document.createElementNS(SVG, "filter");
  filter.id = FILTER;
  filter.setAttribute("color-interpolation-filters", "sRGB");
  const toAlpha = document.createElementNS(SVG, "feColorMatrix");
  toAlpha.setAttribute("type", "luminanceToAlpha");
  const firm = document.createElementNS(SVG, "feComponentTransfer");
  const ramp = document.createElementNS(SVG, "feFuncA");
  ramp.setAttribute("type", "linear");
  ramp.setAttribute("slope", "4");
  ramp.setAttribute("intercept", "-2");
  firm.append(ramp);
  firm.setAttribute("result", "where");
  const blue = document.createElementNS(SVG, "feFlood");
  blue.setAttribute("style", "flood-color: var(--changed)");
  const only = document.createElementNS(SVG, "feComposite");
  only.setAttribute("in2", "where");
  only.setAttribute("operator", "in");
  filter.append(toAlpha, firm, blue, only);
  svg.append(filter);
  return svg;
}

/**
 * The close-up under the big sliders (design S4 V6): two letters at 288 px, the font as made over the font
 * without its Serifs and Softness, blue where the two differ. Serifs at 60 change a few pixels at 96 px;
 * here the change is the serif itself. Shown once the font with them drawn has arrived; not on a phone.
 */
export function loupe(store: Store): HTMLElement {
  const layer = (cls: string) => h("p", { class: `loupe-layer ${cls}` });
  const mine = layer("is-made"), original = layer("is-original"), mineMask = layer("is-made"), originalMask = layer("is-original");
  const view = h("div", { class: "loupe-view", "aria-hidden": "true" }, mine, original, h("div", { class: "loupe-diff" }, mineMask, originalMask));
  const el = h("div", { class: "loupe", hidden: true }, h("p", { class: "meta" }, t("adjust.closeUp")), view, changedFilter());
  const layers = [mine, original, mineMask, originalMask];

  let turn = 0;
  const fill = () => {
    const s = store.get(), now = ++turn;
    if (!movesDrawn(s)) { el.hidden = true; return; }
    loadDrawn(s.font).then(() => {
      if (now !== turn) return;
      view.style.fontFamily = `"${drawnFamily(s.font)}"`;
      const made = drawnSettings(s), bare = drawnSettings(withoutDrawn(s));
      for (const l of [mine, mineMask]) l.style.fontVariationSettings = made;
      for (const l of [original, originalMask]) l.style.fontVariationSettings = bare;
      el.hidden = false;
      // As many of the two letters as the box holds whole (one in the 320 px panel), the baseline 28 px above its foot.
      for (const l of layers) l.textContent = "na";
      if (mine.offsetWidth > view.clientWidth - 16) for (const l of layers) l.textContent = "n";
      const probe = h("span", { class: "loupe-baseline" });
      mine.append(probe);
      view.style.setProperty("--loupe-top", `${view.clientHeight - 28 - probe.offsetTop}px`);
      probe.remove();
    }, () => { if (now === turn) el.hidden = true; });
  };
  // Like the sample's smaller lines, the close-up catches up once a slider rests.
  let rest = 0;
  store.subscribe((now, before) => {
    if (now.font === before.font && now.settings === before.settings) return;
    clearTimeout(rest);
    rest = window.setTimeout(fill, 150);
  });
  fill();
  return el;
}
