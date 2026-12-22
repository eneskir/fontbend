/**
 * The alphabet made from numbers (core/kit), a section of the Adjust panel for the blank alphabet: ready alphabets to
 * start from, then a slider for each number.
 */
import { BLANK_SHA256 } from "../core/blank";
import { setKit } from "../core/editor";
import { KIT, KITS, KIT_IDS, KIT_PARTS, KIT_RANGE, kitLetters, kitText, type Kit, type KitPart } from "../core/kit";
import type { CatalogFont } from "../core/catalog";
import { baseFont } from "../core/mixing";
import { drawnOutline } from "../core/shapes";
import { t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { loadPreview, releaseFont } from "./faces";
import { slider } from "./slider";

const SVG = "http://www.w3.org/2000/svg";
/** The letters on a tile, drawn from the numbers themselves, so no font is made for them. */
const TILE = "Agra", TILE_TOP = 780, TILE_HIGH = 1010;

function tileLetters(kit: Kit): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg"), path = document.createElementNS(SVG, "path"), group = document.createElementNS(SVG, "g");
  const letters = kitLetters(kit, {}, TILE);
  let x = 0;
  for (const c of TILE) {
    const o = drawnOutline(letters.get(c)!)!, one = path.cloneNode() as SVGPathElement;
    one.setAttribute("d", o.d);
    one.setAttribute("transform", `translate(${x} 0)`);
    group.append(one);
    x += o.advance;
  }
  group.setAttribute("transform", "scale(1 -1)");
  svg.setAttribute("viewBox", `0 ${-TILE_TOP} ${x} ${TILE_HIGH}`);
  svg.setAttribute("class", "alphabet-letters");
  svg.setAttribute("aria-hidden", "true");
  svg.append(group);
  return svg;
}

export function alphabetSection(store: Store): HTMLElement {
  const state = h("span", { class: "count" });
  const tiles = KIT_IDS.map((id) => ({ id, tile: h("button", { class: "start", type: "button", onclick: () => store.update((s) => setKit(s, KITS[id])) }, h("span", { class: "start-letters" }), h("span", { class: "start-name" }, t(`kit.${id}`))) }));
  const empty = h("button", { class: "start", type: "button", onclick: () => store.update((s) => setKit(s, null)) },
    h("span", { class: "start-letters", "aria-hidden": "true" }, ...[1, 2, 3].map(() => h("span", { class: "alphabet-slot" }))), h("span", { class: "start-name" }, t("kit.empty")));
  // A dragged slider makes a font at each step: the next waits until the last one shows, the steps between are skipped,
  // and the fonts on the way are let go.
  let next: Kit | null = null, making = false, passing: CatalogFont | null = null;
  const make = async () => {
    if (making) return;
    making = true;
    while (next) {
      const kit = next, last = passing;
      next = null;
      store.update((s) => (s.settings.kit ? setKit(s, kit) : s));
      const font = passing = store.get().font;
      await loadPreview(font).catch(() => { /* the preview says so */ });
      if (last && last !== store.get().font) releaseFont(last);
    }
    making = false;
  };
  const slide = (part: KitPart, value: number) => {
    const kit = next ?? store.get().settings.kit;
    if (!kit) return;
    next = { ...kit, [part]: Math.round(value) };
    void make();
  };
  const rulers = KIT_PARTS.map((part) => ({
    part, s: slider({ label: t(`kit.${part}`), axis: { tag: part, ...KIT_RANGE[part], default: KIT[part], synthetic: "drawn" as const }, unit: part === "width" || part === "second" || part === "room" ? "%" : "", showRange: true,
      onInput: (v) => slide(part, v) }),
  }));
  const sliders = h("div", { class: "axis-list" }, ...rulers.map((r) => r.s.el)), note = h("p", { class: "meta alphabet-note" }, t("kit.note"));
  const el = h("div", { class: "starts alphabet" },
    h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("kit.title"), state)),
    h("div", { class: "start-grid" }, ...tiles.map(({ tile }) => tile), empty), sliders, note);

  let drawn = false;
  const sync = () => {
    const { font, settings: { kit } } = store.get();
    el.hidden = baseFont(font).local?.sha256 !== BLANK_SHA256;
    if (el.hidden) return;
    if (!drawn) for (const { id, tile } of tiles) tile.firstElementChild!.append(tileLetters(KITS[id]));
    drawn = true;
    const on = kit && KIT_IDS.find((id) => kitText(KITS[id]) === kitText(kit));
    for (const { id, tile } of tiles) tile.setAttribute("aria-pressed", String(id === on));
    empty.setAttribute("aria-pressed", String(!kit));
    state.textContent = on ? t(`kit.${on}`) : "";
    sliders.hidden = note.hidden = !kit;
    if (kit) for (const { part, s } of rulers) s.set(kit[part]);
  };
  sync();
  store.subscribe((now, before) => { if (now.font !== before.font || now.settings.kit !== before.settings.kit) sync(); });
  return el;
}
