/** The Help menu at the foot of the drawer (design: Help, Theme, language): where to report a problem and read about Fontbend. */
import { t } from "../i18n";
import { h } from "./dom";
import { githubLink, REPOSITORY } from "./language";
import { menuButton } from "./menu";

/** The About page (about, licences, privacy, source code), next to the app on fontbend.com. */
const ABOUT = "/about/";
/** The repository's bug form; an error's code (FB-…) goes in it. */
const REPORT = `${REPOSITORY}/issues/new?template=1-bug.yml`;
/** Fontbend's Microsoft Store listing; styles.css hides its link and button inside the installed app. */
export const STORE = "https://apps.microsoft.com/detail/9N2752TCCWL3?referrer=appbadge&mode=full";

export function helpMenu(): HTMLElement {
  const link = (href: string, key: "help.about" | "help.store", extra = "") => h("a", { class: `menu-link${extra}`, href, target: "_blank", rel: "noopener" }, t(key));
  return menuButton("help-menu", t("help.title"), [h("span", { class: "icon-text", "aria-hidden": "true" }, "?"), h("span", { class: "foot-label" }, t("help.title"))],
    [...githubLink(REPORT, t("help.report"), "help-report-note"), link(ABOUT, "help.about"), link(STORE, "help.store", " store-link")]);
}

/** The Store's page, as a button like the one over it at the drawer's foot. Its bag and name are cut from Microsoft's own badge, which stands whole on the About page. */
export function storeButton(): HTMLElement {
  return h("a", { class: "secondary-button foot-link store-link", href: STORE, target: "_blank", rel: "noopener noreferrer" }, ...["dark", "light"].flatMap((on) => [["store-bag", "9,9.5,24,24", ""], ["store-name", "39,19,113,17", "Microsoft Store"]].map(([part, box, alt]) =>
      h("img", { class: `${part} on-${on}`, src: `/store-badge-${on}.svg#svgView(viewBox(${box}))`, alt: alt! }))));
}
