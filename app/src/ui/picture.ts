import { SAMPLES, typedLines } from "../core/samples";
import { fitText, GROUNDS, INKS, SHAPES, type GroundId, type Ink, type Measure, type Shape, type ShapeId } from "../core/picture";
import { t, type Key } from "../i18n";
import type { Picture } from "../core/pictureSvg";
import type { Store } from "../store";
import { h } from "./dom";

const KEY = "fontbend.picture";
type Choice = { shape: ShapeId; ground: GroundId; ink: Ink; named: boolean };

/** What was picked last, kept in this browser. */
function savedChoice(): Choice {
  let v: Partial<Record<keyof Choice, unknown>> = {};
  try { v = (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as typeof v; } catch { /* the first ones */ }
  return {
    shape: SHAPES.find((s) => s.id === v.shape)?.id ?? "square",
    ground: GROUNDS.find((g) => g.id === v.ground)?.id ?? "cream",
    ink: v.ink === "light" ? "light" : "dark",
    named: v.named === true,
  };
}

const TEXT_MAX = 200;
/** The font's name under the text: its size and the room between them, in px of the picture. */
const NAME_SIZE = 30, NAME_GAP = 48;
/** Letters are measured large, so a line's width in em is exact at every size. */
const MEASURED_AT = 1000;

/** Room for the letters' soft edge before the cut: the browser's measure of a line is a few px off either way. */
const SOFT_EDGE = 8;

/** Cuts the canvas to the pixels drawn on it. */
function cutToInk(ctx: CanvasRenderingContext2D): void {
  const { width, height } = ctx.canvas, all = ctx.getImageData(0, 0, width, height), px = new Uint32Array(all.data.buffer);
  let left = width, right = -1, top = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (px[y * width + x] === 0) continue;
    if (top < 0) top = y;
    bottom = y;
    if (x < left) left = x;
    if (x > right) right = x;
  }
  if (right < 0) return;
  ctx.canvas.width = right - left + 1;
  ctx.canvas.height = bottom - top + 1;
  ctx.putImageData(all, -left, -top);
}

type Maker = {
  /** The user's font as a file with every axis at the slider's value, and every letter the font has. */
  readonly make: () => Promise<Uint8Array>;
  readonly family: () => string;
  /** The saved file's name without its ending. */
  readonly stem: () => string;
  readonly failText: (error: unknown) => string;
  /** The letters of a text the font lacks. */
  readonly missing: (text: string) => readonly string[];
  /** The family with the boxes of an alphabet begun empty, which stand for its letters still to draw; null for any other font. */
  readonly boxes: () => string | null;
  readonly save: (blob: Blob, name: string) => void;
  readonly svg: (picture: Picture) => Promise<string | null>;
  /** The interface's font as a file, which the font's name under the text is set in; null when there is none. */
  readonly label: () => Promise<Uint8Array | null>;
};

/**
 * The Download window's Picture tab: a text in the made font as a PNG or an SVG. The canvas on show is the PNG itself,
 * drawn with the font file a download holds, so spacing, letter options and drawn letters are in it; the SVG sets the
 * same lines at the same size as outlines (core/pictureSvg).
 */
export function picturePanel(store: Store, maker: Maker): { el: HTMLElement; show: () => void; hide: () => void; changed: (remake: boolean) => void } {
  let choice = savedChoice();
  /** The picture's own text once the user types one; null follows the canvas. */
  let own: string | null = null;
  let face: FontFace | null = null;
  let file: Uint8Array | null = null;
  /** Whether `face` and `file` are of the font as it is now, so a picture of the one before is never saved. */
  let fresh = false;
  /** What is on the canvas, as the SVG needs it; the name's font joins it at the download. */
  let shown: Picture | null = null;
  /** What Try again does. */
  let retry = () => void remake();
  let writing = false;
  let job = 0, timer = 0, made = 0;

  const canvas = h("canvas", { class: "picture-canvas", role: "img" });
  const frame = h("div", { class: "picture-frame" }, canvas);
  const text = h("textarea", { class: "input picture-text", id: "picture-text", rows: 2, maxlength: TEXT_MAX, spellcheck: "false" });
  text.addEventListener("input", () => { own = text.value.trim() ? text.value : null; draw(); });
  text.addEventListener("change", () => { if (own === null) text.value = shownText(); });
  const missing = h("p", { class: "meta", id: "picture-missing", hidden: true });

  const pick = (now: Partial<Choice>) => {
    choice = { ...choice, ...now };
    try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* kept until the page closes */ }
    draw();
  };
  const radio = (name: string, id: string, on: boolean, onpick: () => void) => h("input", { type: "radio", name, value: id, checked: on, class: "visually-hidden", onchange: onpick });
  const shapes = h("fieldset", { class: "download-field picture-field" }, h("legend", { class: "meta" }, t("picture.size")),
    h("div", { class: "picture-shapes" }, ...SHAPES.map((s: Shape & { id: ShapeId }) => h("label", { class: `picture-shape is-${s.id}` },
      radio("picture-shape", s.id, s.id === choice.shape, () => pick({ shape: s.id })), h("i", { "aria-hidden": "true" }),
      h("span", {}, t(`picture.shape.${s.id}` as Key)), h("span", { class: "picture-px" }, s.trim ? t("picture.noRoom") : `${s.width} × ${s.height}`)))));
  const swatch = (group: string, id: string, label: Key, color: string | null, on: boolean, onpick: () => void) =>
    h("label", { class: `picture-swatch${color === null ? " is-clear" : ""}`, style: color === null ? "" : `background-color: ${color}`, title: t(label) }, radio(group, id, on, onpick), h("span", { class: "visually-hidden" }, t(label)));
  const grounds = h("fieldset", { class: "download-field picture-field" }, h("legend", { class: "meta" }, t("picture.ground")),
    h("div", { class: "picture-swatches" }, ...GROUNDS.map((g) => swatch("picture-ground", g.id, `picture.ground.${g.id}` as Key, g.color, g.id === choice.ground, () => pick({ ground: g.id })))));
  const inks = h("fieldset", { class: "download-field picture-field" }, h("legend", { class: "meta" }, t("picture.ink")),
    h("div", { class: "picture-swatches" }, ...(Object.keys(INKS) as Ink[]).map((k) => swatch("picture-ink", k, `picture.ink.${k}` as Key, INKS[k], k === choice.ink, () => pick({ ink: k })))));
  const nameBox = h("input", { type: "checkbox", class: "check", checked: choice.named, onchange: () => pick({ named: nameBox.checked }) }) as HTMLInputElement;
  const nameRow = h("label", { class: "option-row" }, nameBox, h("span", { class: "option-name" }, t("picture.name")));

  const progress = h("div", { class: "download-progress", hidden: true }, h("div", { class: "progress-bar" }), h("p", { class: "meta" }, t("download.making")));
  const errorText = h("p", { class: "meta" });
  const notice = h("div", { class: "notice", role: "alert", hidden: true }, h("p", { class: "label notice-title" }, t("download.failed")), errorText,
    h("div", { class: "notice-actions" }, h("button", { class: "text-button", type: "button", onclick: () => retry() }, t("common.tryAgain"))));
  const save = h("button", { class: "primary-button is-wide", type: "button", disabled: true, onclick: () => {
    const name = `${maker.stem()}-${choice.shape}.png`;
    canvas.toBlob((blob) => { if (blob) maker.save(blob, name); else fail(new Error("the browser made no picture")); }, "image/png");
  } }, t("picture.save"));
  const saveSvg = h("button", { class: "secondary-button", type: "button", disabled: true, "aria-describedby": "picture-missing", onclick: () => void writeSvg() }, t("picture.saveSvg"));
  const el = h("div", { class: "download-main picture-main", id: "download-picture", role: "tabpanel", "aria-labelledby": "download-tab-picture", hidden: true },
    h("div", { class: "download-body" }, frame,
      h("div", { class: "download-field" }, h("label", { class: "meta", for: "picture-text" }, t("picture.text")), text, missing),
      shapes, grounds, inks, nameRow),
    h("div", { class: "download-foot" }, progress, notice, h("div", { class: "picture-saves" }, save, saveSvg)));

  const shownText = () => { const s = store.get(); return own ?? typedLines(s); };

  const fail = (error: unknown) => {
    progress.hidden = true;
    notice.hidden = false;
    errorText.textContent = maker.failText(error);
  };

  function draw() {
    const s = store.get(), shape: Shape = SHAPES.find((x) => x.id === choice.shape)!, ground = GROUNDS.find((g) => g.id === choice.ground)!;
    const words = shownText(), family = maker.family(), boxes = maker.boxes();
    inks.hidden = ground.color !== null;
    nameRow.hidden = !!shape.trim;
    const lacks = maker.missing(words);
    missing.hidden = lacks.length === 0;
    missing.textContent = lacks.length ? `${t(boxes ? "preview.notDrawn" : "check.missing", { letters: lacks.join(" ") })}. ${t("picture.svgMissing")}` : "";
    canvas.setAttribute("aria-label", words);
    canvas.lang = SAMPLES[s.sample].lang;
    frame.classList.toggle("is-clear", ground.color === null);
    if (!face) return;
    const ctx = canvas.getContext("2d")!;
    const letters = `"${face.family}", ${boxes ? `"${boxes}", ` : ""}sans-serif`, label = `500 ${NAME_SIZE}px "Recursive Text", system-ui, sans-serif`;
    // Setting a canvas's size clears its font, so it is measured first and drawn after.
    ctx.font = `${MEASURED_AT}px ${letters}`;
    const measure: Measure = (line) => {
      const m = ctx.measureText(line);
      return { width: m.width / MEASURED_AT, left: -m.actualBoundingBoxLeft / MEASURED_AT, right: m.actualBoundingBoxRight / MEASURED_AT, up: m.actualBoundingBoxAscent / MEASURED_AT, down: m.actualBoundingBoxDescent / MEASURED_AT };
    };
    const named = choice.named && !shape.trim;
    const set = fitText(words, { width: shape.width - 2 * shape.pad.x, height: shape.height - shape.pad.top - shape.pad.bottom - (named ? NAME_SIZE + NAME_GAP : 0) }, measure, s.settings.leading);
    save.disabled = !set || !fresh;
    saveSvg.disabled = save.disabled || writing || lacks.length > 0;
    if (!set) return;
    canvas.width = shape.trim ? Math.ceil(set.ink.right - set.ink.left) + 2 * SOFT_EDGE : shape.width;
    canvas.height = shape.trim ? Math.ceil(set.ink.bottom - set.ink.top) + 2 * SOFT_EDGE : shape.height;
    const x = shape.trim ? SOFT_EDGE - set.ink.left : shape.pad.x, y = shape.trim ? SOFT_EDGE - set.ink.top : shape.pad.top;
    const ink = INKS[ground.ink ?? choice.ink], nameAt = { x: shape.pad.x, y: shape.height - shape.pad.bottom - NAME_SIZE * 0.25, widest: shape.width - 2 * shape.pad.x };
    shown = {
      width: shape.width, height: shape.height, trim: !!shape.trim, ground: ground.color, ink,
      text: { font: file!, lang: canvas.lang, size: set.size, lines: set.lines.map((line) => ({ text: line.text, x, y: y + line.y })) },
      name: named ? { font: null, lang: "en", size: NAME_SIZE, lines: [{ text: family, x: nameAt.x, y: nameAt.y }], widest: nameAt.widest } : null,
    };
    ctx.fillStyle = ink;
    ctx.font = `${set.size}px ${letters}`;
    for (const line of set.lines) ctx.fillText(line.text, x, y + line.y);
    if (named) { ctx.font = label; ctx.fillText(family, nameAt.x, nameAt.y, nameAt.widest); }
    if (shape.trim) cutToInk(ctx);
    // The ground goes under the letters last, so the cut reads the letters alone.
    if (ground.color !== null) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = ground.color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  async function writeSvg() {
    if (!shown || writing) return;
    const picture = shown, name = `${maker.stem()}-${choice.shape}.svg`, id = job;
    writing = true;
    saveSvg.disabled = true;
    progress.hidden = false;
    notice.hidden = true;
    try {
      const svg = await maker.svg(picture.name ? { ...picture, name: { ...picture.name, font: await maker.label() } } : picture);
      if (svg === null) throw new Error("the font lacks a letter of the text");
      maker.save(new Blob([svg], { type: "image/svg+xml" }), name);
      if (id === job) progress.hidden = true;
    } catch (error) {
      if (id === job) { fail(error); retry = () => void writeSvg(); }
    } finally {
      writing = false;
      if (id === job) draw();
    }
  }

  async function remake() {
    retry = () => void remake();
    const id = ++job;
    fresh = false;
    clearTimeout(timer);
    progress.hidden = false;
    notice.hidden = true;
    save.disabled = saveSvg.disabled = true;
    try {
      const bytes = await maker.make();
      const next = new FontFace(`fb-picture-${++made}`, bytes as BufferSource);
      await Promise.all([next.load(), document.fonts.load(`500 ${NAME_SIZE}px "Recursive Text"`)]);
      if (id !== job) return;
      if (face) document.fonts.delete(face);
      document.fonts.add((face = next));
      file = bytes;
      fresh = true;
      progress.hidden = true;
      draw();
    } catch (error) {
      if (id === job) fail(error);
    }
  }

  const fill = () => { if (document.activeElement !== text && own === null) text.value = shownText(); };
  const stop = () => { clearTimeout(timer); job++; };
  return {
    el,
    show: () => { el.hidden = false; fill(); draw(); void remake(); },
    hide: () => { el.hidden = true; stop(); },
    // Moving a slider remakes the font after a short pause, as in the Font tab.
    changed: (again) => {
      if (again) fresh = false;
      fill();
      draw();
      if (!again) return;
      stop();
      progress.hidden = false;
      save.disabled = saveSvg.disabled = true;
      timer = window.setTimeout(() => void remake(), 250);
    },
  };
}
