/**
 * The versions of a font over the steps of History: Save version asks for a name, a click on one takes the font back to it.
 * Renaming and deleting happen in the row itself, as in My fonts.
 */
import type { EditorState } from "../core/editor";
import type { Step } from "../core/undo";
import { isVersion, LABEL_MAX, nextLabel, versionOf, type Version } from "../core/versions";
import { t } from "../i18n";
import { h } from "./dom";

/** Where the versions are kept (ui/myFonts). */
export type VersionsOf = {
  readonly on: boolean;
  full(): boolean;
  /** The font being edited; null before it is listed. */
  currentId(): string | null;
  versions(): readonly Version[];
  setVersions(list: readonly Version[]): void;
  /** The font as it was in a version, once the fonts its letters come from are here; null where one is not. */
  stateOf(v: Version): Promise<Step | null>;
};

export function versionList(kept: VersionsOf, now: () => EditorState, open: (step: Step) => void, when: (at: number) => string): { readonly el: HTMLElement; render(): void } {
  const rows = h("div", { class: "version-rows" });
  const el = h("section", { class: "history-part" }, h("h3", { class: "meta" }, t("versions.title")), rows);
  // `naming`: the row whose name is being typed, "new" for one to be saved; `asking`: the row whose Delete waits for a yes.
  let naming: number | "new" | null = null, asking: number | null = null, of: string | null = null, turn = 0;
  const button = () => rows.querySelector<HTMLElement>(".new-font");
  const focusRow = (i: number) => (rows.querySelectorAll(".version")[i]?.querySelector("button") ?? button())?.focus();

  const form = (value: string, done: (label: string) => void, back: () => void) => {
    const input = h("input", { class: "input", type: "text", value, maxlength: String(LABEL_MAX), "aria-label": t("versions.name"), autocomplete: "off", spellcheck: "false" }) as HTMLInputElement;
    const end = () => { naming = null; };
    return h("form", { class: "version-form", onsubmit: (e: Event) => { e.preventDefault(); end(); done(input.value.trim().replace(/\s+/g, " ") || value); },
      onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === "Escape") { e.stopPropagation(); end(); render(); back(); } } },
      input, h("button", { class: "primary-button", type: "submit" }, t("versions.ok")));
  };
  const name = (which: number | "new") => { naming = which; asking = null; of = kept.currentId(); draw(); rows.querySelector("input")?.select(); };

  const row = (v: Version, i: number, list: readonly Version[]) => {
    if (naming === i) return form(v.label, (label) => { kept.setVersions(list.map((x) => (x === v ? { ...v, label } : x))); render(); focusRow(i); }, () => focusRow(i));
    if (asking === i) {
      const back = () => { asking = null; render(); focusRow(i); };
      return h("div", { class: "version mine-confirm", role: "group", "aria-label": t("mine.delete", { name: v.label }), onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === "Escape") back(); } },
        h("p", { class: "label" }, t("mine.deleteQuestion", { name: v.label })),
        h("p", { class: "meta" }, t("mine.deleteBody")),
        h("div", { class: "notice-actions" }, h("button", { class: "text-button", type: "button", onclick: back }, t("mine.keep")),
          h("button", { class: "text-button", type: "button", onclick: () => { asking = null; kept.setVersions(list.filter((x) => x !== v)); render(); focusRow(i); } }, t("mine.deleteYes"))));
    }
    const go = async () => {
      const mine = ++turn, id = kept.currentId(), before = now(), step = await kept.stateOf(v);
      // Another version was asked for, or the font changed, while this one's fonts came.
      if (step && mine === turn && id === kept.currentId() && before.settings === now().settings && !isVersion(v, now())) open(step);
    };
    const act = (label: string, icon: string, press: () => void) => h("button", { class: "icon-button", type: "button", title: label, "aria-label": label, onclick: press }, h("span", { class: `icon ${icon}`, "aria-hidden": "true" }));
    return h("div", { class: "version" },
      h("button", { class: "history-item", type: "button", "aria-current": isVersion(v, now()) ? "true" : "false", onclick: () => void go() },
        h("span", { class: "history-what" }, v.label), h("span", { class: "history-time" }, when(v.at))),
      h("span", { class: "version-acts" }, act(t("versions.rename", { name: v.label }), "icon-draw", () => name(i)), act(t("mine.delete", { name: v.label }), "icon-close", () => { asking = i; render(); focusRow(i); })));
  };

  const draw = () => {
    const list = kept.versions();
    rows.replaceChildren(
      ...(kept.full() ? [h("p", { class: "meta version-full", role: "alert" }, t("mine.full"))] : []),
      naming === "new"
        ? form(nextLabel(list, (n) => t("versions.numbered", { n: String(n) })), (label) => { kept.setVersions([versionOf(now(), label, Date.now()), ...kept.versions()]); render(); focusRow(0); }, () => button()?.focus())
        : h("button", { class: "text-button new-font", type: "button", onclick: () => name("new") }, h("span", { class: "icon icon-plus", "aria-hidden": "true" }), t("versions.save")),
      ...list.map((v, i) => row(v, i, list)));
  };
  function render() {
    el.hidden = !kept.on;
    if (el.hidden) return;
    if (of !== kept.currentId()) { of = kept.currentId(); naming = null; asking = null; }
    // A name being typed stays as it is while the font changes.
    if (naming === null) draw();
  }
  return { el, render };
}
