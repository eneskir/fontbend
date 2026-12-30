/** The drawer's Letters: every letter as the font draws it now, by kind, with how many the user drew; a click opens one in the Draw view. */
import { BLANK_CHARS } from "../core/blank";
import { KIT_CHARS } from "../core/kit";
import { charName } from "../core/draw";
import { joins } from "../core/ligatures";
import { variantOf } from "../core/variants";
import { t, num } from "../i18n";
import type { Desk } from "./desk";
import { gridCols, gridStep, h } from "./dom";

const GROUPS = [
  ["desk.small", "abcçdefgğhıijklmnoöpqrsştuüvwxyz"],
  ["desk.capitals", "ABCÇDEFGĞHIİJKLMNOÖPQRSŞTUÜVWXYZ"],
  ["desk.figures", "0123456789"],
  ["desk.marks", ".,:;!?'\"-()&"],
] as const;
/** The order the panel goes from letter to letter in. */
export const ORDER: readonly string[] = GROUPS.flatMap(([, chars]) => [...chars]);
/** The rest of what an alphabet has, each group closed until it is wanted: letters by the letter they come from, then signs. */
const REST = [...KIT_CHARS].filter((c) => !BLANK_CHARS.includes(c)), LETTER = /^[\p{Lu}\p{Ll}]$/u;
const MORE = [
  ["desk.moreLetters", REST.filter((c) => LETTER.test(c)).sort((a, b) => a.localeCompare(b, "en"))],
  ["desk.moreMarks", REST.filter((c) => !LETTER.test(c))],
] as const;
/** The letters most fonts join; the user's own come after them. */
const JOINED = ["fi", "fl", "ff", "ffi", "ffl", "tt", "st"];
/** A letter's cell, in thousandths of an em: its baseline and its height. */
const FOOT = 300, TALL = 1300;
const SVG = "http://www.w3.org/2000/svg";

/** A letter's picture for a cell, every letter at one size on one baseline. */
export function inCell({ d, advance }: { readonly d: string; readonly advance: number }, box: SVGElement = document.createElementNS(SVG, "svg")): SVGElement {
  box.setAttribute("aria-hidden", "true");
  box.setAttribute("viewBox", `${Math.max(advance, 1) / 2 - TALL / 2} ${FOOT - TALL} ${TALL} ${TALL}`);
  box.innerHTML = `<path d="${d}" transform="scale(1 -1)"/>`;
  return box;
}

export function letterList(desk: Desk, open: (char: string) => void): HTMLElement {
  const cells = new Map<string, { cell: HTMLButtonElement; box: SVGElement; d: string | null; fold: HTMLDetailsElement | null }>();
  const cell = (c: string, fold: HTMLDetailsElement | null = null) => {
    const box = document.createElementNS(SVG, "svg");
    box.setAttribute("aria-hidden", "true");
    const el = h("button", { class: "letter-cell", type: "button", "aria-label": charName(c), title: charName(c), onclick: () => open(c) }, box);
    cells.set(c, { cell: el, box, d: null, fold });
    return el;
  };
  const counts = GROUPS.map(() => h("span", { class: "count" }));
  // A letter's other shapes, the open one and those with a note or a lock too before they are drawn.
  const otherCells = h("div", { class: "letter-cells" }), otherBox = h("section", { hidden: true }, h("div", { class: "letter-group" }, h("h3", { class: "label" }, t("desk.others"))), otherCells);
  const listOthers = () => {
    const keys = [...new Set([...desk.others, ...desk.markedKeys.filter(variantOf), ...(variantOf(desk.char) ? [desk.char] : [])])].sort();
    if (keys.join() === listed) return;
    listed = keys.join();
    for (const c of [...cells.keys()]) if (variantOf(c) && !keys.includes(c)) cells.delete(c);
    otherCells.replaceChildren(...keys.map((c) => cells.get(c)?.cell ?? cell(c)));
    otherCells.classList.toggle("is-few", keys.length < 5);
    otherBox.hidden = !keys.length;
  };
  let listed = "";
  // Letters that join: a drawing of one's own for any two to four of them.
  const joinCount = h("span", { class: "count" }), joinCells = h("div", { class: "letter-cells" }, ...JOINED.map((c) => cell(c)));
  const joinCell = (c: string) => { if (!cells.has(c)) joinCells.append(cell(c)); };
  const joinText = h("input", { class: "input", type: "text", maxlength: 8, autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: t("desk.joinHint"), "aria-label": t("desk.joinText") }) as HTMLInputElement;
  const typed = () => joinText.value.trim().normalize("NFC");
  // A letter the font lacks has nothing to join.
  const able = (c: string) => joins(c) && [...c].every((p) => desk.look(p));
  const join = () => { const c = typed(); if (!able(c)) return; joinText.value = ""; joinButton.disabled = true; joinCell(c); open(c); };
  const joinButton = h("button", { class: "text-button", type: "button", disabled: true, onclick: join }, t("desk.joinDraw")) as HTMLButtonElement;
  joinText.addEventListener("input", () => { joinButton.disabled = !able(typed()); });
  joinText.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });
  const el = h("div", { class: "drawer letter-list", id: "drawer-letters", role: "tabpanel", "aria-label": t("drawer.letters"), hidden: true },
    ...GROUPS.map(([label, chars], i) => h("section", {}, h("div", { class: "letter-group" }, h("h3", { class: "label" }, t(label)), counts[i]!), h("div", { class: "letter-cells" }, ...[...chars].map((c) => cell(c))))),
    h("section", {}, h("div", { class: "letter-group" }, h("h3", { class: "label" }, t("desk.joined")), joinCount), joinCells, h("div", { class: "letter-join" }, joinText, joinButton)),
    otherBox,
    ...MORE.map(([label, chars]) => {
      const fold = h("details", { class: "use-help letter-fold" }, h("summary", {}, t(label)));
      fold.append(h("div", { class: "letter-cells" }, ...chars.map((c) => cell(c, fold))));
      fold.addEventListener("toggle", () => fill());
      return fold;
    }));
  const rest = [...el.querySelectorAll<HTMLDetailsElement>(".letter-fold")];
  /** A letter the user drew that no list has, such as one of another alphabet, gets a place among the rest. */
  const listDrawn = () => {
    for (const c of [...desk.drawnKeys, ...desk.markedKeys]) {
      if (cells.has(c) || variantOf(c) || joins(c)) continue;
      const fold = rest[LETTER.test(c) ? 0 : 1]!;
      fold.querySelector(".letter-cells")!.append(cell(c, fold));
    }
  };
  // One stop for Tab; the arrows go from letter to letter, across the groups.
  el.addEventListener("keydown", (e) => {
    const all = [...el.querySelectorAll<HTMLButtonElement>(".letter-cell")].filter((c) => c.closest("details")?.open !== false), i = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = i < 0 ? null : gridStep(e.key, i, all.length, gridCols((document.activeElement as HTMLElement).closest(".letter-cells")));
    if (next === null) return;
    e.preventDefault();
    all[next]!.focus();
  });

  let queued = false, shown = "";
  const fill = () => {
    if (queued || el.hidden) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const joined = desk.joined;
      [...joined, ...desk.markedKeys.filter(joins)].forEach(joinCell);
      listOthers();
      listDrawn();
      // A letter opened from the text shows where it is.
      if (shown !== desk.char) { shown = desk.char; const fold = cells.get(shown)?.fold; if (fold) fold.open = true; }
      for (const [c, item] of cells) {
        if (item.fold && !item.fold.open) { item.cell.tabIndex = -1; continue; }
        const look = desk.look(c), on = c === desk.char, d = look ? `${look.d} ${look.advance} ${look.empty}` : "";
        item.cell.classList.toggle("is-drawn", desk.isDrawn(c));
        const noted = desk.hasNote(c), locked = desk.isLocked(c), name = [charName(c), ...(noted ? [t("desk.hasNote")] : []), ...(locked ? [t("desk.isLocked")] : [])].join(", ");
        item.cell.classList.toggle("has-note", noted);
        item.cell.classList.toggle("is-locked", locked);
        if (item.cell.title !== name) { item.cell.title = name; item.cell.setAttribute("aria-label", name); }
        item.cell.setAttribute("aria-current", String(on));
        item.cell.tabIndex = on ? 0 : -1;
        if (item.d === d) continue;
        item.d = d;
        item.cell.classList.toggle("is-empty", !look || look.empty);
        // An empty slot, or a letter the font lacks, shows its name in the interface's letters.
        if (!look || look.empty) { item.box.removeAttribute("viewBox"); item.box.innerHTML = '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central"></text>'; item.box.firstElementChild!.textContent = charName(c); continue; }
        inCell(look, item.box);
      }
      GROUPS.forEach(([, chars], i) => { const drawn = [...chars].filter((c) => (desk.blank ? desk.look(c)?.empty === false : desk.isDrawn(c))).length; counts[i]!.textContent = desk.blank || drawn ? t("desk.count", { n: num(drawn), of: num([...chars].length) }) : ""; });
      joinCount.textContent = desk.blank || joined.length ? t("desk.count", { n: num(joined.length), of: num(joinCells.children.length) }) : "";
      // The one stop for Tab must be where Tab can reach it, so not in a group that is folded.
      const now = cells.get(desk.char);
      if (!now || now.fold?.open === false) cells.values().next().value!.cell.tabIndex = 0;
    });
  };
  desk.subscribe((news) => { if (news !== "selection") fill(); });
  new MutationObserver(() => { if (!el.hidden) { desk.wake(); fill(); } }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  return el;
}
