/** The drawer's Letters: every letter as the font draws it now, by kind, with how many the user drew; a click opens one in the Draw view. */
import { t, num } from "../i18n";
import type { Desk } from "./desk";
import { h } from "./dom";

const GROUPS = [
  ["desk.small", "abcçdefgğhıijklmnoöpqrsştuüvwxyz"],
  ["desk.capitals", "ABCÇDEFGĞHIİJKLMNOÖPQRSŞTUÜVWXYZ"],
  ["desk.figures", "0123456789"],
  ["desk.marks", ".,:;!?'\"-()&"],
] as const;
/** A letter's cell, in thousandths of an em: its baseline and its height. */
const FOOT = 300, TALL = 1300;

export function letterList(desk: Desk, open: (char: string) => void): HTMLElement {
  const cells = new Map<string, { cell: HTMLButtonElement; box: SVGElement; d: string | null }>();
  const cell = (c: string) => {
    const box = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    box.setAttribute("aria-hidden", "true");
    const el = h("button", { class: "letter-cell", type: "button", "aria-label": c, title: c, onclick: () => open(c) }, box);
    cells.set(c, { cell: el, box, d: null });
    return el;
  };
  const counts = GROUPS.map(() => h("span", { class: "count" }));
  const el = h("div", { class: "drawer letter-list", id: "drawer-letters", role: "tabpanel", "aria-label": t("drawer.letters"), hidden: true },
    ...GROUPS.map(([label, chars], i) => h("section", {}, h("div", { class: "letter-group" }, h("h3", { class: "label" }, t(label)), counts[i]!), h("div", { class: "letter-cells" }, ...[...chars].map(cell)))));
  // One stop for Tab; the arrows go from letter to letter, across the groups.
  el.addEventListener("keydown", (e) => {
    const all = [...cells.values()].map((c) => c.cell), i = all.indexOf(document.activeElement as HTMLButtonElement);
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 5, ArrowUp: -5 }[e.key];
    if (i < 0 || !by) return;
    e.preventDefault();
    all[Math.min(all.length - 1, Math.max(0, i + by))]!.focus();
  });

  let queued = false;
  const fill = () => {
    if (queued || el.hidden) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      for (const [c, item] of cells) {
        const look = desk.look(c), on = c === desk.char, d = look ? `${look.d} ${look.advance} ${look.empty}` : "";
        item.cell.classList.toggle("is-drawn", desk.isDrawn(c));
        item.cell.setAttribute("aria-current", String(on));
        item.cell.tabIndex = on ? 0 : -1;
        if (item.d === d) continue;
        item.d = d;
        item.cell.classList.toggle("is-empty", !look || look.empty);
        // An empty slot, or a letter the font lacks, shows its name in the interface's letters.
        if (!look || look.empty) { item.box.removeAttribute("viewBox"); item.box.innerHTML = '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central"></text>'; item.box.firstElementChild!.textContent = c; continue; }
        const wide = Math.max(look.advance, 1);
        item.box.setAttribute("viewBox", `${wide / 2 - TALL / 2} ${FOOT - TALL} ${TALL} ${TALL}`);
        item.box.innerHTML = `<path d="${look.d}" transform="scale(1 -1)"/>`;
      }
      GROUPS.forEach(([, chars], i) => { const drawn = [...chars].filter((c) => desk.isDrawn(c)).length; counts[i]!.textContent = desk.blank || drawn ? t("desk.count", { n: num(drawn), of: num([...chars].length) }) : ""; });
      if (![...cells.keys()].includes(desk.char)) cells.values().next().value!.cell.tabIndex = 0;
    });
  };
  desk.subscribe((news) => { if (news !== "selection") fill(); });
  new MutationObserver(() => { if (!el.hidden) { desk.wake(); fill(); } }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  return el;
}
