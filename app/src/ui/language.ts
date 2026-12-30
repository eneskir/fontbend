/**
 * The language menu at the foot of the drawer (design: language menu). A new language reloads the
 * page, which then comes back as it was: the font and its settings, the sample text and size.
 */
import { linkText } from "../core/link";
import { currentLang, LANGS, saveLang, SOON, t, type Lang } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import { menuButton } from "./menu";
import type { MyFonts } from "./myFonts";
import { carryPage } from "./page";

/** The repository, written once; the Help menu links to its bug form. */
export const REPOSITORY = "https://github.com/eneskir/fontbend";
/** The repository's translation form: a fix to these strings, or a language to add. */
const TRANSLATE = `${REPOSITORY}/issues/new?template=2-translation.yml`;

/** A link to a GitHub form, with a note under it: writing there needs a GitHub account. */
export function githubLink(href: string, label: string, noteId: string): HTMLElement[] {
  return [
    h("a", { class: "menu-link", href, target: "_blank", rel: "noopener", "aria-describedby": noteId }, label),
    h("p", { class: "meta menu-note", id: noteId }, t("common.github")),
  ];
}

/** The language button and its menu; `atStart` tells whether the start screen is open, to open it again in the new language. */
export function languageMenu(store: Store, mine: Pick<MyFonts, "currentId" | "save" | "versions" | "changedAt" | "on" | "full">, atStart: () => boolean): HTMLElement {
  const choose = (next: Lang) => {
    if (next === currentLang()) return;
    const kept = carryPage(store, mine, { start: atStart(), tab: document.querySelector('.drawer-tab[aria-selected="true"]')?.id.slice(4), keys: !!item.querySelector(":focus-visible") });
    const url = new URL(location.href);
    // Where the browser keeps nothing, the address carries the choice.
    if (saveLang(next)) url.searchParams.delete("lang"); else url.searchParams.set("lang", next);
    // Nor the page: My fonts then opens the font again, or the address brings it along, as a shared link does.
    if (!kept) url.hash = mine.on && mine.currentId() && !mine.full() ? "" : linkText(store.get());
    history.replaceState(null, "", url);
    location.reload();
  };
  const option = ({ code, name, beta }: (typeof LANGS)[number]) =>
    h("label", { class: "menu-option", lang: code },
      h("input", { type: "radio", name: "language", value: code, checked: code === currentLang(), onchange: () => choose(code) }),
      h("span", { class: "menu-name" }, name),
      ...(beta ? [h("span", { class: "menu-tag" }, t("language.beta"))] : []),
      h("span", { class: "menu-code" }, code.toUpperCase()));
  // Named so people see they are coming; not a choice yet, so not focusable either.
  const soon = SOON.map(({ code, name, dir }) =>
    h("div", { class: "menu-option is-soon" },
      h("span", { class: "menu-name", lang: code, ...(dir ? { dir } : {}) }, name), h("span", { class: "menu-tag" }, t("language.soon"))));
  const item = menuButton("language-menu", t("language.title"), [h("span", { class: "icon icon-globe", "aria-hidden": "true" }), h("span", { class: "foot-code", "aria-hidden": "true" }, currentLang().toUpperCase()), h("span", { class: "visually-hidden" }, t("language.title"))], [
    h("fieldset", { class: "menu-options" }, h("legend", { class: "visually-hidden" }, t("language.title")),
      ...LANGS.map(option)),
    ...soon,
    h("hr", { class: "rule menu-rule" }),
    ...githubLink(TRANSLATE, t("language.suggest"), "language-suggest-note"),
  ]);
  // An arrow key would check the next radio at once, and a check reloads the page: arrows only move the
  // focus, Space or Enter picks.
  item.addEventListener("keydown", (e) => {
    const radios = [...item.querySelectorAll<HTMLInputElement>('input[name="language"]')];
    const i = radios.indexOf(document.activeElement as HTMLInputElement);
    if (i < 0) return;
    if (e.key === "Enter") { e.preventDefault(); choose(radios[i]!.value as Lang); return; }
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    radios[(i + step + radios.length) % radios.length]!.focus();
  });
  return item;
}
