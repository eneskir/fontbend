import "./styles.css";
import data from "./catalog.json";
import drawnBreaks from "./drawnBreaks.json";
import { parseCatalog } from "./core/catalog";
import { selectFont, startEditing } from "./core/editor";
import { madeNames } from "./core/download";
import { createStore } from "./store";
import { adjustPanel } from "./ui/adjust";
import { skipLink, watchKeys } from "./ui/keys";
import { h } from "./ui/dom";
import { download } from "./ui/download";
import { drawerTabs } from "./ui/drawer";
import { fontList } from "./ui/fontList";
import { myFonts } from "./ui/myFonts";
import { dropFiles, fileOpener } from "./ui/open";
import { allFonts } from "./ui/opened";
import { openLink } from "./core/link";
import { withLocalFont } from "./core/project";
import { setDonors } from "./ui/faces";
import { preview } from "./ui/preview";
import { copyLinkButton, sharedLinks } from "./ui/share";
import { carryOver, languageMenu } from "./ui/language";
import { themeMenu } from "./ui/theme";
import { undoControls } from "./ui/undo";
import { helpMenu, storeBadge } from "./ui/help";
import { LANG_SAMPLE } from "./core/samples";
import { BLANK_SHA256 } from "./core/blank";
import { currentLang, t } from "./i18n";

const catalog = parseCatalog(data, drawnBreaks);
setDonors(catalog.fonts);
const store = createStore(startEditing(catalog.fonts[0]!, LANG_SAMPLE[currentLang()]));
// An opened file goes on where its latest entry in My fonts left off, shown there; else it starts
// fresh, shown in the font list.
const opener = fileOpener(catalog, (font) => {
  if (mine.openFor(font.local!.sha256)) tabs.select("mine");
  else { store.update((s) => selectFont(s, font)); tabs.select("fonts"); }
}, () => tabs.select("mine"), (p, font) => {
  // A project goes on as a new entry in My fonts, with its own name, sample, text and size.
  const { state } = openLink(allFonts(catalog), font?.local ? withLocalFont(p.link, font.local.sha256) : p.link);
  mine.detach();
  store.update(() => ({ ...state, name: p.name, sample: p.sample, text: p.text, size: p.size }));
  tabs.select("fonts");
});
// A blank alphabet starts as a new entry of My fonts.
const startBlank = () => void opener.addBlank().then((font) => { mine.detach(); store.update((s) => selectFont(s, font)); tabs.select("fonts"); });
const mine = myFonts(store, catalog, () => tabs.select("fonts", true), () => opener.choose(), startBlank, opener.status);
const links = sharedLinks(store, catalog, mine);
// A shared link wins, then the page as it was before a language change, else the latest font in My
// fonts comes back; all before anything is drawn, so no font is fetched for nothing.
const start = () => { if (!links.open() && !carryOver(store, catalog, mine)) mine.openLatest(); };
// The blank alphabet is made again first when an entry or the link was made from it, which takes a moment.
if (mine.uses(BLANK_SHA256) || location.href.includes(BLANK_SHA256)) void opener.addBlank().then(start, start);
else start();

// The same name the Download panel writes into the font; a phone shows only the font's (or the given) name, as
// «My Roboto Flex» did not fit (design S8 V5), and the whole name stays in the title.
const fullName = h("span", { class: "doc-name-full" }), shortName = h("span", { class: "doc-name-short", "aria-hidden": "true" });
const docName = h("h1", { class: "doc-name" }, fullName, shortName);
const name = () => {
  const s = store.get(), family = madeNames(s.font, s.name ?? "", s.font.axes, s.settings.axes).family;
  fullName.textContent = docName.title = family;
  shortName.textContent = s.name?.trim() ? family : s.font.family;
};
name();
store.subscribe((now, before) => { if (now.font !== before.font || now.name !== before.name) name(); });
const dl = download(store);

const fonts = fontList(store, catalog, () => opener.choose());
// A first visit starts in the font list, as choosing a font comes first; once My fonts holds one, there.
const tabs = drawerTabs([
  { id: "mine", label: t("drawer.mine"), icon: h("span", { class: "icon icon-mine", "aria-hidden": "true" }), panel: mine.view, shown: mine.render },
  { id: "fonts", label: t("drawer.fonts"), icon: h("span", { class: "icon-text", "aria-hidden": "true" }, "Aa"), panel: fonts },
], mine.count() > 0 ? "mine" : "fonts");

const canvas = preview(store, links.banner);
dropFiles(canvas, (file) => void opener.openFile(file));

// Undo starts after the page opened its font, so the opened state is where it stops.
const adjust = adjustPanel(store, catalog.fonts, undoControls(store));
watchKeys();
// Theme and language sit at the drawer's foot; on a phone, beside the drawer's tabs, on the first screen (design S8 V5).
const theme = themeMenu(), language = languageMenu(store, mine);
const foot = h("div", { class: "drawer-foot" }, helpMenu(), theme, language), tools = h("div", { class: "drawer-tools" });
const phone = matchMedia("(max-width: 760px)");
const place = () => (phone.matches ? tools : foot).append(theme, language);
phone.addEventListener("change", place);
place();
// On a phone the list covers most of the screen, so picking a font folds it and the sample shows.
for (const list of [fonts, mine.view]) list.addEventListener("click", (e) => {
  if ((e.target as Element).closest(".font-item, .mine-item")) tabs.fold();
});
document.getElementById("app")!.replaceChildren(
  skipLink(adjust.focusSliders),
  h("header", { class: "app-bar" }, docName, h("span", { class: "bar-end" }, copyLinkButton(store), dl.button)),
  h("div", { class: "workspace" }, h("div", { class: "drawer-column" }, h("div", { class: "drawer-head" }, tabs.bar, tools), mine.view, fonts, storeBadge(), foot), canvas, adjust.el),
  dl.panel,
);

// Keeps the app's files so it opens without a network, as the installed app must (sw.ts). Without it
// (the dev server, an old browser) the app works the same, online only.
navigator.serviceWorker?.register("/sw.js").catch(() => {});
