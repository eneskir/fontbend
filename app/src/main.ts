import "./styles.css";
import data from "./catalog.json";
import ownFonts from "./own.json";
import drawnBreaks from "./drawnBreaks.json";
import { parseCatalog, type CatalogFont } from "./core/catalog";
import { withOwnFonts } from "./core/library";
import { marksOf, sameWork, selectFont, setKit, startEditing, startFont, withAbout, withMarks, withShapes } from "./core/editor";
import { KIT } from "./core/kit";
import { createStore, pausable } from "./store";
import { adjustPanel } from "./ui/adjust";
import { gapNote } from "./ui/gapNote";
import { skipLink, watchKeys } from "./ui/keys";
import { h } from "./ui/dom";
import { leftToFix } from "./ui/doctor";
import { docName } from "./ui/docName";
import { download } from "./ui/download";
import { drawerTabs } from "./ui/drawer";
import { fontList } from "./ui/fontList";
import { rightsSign } from "./ui/sale";
import { myFonts, storedLinks } from "./ui/myFonts";
import { dropFiles, fileOpener } from "./ui/open";
import { allFonts, fileOf, restoreFonts } from "./ui/opened";
import { dropFiles as dropKept } from "./ui/keptFiles";
import { linkFonts, openLink } from "./core/link";
import { NO_MARKS } from "./core/marks";
import { withLocalFont } from "./core/project";
import { entryState } from "./core/recent";
import { setDonors } from "./ui/faces";
import { preview } from "./ui/preview";
import { startScreen, startSeen } from "./ui/start";
import { createBackdrop } from "./ui/backdrop";
import { createDesk } from "./ui/desk";
import { drawView } from "./ui/drawView";
import { letterList } from "./ui/letterList";
import { liveLink } from "./ui/live";
import { letterPanel } from "./ui/letterPanel";
import { copyLinkButton, goneText, sharedLinks } from "./ui/share";
import { languageMenu } from "./ui/language";
import { carried, comeBack, leavePage, pageLink } from "./ui/page";
import { donorFonts, knowFonts } from "./ui/library";
import { themeMenu } from "./ui/theme";
import { undoControls } from "./ui/undo";
import { compactBar } from "./ui/appBar";
import { loupe } from "./ui/loupe";
import { footShelf } from "./ui/footShelf";
import { helpMenu, storeButton } from "./ui/help";
import { LANG_SAMPLE } from "./core/samples";
import { BLANK_HEIGHTS, BLANK_SHA256 } from "./core/blank";
import { handwritingRow } from "./ui/handwriting";
import { asOpened } from "./ui/asOpened";
import { currentLang, t } from "./i18n";

const catalog = withOwnFonts(parseCatalog(data, drawnBreaks), ownFonts);
// A link, a language change or My fonts may go on from a font of the library, which has to be here first; else it comes once the page is up.
await knowFonts(catalog, [location.hash.slice(1), ...pageLink(), ...storedLinks()]);
setDonors(() => donorFonts(catalog));
const store = createStore(startEditing(catalog.fonts[0]!, LANG_SAMPLE[currentLang()]));
// An opened file goes on where its latest entry in My fonts left off, shown there; else it starts
// fresh, shown in the font list.
const opened = asOpened(store);
let projects = 0;
const fileOpened = (font: CatalogFont) => {
  if (mine.openFor(font.local!.sha256)) tabs.select("mine");
  else { store.update((s) => selectFont(s, font)); tabs.select("fonts"); }
};
const opener = fileOpener(catalog, fileOpened, () => {
  // The start screen makes room for what the file says of itself, on a phone too, where the drawer is folded.
  if (welcome.open()) { welcome.hide(); tabs.unfold(); }
  tabs.select("mine");
}, (p, font) => { const turn = ++projects, before = store.get(); void knowFonts(catalog, [p.link]).then(() => {
  // Another project, or another font, was opened while this one's fonts came.
  if (turn !== projects || !sameWork(store.get(), before)) return;
  // A project goes on as a new entry in My fonts, with its own name, sample, text and size.
  const { state, opened: how } = openLink(allFonts(catalog), font?.local ? withLocalFont(p.link, font.local.sha256) : p.link);
  // Its font did not come: nothing opens in its place.
  if (how.kind !== "shared" && how.kind !== "older") { const name = p.name ?? linkFonts(p.link)[0] ?? "Fontbend"; return opener.tell(name, t("build.fontFailed", { family: name })); }
  mine.detach();
  store.update(() => ({ ...withAbout(withMarks(withShapes(state, p.shapes), p.marks ?? NO_MARKS), p.about ?? undefined), name: p.name, sample: p.sample, text: p.text, size: p.size }));
  if (p.download) dl.choose(p.download);
  if (p.versions.length) mine.setVersions(p.versions.map((v) => ({ ...v, link: font?.local ? withLocalFont(v.link, font.local.sha256) : v.link })));
  opened.mark();
  // What it lost is said where its file was named.
  if (how.kind === "older") opener.tell(p.name ?? state.font.family, goneText(how.skipped, state.font.family));
  else tabs.select("fonts");
}); }, { left: () => leftToFix(store.get()), show: () => dl.openFaults() });
// A blank alphabet starts as a new entry of My fonts, on its first letter in the Draw view.
const startBlank = () => opener.addBlank().then((font) => { mine.detach(); store.update((s) => startFont(s, font)); tabs.select("fonts"); desk.open("a"); openDraw(); if (!narrow.matches) tabs.select("letters"); scrollTo(0, 0); });
// An alphabet made from numbers (core/kit) starts beside its sliders in the Adjust panel.
const startAlphabet = () => void opener.addBlank().then((font) => { mine.detach(); store.update((s) => setKit(startFont(s, font), KIT)); tabs.select("fonts"); closeDraw(); });
const mine = myFonts(store, catalog, () => tabs.select("fonts", true), (id) => opener.choose(id ? (font) => { if (!mine.openId(id)) fileOpened(font); } : undefined), () => void startBlank(), startAlphabet, opener.status, () => opened.mark());
const links = sharedLinks(store, catalog, mine);
// A shared link wins, then the page as it was left, else the latest font in My fonts comes back; all
// before anything is drawn, so no font is fetched for nothing.
let first = false;
const start = () => {
  if (links.open()) return;
  // A new language reloads the page: the start screen comes back in it.
  first = carried ? carried.start === true : !startSeen() && !mine.any();
  if (!comeBack(store, catalog, mine)) mine.openLatest();
  opened.mark();
};
// The blank alphabet is made again first when an entry or the link was made from it, and the font file the page goes on
// from opens again, which take a moment; the other files of My fonts follow.
const files = mine.files(), needed = [...[location.hash.slice(1), ...pageLink()].flatMap((link) => fileOf(link) ?? []), ...files.slice(0, 1)];
const waits = [...(mine.uses(BLANK_SHA256) || [location.href, ...pageLink()].some((link) => link.includes(BLANK_SHA256)) ? [opener.addBlank()] : []), ...(needed.length ? [restoreFonts(needed, catalog)] : [])];
if (waits.length) void Promise.allSettled(waits).then(() => { start(); steps.begin(); mine.render(); });
else start();
const restored = Promise.allSettled(waits).then(() => files.length ? restoreFonts(files, catalog).then(() => mine.render()) : undefined);
void restored.then(() => knowFonts(catalog, steps.links)).then(() => steps.bring(allFonts(catalog)));
if (mine.whole) void dropKept([...files, ...needed]);
leavePage(store, mine);

const dl = download(store, catalog, mine.keep, mine.versions);

const list = fontList(store, catalog, () => opener.choose()), fonts = list.el;
// A first visit starts in the font list, as choosing a font comes first; once My fonts holds one, there.
// Below 1020 px the drawer covers the sample (styles.css): it starts folded there, and folds again once a font is picked.
const narrow = matchMedia("(max-width: 1020px)");
// The Draw view: its canvas in the sample's place, its letters in the drawer, its panel in Adjust's. The parts it covers
// hear of the drawing once it closes, so the font is not made again at every step.
opened.mark();
const desk = createDesk(store, opened), backdrop = createBackdrop(), covered = pausable(store);
// Undo starts after the page opened its font, so the opened state is where it stops.
const steps = undoControls(store, (now, before) => desk.follow(now, before), desk, {
  ...mine, available: () => allFonts(catalog), get on() { return mine.on; },
  stateOf: async (v) => { await knowFonts(catalog, [v.link]); const s = entryState(allFonts(catalog), { id: "", ...v }); return s && withAbout(withMarks(s, marksOf(store.get())), store.get().settings.about); },
});
desk.subscribe(steps.show);
// Heard before My fonts and the page are kept, so the step under way goes with them.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") desk.flush(); }, true);
const openLetter = (c: string) => { desk.open(c); openDraw(); if (narrow.matches) tabs.fold(); };
const letters = letterList(desk, openLetter), panel = letterPanel(desk, backdrop, (kit) => { store.update((s) => setKit(s, kit)); closeDraw(); }, () => tabs.select("fonts", true), (say) => handwritingRow(store, async () => BLANK_HEIGHTS.capHeight!, say));
const tabs = drawerTabs([
  { id: "mine", label: t("drawer.mine"), icon: h("span", { class: "icon icon-mine", "aria-hidden": "true" }), panel: mine.view, shown: mine.render },
  { id: "fonts", label: t("drawer.fonts"), icon: h("span", { class: "icon-text", "aria-hidden": "true" }, "Aa"), panel: fonts },
  { id: "letters", label: t("drawer.letters"), icon: h("span", { class: "icon icon-draw", "aria-hidden": "true" }), panel: letters },
  { id: "history", label: t("drawer.history"), icon: h("span", { class: "icon icon-history", "aria-hidden": "true" }), panel: steps.view, shown: steps.render },
], mine.any() ? "mine" : "fonts", !narrow.matches);
if (!narrow.matches && ["mine", "fonts", "history"].includes(carried?.tab ?? "")) tabs.select(carried!.tab!);

// Draw opens the drawer's letters and goes back to the list that was there.
let listBefore = "fonts";
const { canvas, line, toolbar, status, guides, openDraw, closeDraw } = preview(covered, opened, links.banner, drawView(store, desk, backdrop, mine.full), (on) => {
  covered.pause(on);
  adjust.el.hidden = on;
  panel.hidden = !on;
  // There the drawer covers the canvas, and over the board it would leave the letter below the screen.
  if (narrow.matches) { if (on) tabs.fold(); return; }
  const open = document.querySelector('.drawer-tab[aria-selected="true"]')?.id.slice(4) ?? "fonts";
  if (on && open !== "letters") listBefore = open;
  if (on || open === "letters") tabs.select(on ? "letters" : listBefore);
}, (char) => desk.open(char));
gapNote(line.parentElement!, line, store, desk);
guides.prepend(loupe(covered));
// An AI on this computer can work on the font along with the user.
const live = liveLink(store, catalog, { mine, restored, blank: () => opener.addBlank(), apart: steps.apart, undo: () => steps.undo.click(), opened: () => { opened.mark(); tabs.select("fonts"); }, desk, openLetter });
canvas.append(live.note, live.ask, live.heard);
dropFiles(canvas, (file, others) => void opener.openFile(file, others), (folder) => void opener.openFolder(folder));
// One handle at the canvas's edge folds the drawer and brings it back; it stays where it is either way (design 19.12).
const grip = h("button", { class: "drawer-grip", type: "button", onclick: () => (tabs.bar.dataset.open === "false" ? tabs.unfold() : tabs.fold()) });
const gripLabel = () => {
  const label = t(tabs.bar.dataset.open === "false" ? "drawer.show" : "drawer.hide");
  grip.title = label;
  grip.setAttribute("aria-label", label);
  grip.setAttribute("aria-expanded", String(tabs.bar.dataset.open !== "false"));
};
gripLabel();
new MutationObserver(gripLabel).observe(tabs.bar, { attributes: true, attributeFilter: ["data-open"] });

const adjust = adjustPanel(covered, catalog);
watchKeys();
// Theme and language sit at the strip's foot; on a phone, beside the drawer's tabs, on the first screen (design S8 V5).
const theme = themeMenu(), language = languageMenu(store, mine, () => welcome.open());
// On desktop the strip stays visible beside Start. On phones Start covers it too.
const shelf = footShelf(live.button, storeButton()), column = h("div", { class: "drawer-column" });
const welcome = startScreen({
  // With the keyboard, on into the search; a finger or a mouse gets no keyboard or cursor it did not ask for.
  change: (keys) => { welcome.hide(); closeDraw(); tabs.unfold(); tabs.select("fonts", !keys); if (keys) fonts.querySelector("input")?.focus(); },
  // Its window stands by its button, so it opens once the drawer and the buttons have slid in.
  ask: live.open && (async () => {
    welcome.hide(); tabs.unfold(); shelf.unfold();
    await Promise.allSettled((column.getAnimations?.({ subtree: true }) ?? []).map((a) => a.finished));
    if (!welcome.open()) live.open!();
  }),
  draw: () => startBlank().then(welcome.hide),
  // The sheet to print and the photos of it are in the letter panel of an empty alphabet.
  write: () => startBlank().then(() => { welcome.hide(); unfoldPanel(); const row = panel.querySelector(".draw-hand")!; row.closest("details")!.open = true; row.scrollIntoView({ block: "center" }); row.querySelector<HTMLElement>(".draw-hand-buttons button")!.focus({ preventScroll: true }); }),
  find: () => { welcome.hide(); closeDraw(); tabs.unfold(); tabs.select("fonts"); list.byPicture(); },
  open: () => opener.choose(),
}, (tool) => opener.choose((font) => {
  // The file as it is, not the work once done on it, which stays in My fonts.
  mine.detach();
  store.update((s) => startFont(s, font));
  tabs.select("fonts");
  opened.mark();
  closeDraw();
  if (tool === "check") dl.openFaults();
  else if (tool === "scripts") unfoldPanel(), void adjust.openScripts().then((why) => { if (why) opener.tell(font.local!.fileName, t(`scripts.${why}`)); });
  else dl.openAt(tool);
  // The toolbar is in another place on a phone, and the window may change its size meanwhile.
}), (on) => {
  syncStrip();
  for (const el of document.querySelectorAll<HTMLElement>(".skip-link, .toolbar, .workspace > :not(.strip, .welcome)")) el.inert = on;
});
tabs.bar.addEventListener("click", (e) => {
  const tab = (e.target as Element).closest(".drawer-tab");
  if (!tab || !welcome.open()) return;
  e.stopPropagation();
  welcome.hide();
  tabs.unfold();
  tabs.select(tab.id.slice(4), true);
}, true);
dropFiles(welcome.el, (file, others) => {
  if (!file.type.startsWith("image/")) return void opener.openFile(file, others);
  welcome.hide(); tabs.unfold(); tabs.select("fonts"); list.byPicture(file);
}, (folder) => void opener.openFolder(folder));
const foot = h("div", { class: "drawer-foot" }, welcome.button, helpMenu(), theme, language), tools = h("div", { class: "drawer-tools" });
// The narrowest phones need Theme's room for the open tab's word, so it stays at the foot there.
const phone = matchMedia("(max-width: 760px)"), small = matchMedia("(max-width: 380px)");
const strip = h("nav", { class: "strip", "aria-label": t("drawer.tabs") }, h("div", { class: "drawer-head" }, tabs.bar, tools), foot);
const syncStrip = () => { strip.inert = welcome.open() && phone.matches; };
phone.addEventListener("change", syncStrip);
const place = () => {
  (phone.matches && !small.matches ? tools : foot).append(theme);
  (phone.matches ? tools : foot).append(language);
};
for (const q of [phone, small]) q.addEventListener("change", place);
place();
// Where the list covers the sample (a phone, a window under 1020 px), picking a font folds it and the sample shows.
for (const list of [fonts, mine.view]) list.addEventListener("click", (e) => {
  if (narrow.matches && !phone.matches && (e.target as Element).closest(".font-item, .mine-item, .match-font")) tabs.fold();
});
// One bar over the canvas and the panel: the document's tab, which the canvas grows out of, the sample's
// controls, Undo and Redo, then sharing and Download (design 19.12). Words give way to icons where it is short.
// Undo and Redo sit over the panel, beside sharing and Download, leaving the canvas's part of the bar to the sample's controls.
// The drawer handle's mate at the bar's other end folds the settings.
const panelGrip = h("button", { class: "drawer-grip panel-grip", type: "button", "aria-expanded": "true", onclick: () => {
  const on = document.getElementById("app")!.classList.toggle("is-panel-shut"), label = t(on ? "adjust.show" : "adjust.hide");
  panelGrip.title = label;
  panelGrip.setAttribute("aria-label", label);
  panelGrip.setAttribute("aria-expanded", String(!on));
} });
/** Brings the settings back for whatever leads into them. */
function unfoldPanel(): void { if (panelGrip.getAttribute("aria-expanded") === "false") panelGrip.click(); }
panelGrip.title = t("adjust.hide");
panelGrip.setAttribute("aria-label", t("adjust.hide"));
document.addEventListener("fontbend:sheet", () => tabs.fold());
const barEnd = h("span", { class: "bar-end" }, h("span", { class: "history" }, steps.undo, steps.redo), copyLinkButton(store), dl.button, panelGrip);
const bar = h("header", { class: "app-bar" }, grip, docName(store), toolbar, barEnd);
compactBar(bar);
// A phone's bar stays at the top of the screen with the name, Undo, Redo and Download; its row of fields scrolls away under it.
const fields = () => { if (phone.matches) bar.after(toolbar); else barEnd.before(toolbar); };
phone.addEventListener("change", fields);
// On a phone the bar and its row of fields sit above the drawer's tabs; the open list starts where the tabs end.
const tabsEnd = () => document.documentElement.style.setProperty("--tabs-end", `${Math.round(tabs.bar.getBoundingClientRect().bottom + scrollY)}px`);
if (typeof ResizeObserver !== "undefined") { const sizes = new ResizeObserver(tabsEnd); for (const row of [bar, toolbar]) sizes.observe(row); }
column.append(h("div", { class: "drawer-title" }, tabs.title), mine.view, fonts, letters, steps.view, shelf.el);
document.getElementById("app")!.replaceChildren(
  skipLink(() => { unfoldPanel(); adjust.focusSliders(); }),
  h("div", { class: "workspace" },
    strip,
    column,
    bar, h("footer", { class: "status-bar" }, status, rightsSign(store)), canvas, adjust.el, panel, welcome.el),
  dl.panel,
);
fields();
if (first) welcome.show();
if (carried?.keys) language.querySelector("button")?.focus();

// Keeps the app's files so it opens without a network, as the installed app must (sw.ts). Without it
// (the dev server, an old browser) the app works the same, online only.
navigator.serviceWorker?.register("/sw.js").catch(() => {});
