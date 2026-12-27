/**
 * The handwriting template printed from the page itself, and photos of it read in a worker (core/handwriting).
 */
import { grayOf, HAND_PAGES, templateSvg, type PageRead } from "../core/handwriting";
import type { Drawings } from "../core/draw";
import { sameWork, setDrawing } from "../core/editor";
import { num, t } from "../i18n";
import type { Store } from "../store";
import { h } from "./dom";
import type { HandReply, HandRequest } from "./hand.worker";

/** Prints the template's pages: the page shows only them while the print dialog is open. */
export function printTemplate(): void {
  const sheet = document.createElement("div");
  sheet.className = "print-sheet";
  sheet.innerHTML = HAND_PAGES.map((_, i) => `<div class="print-page">${templateSvg(i, t("hand.sheetTitle"), t("hand.sheetHint"))}</div>`).join("");
  document.body.append(sheet);
  window.addEventListener("afterprint", () => sheet.remove(), { once: true });
  window.print();
}

/** The longest side a photo is read at: about 13 pixels a millimetre on the template, enough for a 0.5 mm pen. */
const MAX_SIDE = 3200;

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

/** The template to print, and photos of its pages, each character to its slot. `capOf`: the font's cap height; `say` hears how it went. */
export function handwritingRow(store: Store, capOf: () => Promise<number>, say: (text: string) => void): HTMLElement {
  const file = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true }) as HTMLInputElement;
  const take = async (files: readonly File[]) => {
    const before = store.get(), cap = await capOf(), drawn: Record<string, Drawings[string]> = {}, notes: string[] = [], touching: string[] = [];
    for (const f of files) {
      say(t("hand.reading", { file: f.name }));
      try {
        const read = await readPhoto(f, cap);
        if (!read.ok) { notes.push(t(`hand.${read.problem}`, { file: f.name })); continue; }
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
    if (touching.length) notes.push(t("hand.touching", { chars: touching.join(" ") }));
    say(notes.join(" "));
    if (n) store.update((st) => Object.entries(drawn).reduce((acc, [c, o]) => setDrawing(acc, c, o), st));
  };
  file.addEventListener("change", () => { const f = [...(file.files ?? [])]; if (f.length) void take(f); });
  return h("div", { class: "draw-hand" },
    h("div", { class: "draw-hand-buttons" },
      h("button", { class: "text-button", type: "button", onclick: printTemplate }, t("hand.print")),
      h("button", { class: "text-button", type: "button", onclick: () => { file.value = ""; file.click(); } }, t("hand.photo"))),
    file);
}
