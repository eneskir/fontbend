/**
 * The handwriting template printed from the page itself, and photos of it read in a worker (core/handwriting).
 */
import { charName } from "../core/draw";
import { HAND_LANGS, HAND_TIMES, handPages, type HandTimes } from "../core/handSheets";
import { grayOf, MAX_SIDE, templateSvg, type PageRead } from "../core/handwriting";
import type { Drawings } from "../core/draw";
import { sameWork, setHandwriting } from "../core/editor";
import { currentLang, num, t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import type { HandReply, HandRequest } from "./hand.worker";

/** Prints a language's template: the page shows only its pages while the print dialog is open. */
function printTemplate(lang: string, times: HandTimes): void {
  const sheet = document.createElement("div");
  sheet.className = "print-sheet";
  sheet.innerHTML = handPages(lang, times).map((_, i) => `<div class="print-page">${templateSvg(lang, times, i, t("hand.sheetTitle"), t("hand.sheetHint"))}</div>`).join("");
  document.body.append(sheet);
  window.addEventListener("afterprint", () => sheet.remove(), { once: true });
  window.print();
}

/** A photo or scan of a template page, read for a font whose cap height is `cap` thousandths of an em. */
export async function readPhoto(file: File, cap: number): Promise<PageRead> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height), context = canvas.getContext("2d")!;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const image = grayOf(context.getImageData(0, 0, width, height).data, width, height);
  const worker = new Worker(new URL("./hand.worker.ts", import.meta.url), { type: "module" });
  try {
    const reply = await new Promise<HandReply>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<HandReply>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage({ id: 0, image, cap } satisfies HandRequest, [image.data.buffer]);
    });
    if ("error" in reply) throw new Error(reply.error);
    return reply.read;
  } finally {
    worker.terminate();
  }
}

const KEY = "fontbend.handSheet";
/** The language and the samples picked last; at first the interface's language, and each letter once. */
function lastPick(): { lang: string; times: HandTimes } {
  let kept: { lang?: unknown; times?: unknown } = {};
  try { kept = (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as typeof kept; } catch { /* the first ones */ }
  // A language without sheets of its own gets the English ones, and the list says so.
  return { lang: [kept.lang, currentLang()].flatMap((lang) => HAND_LANGS.find((l) => l === lang) ?? [])[0] ?? "en", times: HAND_TIMES.find((n) => n === kept.times) ?? 1 };
}
/** The languages by their names in the interface's language. */
function languageOptions(): HTMLElement[] {
  const names = new Intl.DisplayNames([currentLang()], { type: "language" });
  return HAND_LANGS.map((code) => { const name = names.of(code === "nb" ? "no" : code) ?? code; return { code, name: name.slice(0, 1).toLocaleUpperCase(currentLang()) + name.slice(1) }; })
    .sort((a, b) => a.name.localeCompare(b.name, currentLang())).map(({ code, name }) => h("option", { value: code }, name));
}

/** The template to print, and photos of its pages, each character to its slot. `capOf`: the font's cap height; `say` hears how it went. */
export function handwritingRow(store: Store, capOf: () => Promise<number>, say: (text: string) => void): HTMLElement {
  const file = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true }) as HTMLInputElement;
  const take = async (files: readonly File[]) => {
    const before = store.get(), cap = await capOf(), drawn: Record<string, Drawings[string]> = {}, notes: string[] = [], touching: string[] = [], twice = new Set<string>();
    for (const f of files) {
      say(t("hand.reading", { file: f.name }));
      try {
        const read = await readPhoto(f, cap);
        if (!read.ok) { notes.push(t(`hand.${read.problem}`, { file: f.name })); continue; }
        for (const c of Object.keys(read.outlines)) if (c in drawn) twice.add(c);
        Object.assign(drawn, read.outlines);
        touching.push(...read.touching);
      } catch {
        notes.push(t("hand.failed", { file: f.name }));
      }
    }
    // Another font opened while they were read has no place for them.
    if (!sameWork(store.get(), before)) return say("");
    const n = Object.keys(drawn).length;
    if (n || !notes.length) notes.unshift(t("hand.done", { n: num(n) }));
    if (touching.length) notes.push(t("hand.touching", { chars: touching.map(charName).join(" ") }));
    if (twice.size) notes.push(t("draw.twice", { chars: [...twice].map(charName).join(" ") }));
    say(notes.join(" "));
    if (n) store.update((st) => setHandwriting(st, drawn));
  };
  file.addEventListener("change", () => { const f = [...(file.files ?? [])]; if (f.length) void take(f); });
  const pick = lastPick();
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pick)); } catch { /* kept until the page closes */ } };
  const lang = h("select", { class: "input", onchange: () => { pick.lang = lang.value; keep(); } }, ...languageOptions()) as HTMLSelectElement;
  const times = h("select", { class: "input", onchange: () => { pick.times = Number(times.value) as HandTimes; keep(); } }, ...HAND_TIMES.map((n) => h("option", { value: String(n) }, num(n)))) as HTMLSelectElement;
  lang.value = pick.lang;
  times.value = String(pick.times);
  const field = (label: string, select: HTMLElement) => h("label", { class: "download-field" }, h("span", { class: "meta" }, label), h("span", { class: "select-field" }, select));
  return h("div", { class: "draw-hand" },
    h("h3", { class: "label" }, t("category.handwriting")),
    h("div", { class: "draw-hand-fields" }, field(t("language.title"), lang), field(t("hand.times"), times)),
    h("div", { class: "draw-hand-buttons" },
      h("button", { class: "text-button", type: "button", onclick: () => printTemplate(pick.lang, pick.times) }, t("hand.print")),
      h("button", { class: "text-button", type: "button", onclick: () => { file.value = ""; file.click(); } }, t("hand.photo"))),
    file);
}
