/** The Help menu at the foot of the drawer (design: Help, Theme, language): where to report a problem and read about Fontbend. */
import { t } from "../i18n";
import { h } from "./dom";
import { githubLink, REPOSITORY } from "./language";
import { menuButton } from "./menu";

/** The About page (about, licences, privacy, source code), next to the app on fontbend.com. */
const ABOUT = "/about/";
/** The repository's bug form; an error's code (FB-…) goes in it. */
const REPORT = `${REPOSITORY}/issues/new?template=1-bug.yml`;
/** Fontbend's Microsoft Store listing; styles.css hides its link and badge inside the installed app. */
export const STORE = "https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full";

export function helpMenu(): HTMLElement {
  const link = (href: string, key: "help.about" | "help.store", extra = "") => h("a", { class: `menu-link${extra}`, href, target: "_blank", rel: "noopener" }, t(key));
  return menuButton("help-menu", t("help.title"), [h("span", { class: "icon-text", "aria-hidden": "true" }, "?"), h("span", { class: "foot-label" }, t("help.title"))],
    [...githubLink(REPORT, t("help.report"), "help-report-note"), link(ABOUT, "help.about"), link(STORE, "help.store", " store-link")]);
}

/**
 * Microsoft's Store badge, unaltered (public/store-badge-*.svg), in the interface's colours: its dark artwork on the
 * dark theme, its light one on the light theme, with a faint shadow under the pointer (styles.css).
 */
export function storeBadge(): HTMLElement {
  const art = (file: string, cls: string) => h("img", { class: cls, src: `/store-badge-${file}.svg`, width: "160", alt: "Download from the Microsoft Store" });
  return h("a", { class: "store-badge store-link", href: STORE, target: "_blank", rel: "noopener noreferrer" }, art("dark", "on-dark"), art("light", "on-light"));
}
