/**
 * Find by picture, in the drawer's font list: a word in a photo or a logo, and the catalog's fonts that come nearest to it,
 * their sliders already moved (core/match, in a worker). The picture stays on this page.
 */
import type { Catalog } from "../core/catalog";
import { selectFont, setAxis } from "../core/editor";
import { axisLabel, shownValue, stepFor } from "../core/sliders";
import { t, type Key } from "../i18n";
import type { Store } from "../store";
import { pixelsOf } from "./backdrop";
import { h } from "./dom";
import { fetchBytes } from "./faces";
import type { MatchJob, MatchNews, MatchReply, Near } from "./match.worker";
import { unpackWoff2 } from "./opened";

/** Up to this share of ink elsewhere a font is very close, then close. */
const NEAR = [0.12, 0.22] as const;
const SVG = "http://www.w3.org/2000/svg";

type Box = { readonly l: number; readonly t: number; readonly r: number; readonly b: number };

export function matchBox(store: Store, catalog: Catalog): { readonly button: HTMLElement; readonly box: HTMLElement; readonly start: (picture?: File) => void } {
  let worker: Worker | null = null, ready: Promise<void> | null = null, turn = 0, boxes: readonly Box[] = [], left = new Set<number>(), canvas: HTMLCanvasElement | null = null, next = 0;
  const waiting = new Map<number, { ok: (r: MatchReply) => void; no: (e: Error) => void }>();
  const status = h("p", { class: "label match-status", role: "status", hidden: true });
  const say = (text: string) => { status.textContent = text; status.hidden = !text; };
  const ask = (job: MatchJob, transfer: Transferable[] = []) => new Promise<MatchReply>((ok, no) => {
    if (!worker) {
      worker = new Worker(new URL("./match.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<MatchReply | MatchNews>) => {
        if ("share" in e.data) { if (searching) bar.value = e.data.share; return; }
        const job = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if ("error" in e.data) job?.no(new Error(e.data.error)); else job?.ok(e.data);
      };
      worker.onerror = () => { for (const w of waiting.values()) w.no(new Error("The matching stopped")); waiting.clear(); worker?.terminate(); worker = null; ready = null; };
    }
    const id = next++;
    waiting.set(id, { ok, no });
    worker.postMessage({ ...job, id }, transfer);
  });
  /** The fonts' small files, which hold every slider for the Latin letters, sent to the worker once. */
  const prepare = () => ready ??= Promise.all(catalog.fonts.filter((f) => f.firstLook).map(async (f) => ({ id: f.id, axes: f.axes, bytes: await unpackWoff2(await fetchBytes(f.firstLook!.path)) })))
    .then((fonts) => ask({ fonts })).then(() => {}, (e: unknown) => { ready = null; throw e; });

  const file = h("input", { type: "file", accept: "image/*,.svg", hidden: true });
  const choose = h("button", { class: "secondary-button", type: "button", onclick: () => file.click() }, h("span", { class: "icon icon-picture", "aria-hidden": "true" }), t("match.choose"));
  const picture = h("div", { class: "match-picture", hidden: true });
  const says = h("input", { class: "field", type: "text", maxLength: 40, spellcheck: false, autocomplete: "off", "aria-label": t("match.says"), placeholder: t("match.says") });
  const find = h("button", { class: "primary-button", type: "submit" }, t("match.find"));
  const bar = h("progress", { max: 1, value: 0, hidden: true, "aria-label": t("match.finding", { n: catalog.fonts.length }) });
  const form = h("form", { class: "match-form", hidden: true }, h("p", { class: "meta" }, t("match.boxes")), says, find);
  const list = h("ul", { class: "match-list" }), results = h("div", { class: "match-results", hidden: true }, h("h4", { class: "meta" }, t("match.results")), list, h("p", { class: "meta" }, t("match.hint", { n: catalog.fonts.length })));
  const box = h("section", { class: "match", hidden: true, id: "match-box", "aria-label": t("match.open") }, h("p", { class: "meta" }, t("match.note")), choose, file, picture, form, bar, status, results);
  let searching = false;

  /** The picture with a frame around each letter found; one left out is crossed through. */
  const draw = () => {
    if (!canvas) return;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${canvas.width} ${canvas.height}`);
    boxes.forEach((b, i) => {
      const g = document.createElementNS(SVG, "g"), rect = document.createElementNS(SVG, "rect"), name = document.createElementNS(SVG, "title"), out = left.has(i);
      for (const [k, v] of Object.entries({ x: b.l - 2, y: b.t - 2, width: b.r - b.l + 4, height: b.b - b.t + 4 })) rect.setAttribute(k, String(v));
      g.setAttribute("role", "checkbox"); g.setAttribute("tabindex", "0"); g.setAttribute("aria-checked", String(!out)); g.setAttribute("aria-label", t("match.shape", { n: i + 1 }));
      name.textContent = t(out ? "match.putBack" : "match.leaveOut");
      g.append(rect, name);
      if (out) { const line = document.createElementNS(SVG, "path"); line.setAttribute("d", `M${b.l} ${b.t}L${b.r} ${b.b}`); g.append(line); }
      const flip = () => { if (searching) return; if (!left.delete(i)) left.add(i); draw(); (picture.querySelectorAll<SVGElement>("g")[i])?.focus(); };
      g.addEventListener("click", flip);
      g.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); flip(); } });
      svg.append(g);
    });
    picture.replaceChildren(canvas, svg);
  };

  const open = async (blob: Blob) => {
    const mine = ++turn;
    results.hidden = true;
    say(t("desk.pictureReading"));
    prepare().catch(() => {}); // the search asks again and says so
    try {
      const { canvas: drawn, gray } = await pixelsOf(blob), reply = await ask({ read: gray }, [gray.data.buffer as ArrayBuffer]);
      if (mine !== turn || !("boxes" in reply)) return;
      canvas = drawn; boxes = reply.boxes; left = new Set();
      draw();
      picture.hidden = false;
      form.hidden = boxes.length === 0;
      choose.lastChild!.textContent = t("match.another");
      say(boxes.length ? "" : t("match.blank"));
      says.value = "";
      if (boxes.length) says.focus();
    } catch { if (mine === turn) say(t("desk.pictureFailed")); }
  };

  const pick = (near: Near) => {
    const font = catalog.fonts.find((f) => f.id === near.id)!;
    store.update((s) => Object.entries(near.values).reduce((state, [tag, v]) => {
      const axis = font.axes.find((a) => a.tag === tag)!, step = stepFor(axis);
      return setAxis(state, tag, axis.default + Math.round((v - axis.default) / step) * step);
    }, selectFont(s, font)));
    for (const b of list.querySelectorAll("button")) b.toggleAttribute("aria-current", b.dataset.id === near.id);
  };
  const row = (near: Near) => {
    const font = catalog.fonts.find((f) => f.id === near.id)!, svg = document.createElementNS(SVG, "svg"), word = document.createElementNS(SVG, "path"), how: Key = near.off < NEAR[0] ? "match.veryClose" : near.off < NEAR[1] ? "match.close" : "match.alike";
    svg.setAttribute("viewBox", `0 -960 ${Math.max(1, Math.round(near.width))} 1240`);
    svg.setAttribute("preserveAspectRatio", "xMinYMid meet");
    svg.setAttribute("aria-hidden", "true");
    word.setAttribute("d", near.path);
    svg.append(word);
    const moved = font.axes.filter((a) => near.values[a.tag] !== undefined && Math.abs(near.values[a.tag]! - a.default) > (a.max - a.min) / 100).slice(0, 3).map((a) => `${axisLabel(a.tag)} ${shownValue(near.values[a.tag]!, a)}`).join(", ");
    return h("li", {}, h("button", { class: "match-font", type: "button", "data-id": near.id, onclick: () => pick(near) }, svg, h("span", {}, h("b", {}, font.family), ` ${t(how)}`), h("span", { class: "meta" }, moved || t("match.asDesigned"))));
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (searching) return;
    const text = says.value.trim(), mine = turn;
    if (!text || left.size === boxes.length) return says.focus();
    searching = true;
    find.disabled = true;
    results.hidden = true;
    bar.value = 0; bar.hidden = false;
    say(t("match.finding", { n: catalog.fonts.length }));
    try {
      await prepare();
      const reply = await ask({ says: text, out: [...left] });
      if (mine !== turn || !("near" in reply)) return;
      list.replaceChildren(...reply.near.map(row));
      results.hidden = reply.near.length === 0;
      say(reply.near.length ? "" : t("match.none"));
    } catch { if (mine === turn) say(t("match.failed")); } finally { searching = false; find.disabled = false; bar.hidden = true; }
  });
  file.addEventListener("change", () => { const f = file.files?.[0]; file.value = ""; if (f) void open(f); });
  const pictureOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith("image/"));
  box.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); } });
  box.addEventListener("drop", (e) => { const f = pictureOf(e.dataTransfer?.files); if (f) { e.preventDefault(); e.stopPropagation(); void open(f); } });
  document.addEventListener("paste", (e) => { const f = box.checkVisibility() ? pictureOf(e.clipboardData?.files) : undefined; if (f && !e.defaultPrevented) { e.preventDefault(); void open(f); } });

  const button = h("button", { class: "secondary-button match-open", type: "button", "aria-expanded": "false", "aria-controls": "match-box", onclick: () => { box.hidden = !box.hidden; button.setAttribute("aria-expanded", String(!box.hidden)); } }, h("span", { class: "icon icon-picture", "aria-hidden": "true" }), t("match.open"));
  /** Opens the box on a picture, or on the choice of one. */
  const start = (picture?: File) => {
    if (box.hidden) button.click();
    if (picture) void open(picture); else file.click();
    button.scrollIntoView({ block: "nearest" });
  };
  return { button, box, start };
}
