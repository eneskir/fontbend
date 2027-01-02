import type { Page } from "../core/pdf";
import { SAMPLES, type SampleId } from "../core/samples";
import { CHAR_GROUPS, PAPERS, SHEET_PARTS, tableCodes, type PaperId, type SheetPart, type SheetText } from "../core/sheet";
import { LANGUAGE_LETTERS, subsetCodePoints } from "../core/subsets";
import { currentLang, num, t, type Key } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import type { MadeSheet, SheetRequest } from "./sheet.worker";

const KEY = "fontbend.sheet";
type Choice = { paper: PaperId; parts: readonly SheetPart[]; every: boolean };

/** What was picked last, kept in this browser; paper follows the place at first. */
function savedChoice(): Choice {
  let v: Partial<Record<keyof Choice, unknown>> = {};
  try { v = (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as typeof v; } catch { /* the first ones */ }
  const parts = Array.isArray(v.parts) ? SHEET_PARTS.filter((p) => (v.parts as unknown[]).includes(p)) : [];
  return { paper: v.paper === "a4" || v.paper === "letter" ? v.paper : /-(US|CA|MX|PH|CL|CO)$/i.test(navigator.language) ? "letter" : "a4", parts: parts.length ? parts : SHEET_PARTS, every: v.every === true };
}

/** The samples whose paragraph is running text of a language. */
const PASSAGES = (Object.keys(SAMPLES) as SampleId[]).filter((id) => SAMPLES[id].source);

type Maker = {
  /** The user's font as a file with every axis at the slider's value, and every letter the font has. */
  readonly make: () => Promise<Uint8Array>;
  /** The font as it is among the other weights and italics of its family, each holding the letters of `text`. */
  readonly members: (text: string) => Promise<{ name: string; font: Uint8Array }[]>;
  readonly hasMembers: () => boolean;
  readonly label: () => Promise<Uint8Array | null>;
  readonly family: () => string;
  readonly stem: () => string;
  readonly failText: (error: unknown) => string;
  /** The font's characters; null until they are read. */
  readonly chars: () => ReadonlySet<number> | null;
  readonly save: (blob: Blob, name: string) => void;
  readonly size: (bytes: number) => string;
  readonly sheet: (request: Omit<SheetRequest, "id">) => Promise<MadeSheet>;
};

/** The Download window's PDF tab: pages that show the font to a client or a printer (core/sheet), and the first of them on screen. */
export function sheetPanel(store: Store, maker: Maker): { el: HTMLElement; show: () => void; hide: () => void; changed: (remake: boolean) => void } {
  let choice = savedChoice();
  let main: Uint8Array | null = null, label: Uint8Array | null = null;
  let members: { text: string; fonts: { name: string; font: Uint8Array }[] } | null = null;
  let made: MadeSheet | null = null;
  let at = 0, job = 0, timer = 0;

  const canvas = h("canvas", { class: "picture-canvas sheet-canvas", role: "img" });
  const back = h("button", { class: "text-button sheet-turn", type: "button", "aria-label": t("sheet.back"), onclick: () => turn(-1) }, "←"), next = h("button", { class: "text-button sheet-turn", type: "button", "aria-label": t("sheet.next"), onclick: () => turn(1) }, "→");
  const count = h("p", { class: "meta", role: "status" });
  const pager = h("div", { class: "sheet-pager" }, back, count, next);

  const pick = (now: Partial<Choice>) => {
    choice = { ...choice, ...now };
    try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* kept until the page closes */ }
    sync();
    void lay();
  };
  const box = (text: string, on: () => boolean, onpick: (on: boolean) => void) => {
    const input = h("input", { type: "checkbox", class: "check", onchange: () => onpick(input.checked) }) as HTMLInputElement, name = h("span", { class: "option-name" }, text);
    return { input, name, el: h("label", { class: "option-row" }, input, name), sync: () => { input.checked = on(); } };
  };
  const parts = SHEET_PARTS.map((part) => ({ part, ...box(t(`sheet.${part}`), () => choice.parts.includes(part), (on) => pick({ parts: SHEET_PARTS.filter((p) => (p === part ? on : choice.parts.includes(p))) })) }));
  const every = box("", () => choice.every, (on) => pick({ every: on }));
  every.el.classList.add("sheet-every");
  const paper = h("select", { class: "input", id: "sheet-paper", onchange: () => pick({ paper: paper.value as PaperId }) }, ...(Object.keys(PAPERS) as PaperId[]).map((id) => h("option", { value: id }, t(`sheet.paper.${id}`)))) as HTMLSelectElement;

  const progress = h("div", { class: "download-progress", hidden: true }, h("div", { class: "progress-bar" }), h("p", { class: "meta" }, t("sheet.making")));
  const errorText = h("p", { class: "meta" });
  const notice = h("div", { class: "notice", role: "alert", hidden: true }, h("p", { class: "label notice-title" }, t("sheet.failed")), errorText,
    h("div", { class: "notice-actions" }, h("button", { class: "text-button", type: "button", onclick: () => { main = members = null; void lay(); } }, t("common.tryAgain"))));
  const size = h("span", { class: "button-size" });
  const save = h("button", { class: "primary-button is-wide", type: "button", disabled: true, onclick: () => { if (made) maker.save(new Blob([made.pdf as BlobPart], { type: "application/pdf" }), `${maker.stem()}.pdf`); } }, h("span", {}, t("sheet.save")), size);
  const el = h("div", { class: "download-main picture-main", id: "download-sheet", role: "tabpanel", "aria-labelledby": "download-tab-sheet", hidden: true },
    h("div", { class: "download-body" }, h("div", { class: "picture-frame sheet-frame" }, canvas, pager),
      h("fieldset", { class: "download-field picture-field" }, h("legend", { class: "meta" }, t("sheet.pages")), h("div", { class: "option-list" }, ...parts.map((p) => p.el), every.el)),
      h("div", { class: "download-field" }, h("label", { class: "meta", for: "sheet-paper" }, t("sheet.paper")), h("span", { class: "select-field" }, paper))),
    h("div", { class: "download-foot" }, progress, notice, save));

  /** The table's characters: those of Western text and the sample's language, or every one the font has. */
  const codes = (all: boolean) => {
    const set = maker.chars(), own = LANGUAGE_LETTERS[SAMPLES[store.get().sample].lang]?.letters ?? [];
    if (!set) return [];
    const common = new Set([...subsetCodePoints("western-turkish")!, ...own.map((c) => c.codePointAt(0)!)]), few = tableCodes([...set].filter((c) => common.has(c)));
    return all || !few.length ? tableCodes(set) : few;
  };
  const sync = () => {
    for (const p of parts) { p.sync(); p.input.disabled = p.input.checked && choice.parts.length === 1; if (p.part === "family") p.el.hidden = !maker.hasMembers(); }
    every.sync();
    const all = codes(true).length;
    every.name.textContent = t("sheet.every", { n: num(all) });
    every.el.hidden = !choice.parts.includes("characters") || all <= codes(false).length;
    paper.value = choice.paper;
  };

  const text = (): SheetText => {
    const s = store.get(), sample = SAMPLES[s.sample].source ? s.sample : "pangram", names = new Intl.DisplayNames([currentLang()], { type: "language" });
    const passage = (id: SampleId) => { const { lang, paragraph } = SAMPLES[id], name = names.of(lang) ?? lang; return { name: name.charAt(0).toLocaleUpperCase(currentLang()) + name.slice(1), lang, text: paragraph }; };
    return {
      paper: choice.paper, parts: choice.parts, family: maker.family(), line: (s.text ?? SAMPLES[s.sample].line).replace(/\s+/g, " ").trim(), passage: passage(sample),
      others: PASSAGES.filter((id) => id !== sample).map(passage), codes: codes(choice.every),
      titles: Object.fromEntries([...SHEET_PARTS, ...CHAR_GROUPS].map((k) => [k, t(`sheet.${k}` as Key)])) as SheetText["titles"],
    };
  };

  function draw() {
    const page: Page | undefined = made?.pages[at];
    pager.hidden = !made || made.pages.length < 2;
    if (!made || !page) return;
    const { width, height } = PAPERS[choice.paper], ctx = canvas.getContext("2d")!, k = 2 * Math.min(2, devicePixelRatio);
    canvas.width = Math.round(width * k); canvas.height = Math.round(height * k);
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const grey = (v: number) => { const c = Math.round(v * 255); return `rgb(${c} ${c} ${c})`; };
    for (const b of page.bars) { ctx.fillStyle = grey(b.grey); ctx.fillRect(b.x * k, b.y * k, b.width * k, Math.max(1, b.height * k)); }
    for (const r of page.runs) {
      const { em, paths } = made.letters[r.font]!, unit = (r.size / em) * k;
      ctx.fillStyle = grey(r.grey ?? 0);
      for (const g of r.glyphs) {
        const d = paths[g.gid];
        if (!d) continue;
        ctx.setTransform(unit, 0, 0, -unit, r.x * k + g.x * unit, r.y * k - g.y * unit);
        ctx.fill(new Path2D(d));
      }
      ctx.resetTransform();
    }
    back.toggleAttribute("disabled", at === 0);
    next.toggleAttribute("disabled", at === made.pages.length - 1);
    count.textContent = t("sheet.page", { n: at + 1, total: made.pages.length });
    canvas.setAttribute("aria-label", count.textContent);
  }
  const turn = (by: number) => { at = Math.max(0, Math.min((made?.pages.length ?? 1) - 1, at + by)); draw(); };

  /** Makes the fonts that are missing, then lays the pages out. */
  async function lay() {
    const id = ++job;
    clearTimeout(timer);
    progress.hidden = false; notice.hidden = true; save.disabled = true; size.textContent = "";
    try {
      // Kept only if it is still asked for: another font may have been picked meanwhile.
      const font = main ?? await maker.make();
      if (id !== job) return;
      main = font;
      const small = label ?? (await maker.label()) ?? font;
      if (id !== job) return;
      label = small;
      const s = text(), words = `${s.line} ${s.passage.text}`;
      if (s.parts.includes("family") && maker.hasMembers() && members?.text !== words) { const fonts = await maker.members(words); if (id !== job) return; members = { text: words, fonts }; }
      const sheet = await maker.sheet({ fonts: { main, label, members: s.parts.includes("family") && maker.hasMembers() ? members!.fonts : [] }, text: s });
      if (id !== job) return;
      made = sheet;
      at = Math.min(at, Math.max(0, sheet.pages.length - 1));
      progress.hidden = true;
      save.disabled = !sheet.pages.length;
      size.textContent = maker.size(sheet.pdf.length);
      draw();
    } catch (error) {
      if (id !== job) return;
      progress.hidden = true; notice.hidden = false;
      errorText.textContent = maker.failText(error);
    }
  }

  const stop = () => { clearTimeout(timer); job++; };
  return {
    el,
    show: () => { el.hidden = false; main = members = null; sync(); void lay(); },
    hide: () => { el.hidden = true; stop(); },
    // Moving a slider remakes the fonts after a short pause, as in the other tabs.
    changed: (again) => {
      sync();
      stop();
      if (again) main = members = null;
      progress.hidden = false; save.disabled = true;
      timer = window.setTimeout(() => void lay(), 250);
    },
  };
}
