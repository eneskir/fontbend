/**
 * Find by picture, in the drawer's font list: a word in a photo or a logo, and the fonts of the list that come nearest to it,
 * their sliders already moved (core/match, in a few workers that share the fonts). The picture stays on this page.
 */
import type { Catalog, CatalogFont } from "../core/catalog";
import { selectFont, setAxis } from "../core/editor";
import { stepFor } from "../core/sliders";
import { valueList } from "../core/summary";
import { t, type Key } from "../i18n";
import type { Store } from "../store";
import { pixelsOf } from "./backdrop";
import { h } from "./dom";
import { fetchBytes } from "./faces";
import { lettersFile, libraryFonts, loadLibrary } from "./library";
import type { MatchJob, MatchNews, MatchReply, Near } from "./match.worker";
import { unpackWoff2s } from "./opened";

/** Up to this share of ink elsewhere a font is very close, then close. */
const NEAR = [0.12, 0.22] as const;
/** How many of the nearest fonts are shown. */
const SHOWN = 6;
const SVG = "http://www.w3.org/2000/svg";

type Box = { readonly l: number; readonly t: number; readonly r: number; readonly b: number };

export function matchBox(store: Store, catalog: Catalog): { readonly button: HTMLElement; readonly box: HTMLElement; readonly start: (picture?: File) => void } {
  let ready: Promise<number> | null = null, turn = 0, boxes: readonly Box[] = [], left = new Set<number>(), canvas: HTMLCanvasElement | null = null, next = 0;
  /** The workers, and how far each is with its share. Half the machine's cores, as the page goes on beside them. */
  const crew: (Worker | null)[] = Array.from({ length: Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2))) }, () => null), shares = crew.map(() => 0);
  const waiting = new Map<number, { ok: (r: MatchReply) => void; no: (e: Error) => void }>();
  const status = h("p", { class: "label match-status", role: "status", hidden: true });
  const say = (text: string) => { status.textContent = text; status.hidden = !text; };
  /** All of them stop when one does: the next picture starts them again. */
  const stopped = () => { for (const w of waiting.values()) w.no(new Error("The matching stopped")); waiting.clear(); crew.forEach((w, i) => { w?.terminate(); crew[i] = null; }); ready = null; };
  const ask = (who: number, job: MatchJob) => new Promise<MatchReply>((ok, no) => {
    let worker = crew[who]!;
    if (!worker) {
      worker = crew[who] = new Worker(new URL("./match.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<MatchReply | MatchNews>) => {
        if ("share" in e.data) { shares[who] = e.data.share; if (searching) bar.value = shares.reduce((a, b) => a + b) / shares.length; return; }
        const job = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if ("error" in e.data) job?.no(new Error(e.data.error)); else job?.ok(e.data);
      };
      worker.onerror = stopped;
    }
    const id = next++;
    waiting.set(id, { ok, no });
    worker.postMessage({ ...job, id });
  });
  const askAll = (job: MatchJob) => Promise.all(crew.map((_, who) => ask(who, job)));
  const all = () => [...catalog.fonts, ...libraryFonts()];
  /** The fonts' Latin letters with every slider, shared out among the workers once; how many fonts there are. */
  const prepare = () => ready ??= (async () => {
    // Without the library's letters the catalog's fonts are still compared, and the next picture asks for them again.
    const library = loadLibrary(catalog).then(async () => { const file = lettersFile()!, bytes = await fetchBytes(file.path); return file.of.map((l) => ({ id: l.id, bytes: bytes.slice(l.from, l.to) })); }).catch((): { id: string; bytes: Uint8Array }[] => []);
    const own = Promise.all(catalog.fonts.filter((f) => f.firstLook).map(async (f) => ({ id: f.id, bytes: await fetchBytes(f.firstLook!.path) })));
    const more = await library, small = [...await own, ...more], bytes = await unpackWoff2s(small.map((f) => f.bytes)), known = new Map(all().map((f) => [f.id, f]));
    const fonts = small.map((f, i) => ({ id: f.id, axes: known.get(f.id)!.axes, bytes: bytes[i]! }));
    await Promise.all(crew.map((_, who) => ask(who, { widths: bytes[0]!, fonts: fonts.filter((_, i) => i % crew.length === who) })));
    if (!more.length) ready = null;
    return fonts.length;
  })().catch((e: unknown) => { ready = null; throw e; });

  const file = h("input", { type: "file", accept: "image/*,.svg", hidden: true });
  const choose = h("button", { class: "secondary-button", type: "button", onclick: () => file.click() }, h("span", { class: "icon icon-picture", "aria-hidden": "true" }), t("match.choose"));
  const picture = h("div", { class: "match-picture", hidden: true });
  const says = h("input", { class: "field", type: "text", maxLength: 40, spellcheck: false, autocomplete: "off", "aria-label": t("match.says"), placeholder: t("match.says") });
  const find = h("button", { class: "primary-button", type: "submit" }, t("match.find"));
  const bar = h("progress", { max: 1, value: 0, hidden: true, "aria-label": t("match.open") });
  const form = h("form", { class: "match-form", hidden: true }, h("p", { class: "meta" }, t("match.boxes")), says, find);
  const hint = h("p", { class: "meta" }), list = h("ul", { class: "match-list" }), results = h("div", { class: "match-results", hidden: true }, h("h4", { class: "meta" }, t("match.results")), list, hint);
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
      const { canvas: drawn, gray } = await pixelsOf(blob), [reply] = await askAll({ read: gray });
      if (mine !== turn || !reply || !("boxes" in reply)) return;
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

  const fontOf = (near: Near): CatalogFont => all().find((f) => f.id === near.id)!;
  /** The values of a font found, each on its slider's step. */
  const settingsOf = (near: Near) => Object.fromEntries(Object.entries(near.values).map(([tag, v]) => {
    const axis = fontOf(near).axes.find((a) => a.tag === tag)!, step = stepFor(axis);
    return [tag, axis.default + Math.round((v - axis.default) / step) * step];
  }));
  const pick = (near: Near) => {
    const font = fontOf(near);
    store.update((s) => Object.entries(settingsOf(near)).reduce((state, [tag, v]) => setAxis(state, tag, v), selectFont(s, font)));
    for (const b of list.querySelectorAll("button")) b.toggleAttribute("aria-current", b.dataset.id === near.id);
  };
  const row = (near: Near) => {
    const font = fontOf(near), svg = document.createElementNS(SVG, "svg"), word = document.createElementNS(SVG, "path"), how: Key = near.off < NEAR[0] ? "match.veryClose" : near.off < NEAR[1] ? "match.close" : "match.alike";
    svg.setAttribute("viewBox", `0 -960 ${Math.max(1, Math.round(near.width))} 1240`);
    svg.setAttribute("preserveAspectRatio", "xMinYMid meet");
    svg.setAttribute("aria-hidden", "true");
    word.setAttribute("d", near.path);
    svg.append(word);
    const far = Object.entries(settingsOf(near)).filter(([tag, v]) => { const a = font.axes.find((x) => x.tag === tag)!; return Math.abs(v - a.default) > (a.max - a.min) / 100; });
    const moved = valueList(font, Object.fromEntries(far)).slice(0, 3).join(", ");
    return h("li", {}, h("button", { class: "match-font", type: "button", "data-id": near.id, onclick: () => pick(near) }, svg, h("span", {}, h("b", {}, font.family), ` ${t(how)}`), h("span", { class: "meta" }, moved || t("match.asDesigned"))));
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (searching) return;
    const text = says.value.trim(), mine = turn;
    if (left.size === boxes.length) return say(t("match.allOut"));
    if (!text) { say(t("match.sayFirst")); return says.focus(); }
    searching = true;
    find.disabled = true;
    results.hidden = true;
    bar.value = 0; bar.hidden = false;
    shares.fill(0);
    say(t("match.finding", { n: catalog.fonts.length + (lettersFile()?.of.length ?? 0) }));
    try {
      const n = await prepare();
      if (mine === turn) say(t("match.finding", { n }));
      const near = (await askAll({ says: text, out: [...left] })).flatMap((r) => ("near" in r ? r.near : [])).sort((a, b) => a.off - b.off).slice(0, SHOWN);
      if (mine !== turn) return;
      hint.textContent = t("match.hint", { n });
      list.replaceChildren(...near.map(row));
      results.hidden = near.length === 0;
      say(near.length ? "" : t("match.none"));
      if (near.length) results.scrollIntoView({ block: "nearest", behavior: "smooth" });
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
