/**
 * The Draw view (design 22.12, layout A): one letter large between two faint neighbours, on the font's lines, with
 * its shapes, points and handles to move; under it the sample line in the letters as they are now. The tools stand in
 * a strip at the left. The letter and what is selected live on the desk (ui/desk).
 */
import { strokeShape, type Touch } from "../core/brush";
import { lineOf, LINES_MAX, pathOf, placesOf } from "../core/sketch";
import { addNode, boxOf, moveHandle, moveNodes, nearestEdge, oval, rectangle, removeNodes, roomOf, setRoom, setTurn, turnOf, type Spot } from "../core/shapeEdit";
import { wordsAdded } from "../core/editor";
import { accentKin, evenPairs, followed, kitPairs, pairRoom, STEMS } from "../core/evenPairs";
import { FAR, NOTE_MAX, NOTES, type Note } from "../core/marks";
import { inkOf, outlineOf, type Drawn, type Node, type Shape } from "../core/shapes";
import { variantOf } from "../core/variants";
import { isMark, standing } from "../core/lineOrder";
import { oneLine, SAMPLES } from "../core/samples";
import type { Pt } from "../core/svg";
import type { Part, Place } from "../core/trace";
import { num, t, type Key } from "../i18n";
import type { Store } from "../store";
import type { Backdrop } from "./backdrop";
import type { Desk, Tool } from "./desk";
import { byTouch, h } from "./dom";
import { CAN } from "./live";
import { standsInColumns } from "./faces";
import { typing } from "./undo";

const TOOLS: readonly (readonly [Tool, string])[] = [["move", "V"], ["pen", "P"], ["brush", "B"], ["rectangle", "R"], ["oval", "O"], ["picture", "I"], ["note", "N"]];
const HELP = { move: "desk.help.move", pen: "desk.help.pen", brush: "desk.help.brush", rectangle: "desk.help.box", oval: "desk.help.box", picture: "desk.help.picture", note: "desk.help.note" } as const satisfies Record<Tool, Key>;
/** The same by touch; the brush's only hint is a key. */
const TOUCH_HELP = { move: "desk.help.tap", pen: "desk.touch.pen", brush: null, rectangle: "desk.touch.box", oval: "desk.touch.box", picture: "desk.touch.picture", note: "desk.touch.note" } as const satisfies Record<Tool, Key | null>;
/** The room beside a traced letter where the font has none to go by. */
const ROOM = 50;
/** How near the pointer has to come, in pixels; a finger needs more. */
const REACH = 8, FINGER = 18, SNAP = 6;
/** The guides, as in the sample (ui/preview). */
const LINES = [["ascender", "axis.YTAS"], ["capHeight", "axis.YTUC"], ["xHeight", "axis.YTLC"], ["baseline", "preview.baseline"], ["descender", "axis.YTDE"]] as const satisfies readonly (readonly [string, Key])[];

const same = (a: Spot, b: Spot) => a.shape === b.shape && a.node === b.node;
const n1 = (v: number) => v.toFixed(1);

export type DrawView = { readonly el: HTMLElement; /** What the tool in hand does, for the status bar. */ readonly line: HTMLElement; show(on: boolean): void; readonly shown: boolean };

/** `unsaved`: this browser has no room left for the user's changes. */
export function drawView(store: Store, desk: Desk, backdrop: Backdrop, unsaved: () => boolean): DrawView {
  // The brush's last stroke: outlined, and as wide as the brush is set, until the next stroke, tool or Escape.
  let stroked: { touches: Touch[]; shape: Shape; nib: number } | null = null;
  let shown = false, tool: Tool = "move", cut = false, touches: Touch[] = [], nothing = false, view = { k: 0.6, x: 0, y: 0 }, own = false;
  let width = 0, height = 0, queued = false;
  /** The pen's points so far, and where the pointer is. */
  let pen: Node[] = [], at: Pt | null = null;
  let snaps: { x: number | null; y: number | null } = { x: null, y: null }, marquee: { a: Pt; b: Pt } | null = null;
  let drag: ((p: Pt, e: PointerEvent) => void) | null = null, dropped: (() => void) | null = null;
  /** The letter and its drawing when the drag began. */
  let held: { char: string; drawing: unknown } | null = null, penning = false;
  let copied: readonly Shape[] = [], seen = "";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "draw-canvas");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("role", "application");
  const image = h("div", { class: "draw-picture", "aria-hidden": "true", hidden: true });
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: () => { const f = file.files?.[0]; file.value = ""; if (f) lay(f); } }) as HTMLInputElement;
  const words = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  words.setAttribute("class", "draw-words");
  words.setAttribute("aria-hidden", "true");

  /** The tool's name and its key beside its icon, where the canvas has the room. */
  const named = (name: Key, key: string) => [h("span", { class: "tool-name", "aria-hidden": "true" }, t(name)), h("span", { class: "tool-key", "aria-hidden": "true" }, key)];
  const toolButtons = TOOLS.map(([id, key]) => h("button", { class: "icon-button", type: "button", "aria-pressed": String(id === tool), "aria-keyshortcuts": key, title: `${t(`desk.${id}`)} (${key})`, "aria-label": t(`desk.${id}`), onclick: () => choose(id) },
    h("span", { class: `icon icon-${id}`, "aria-hidden": "true" }), ...named(id === "picture" ? "desk.pictureShort" : `desk.${id}`, key)));
  const cutButton = h("button", { class: "icon-button", type: "button", "aria-pressed": "false", "aria-keyshortcuts": "X", title: `${t("desk.cut")} (X)`, "aria-label": t("desk.cut"), onclick: () => setCut(!cut) }, h("span", { class: "icon icon-cut", "aria-hidden": "true" }), ...named("desk.cutShort", "X"));
  const zoomButton = (key: Key, icon: string, by: () => void) => h("button", { class: "icon-button", type: "button", title: t(key), "aria-label": t(key), onclick: by }, h("span", { class: `icon icon-${icon}`, "aria-hidden": "true" }));
  const strip = h("div", { class: "draw-tools", role: "toolbar", "aria-label": t("desk.tools"), "aria-orientation": "vertical" }, ...toolButtons.slice(0, -2), cutButton, h("span", { class: "draw-gap" }), ...toolButtons.slice(-2), h("span", { class: "draw-gap" }),
    h("div", { class: "draw-zoom" }, zoomButton("desk.zoomIn", "plus", () => zoom(1.25)), zoomButton("desk.zoomOut", "minus", () => zoom(0.8)), zoomButton("desk.fit", "fit", () => { own = false; fit(); })));
  const typed = h("input", { class: "input draw-typed", type: "text", autocomplete: "off", spellcheck: "false", placeholder: t("sample.own"), "aria-label": t("sample.own"), oninput: () => store.update((s) => ({ ...s, text: typed.value.trim() ? typed.value : null })) });
  const note = h("p", { class: "draw-note meta", hidden: true }), line = h("span", { class: "status-result" });
  // Notes for an AI: each a numbered pin whose tip stands on the spot, and the box one is written in.
  const pins = h("div", { class: "note-pins" }), words4ai = h("textarea", { class: "input note-field", rows: 2, maxlength: NOTE_MAX, placeholder: t("desk.noteHint"), "aria-label": t("desk.note") }) as HTMLTextAreaElement;
  const drop = h("button", { class: "icon-button", type: "button", title: t("desk.delete"), "aria-label": t("desk.delete"), onmousedown: (e: Event) => e.preventDefault(), onclick: () => { if (writing?.old) desk.writeNote(writing.char, writing.old, null); closeNote(false); svg.focus({ preventScroll: true }); } }, h("span", { class: "icon icon-bin", "aria-hidden": "true" }));
  // To a connected AI that waits, this note and all the others go at once.
  const askNow = h("button", { class: "primary-button", type: "button", onmousedown: (e: Event) => e.preventDefault(), onclick: () => { closeNote(true, true); desk.asker?.send?.(); svg.focus({ preventScroll: true }); } }), askRow = h("div", { class: "note-ask", hidden: true }, askNow);
  const showAskNow = () => {
    const { asker } = desk;
    askRow.hidden = !asker?.send;
    if (!asker?.send || !writing) return;
    const n = desk.noted.count - (writing.old ? 1 : 0) + (words4ai.value.trim() || writing.lines.length ? 1 : 0);
    askNow.textContent = asker.label(n);
    askNow.toggleAttribute("disabled", !n);
  };
  const noteBox = h("div", { class: "note-box", hidden: true }, words4ai, drop, askRow);
  words4ai.addEventListener("input", showAskNow);
  // `lines`: what was drawn over the letter with it.
  let writing: { readonly char: string; readonly old: Note | null; readonly at: Pt; readonly lines: readonly string[] } | null = null, pinned = "", hand: Pt[] = [];
  const openNote = (old: Note | null, at: Pt, lines = old?.lines ?? []) => {
    const place = old ? desk.notes.indexOf(old) : -1;
    closeNote(true);
    const nth = old ? place : desk.notes.length;
    if (!old && (desk.notes.length >= NOTES || Math.max(Math.abs(at.x), Math.abs(at.y)) > FAR)) return;
    // One opened from the panel may stand outside what is seen.
    if (old && (X(at.x) < 0 || X(at.x) > width || Y(at.y) < 0 || Y(at.y) > height)) { own = false; fit(); }
    words4ai.setAttribute("aria-label", `${t("desk.letter", { char: desk.char })}, ${t("desk.note")}${nth < 0 ? "" : ` ${nth + 1}`}`);
    writing = { char: desk.char, old, at, lines };
    words4ai.placeholder = t(lines.length ? "desk.sketchHint" : "desk.noteHint");
    words4ai.value = old?.text ?? "";
    drop.hidden = !old && !lines.length;
    noteBox.hidden = false;
    placeNotes();
    words4ai.focus({ preventScroll: true });
    words4ai.select();
    draw();
  };
  /** `emptied`: a note left without words goes too, which leaving the box alone doesn't mean. */
  const closeNote = (keep: boolean, emptied = false) => {
    if (!writing) return;
    const { char, old, at, lines } = writing, text = words4ai.value.trim(), drew = lines.length > 0;
    writing = null;
    noteBox.hidden = true;
    if (keep && (text || emptied || drew) && (text !== (old?.text ?? "") || lines.join() !== (old?.lines ?? []).join())) desk.writeNote(char, old, text || drew ? { x: at.x, y: at.y, text, ...(drew && { lines }) } : null);
    placeNotes();
    if (drew) draw();
  };
  noteBox.addEventListener("focusout", (e) => { if (!(e.relatedTarget instanceof window.Node && noteBox.contains(e.relatedTarget))) closeNote(true); });
  noteBox.addEventListener("keydown", (e) => {
    if (e.isComposing || (e.target !== words4ai && e.key === "Enter") || (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey))) return;
    e.preventDefault();
    e.stopPropagation();
    closeNote(e.key === "Enter", true);
    svg.focus({ preventScroll: true });
  });
  // The pin that is pressed must still be there when the press ends.
  pins.addEventListener("mousedown", (e) => { if (writing) e.preventDefault(); });
  const placeNotes = () => {
    const { notes } = desk, draft = writing && !writing.old ? [{ ...writing.at, text: "" }] : [], all = [...notes, ...draft], key = JSON.stringify([desk.char, all]);
    toolButtons.at(-1)!.hidden = !CAN && !desk.marked;
    if (pinned !== key) {
      pinned = key;
      pins.replaceChildren(...all.map((n, i) => (i < notes.length ? h("button", { class: "note-pin", type: "button", title: n.text || t("desk.sketch"), "aria-label": `${t("desk.note")} ${i + 1}: ${n.text || t("desk.sketch")}`, onclick: () => openNote(n, n) }, String(i + 1)) : h("span", { class: "note-pin", "aria-hidden": "true" }, String(i + 1)))));
    }
    all.forEach((n, i) => { (pins.children[i] as HTMLElement).style.transform = `translate(${n1(X(n.x))}px, ${n1(Y(n.y))}px)`; });
    showAskNow();
    if (!writing) return;
    // Clear of what was drawn, so more can be drawn beside it.
    const drew = writing.lines.flatMap(placesOf), low = Math.max(Y(writing.at.y), ...drew.map((p) => Y(p.y))), high = Math.min(Y(writing.at.y), ...drew.map((p) => Y(p.y)));
    const x = X(writing.at.x), w = noteBox.offsetWidth, tall = noteBox.offsetHeight, edge = strip.offsetLeft + strip.offsetWidth + 12, from = edge + w + 8 <= width ? edge : 8;
    const top = low + 12 + tall > height - 8 ? high - tall - 36 : low + 12;
    noteBox.style.transform = `translate(${n1(Math.max(from, Math.min(width - w - 8, x - w / 2)))}px, ${n1(Math.max(8, Math.min(height - tall - 8, top)))}px)`;
  };
  const el = h("div", { class: "draw", hidden: true }, h("div", { class: "draw-board" }, image, svg, pins, strip, noteBox, note, file), h("div", { class: "draw-foot" }, words, typed));

  const pick = (next: Tool) => {
    if (next !== tool) endPen(false);
    stroked = null;
    tool = next;
    toolButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(TOOLS[i]![0] === tool)));
    svg.dataset.tool = pins.dataset.tool = tool;
    at = null;
    nothing = false;
    desk.take(tool);
  };
  // The picture tool asks for one first.
  const choose = (next: Tool) => { if (next === "picture" && !backdrop.there) file.click(); else pick(next); };
  const setCut = (on: boolean) => {
    cut = on && desk.drawn.shapes.length > 0;
    cutButton.setAttribute("aria-pressed", String(cut));
    draw();
  };
  const ink = (): Shape["ink"] => (cut ? "cut" : "add");

  // Units to pixels and back.
  const X = (x: number) => view.x + x * view.k, Y = (y: number) => view.y - y * view.k;
  const point = (e: MouseEvent): Pt => {
    const r = svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.k, y: (view.y - (e.clientY - r.top)) / view.k };
  };
  const levels = () => {
    const hs = desk.heights;
    return hs ? LINES.flatMap(([key, label]) => { const v = key === "baseline" ? 0 : hs[key]; return v === null ? [] : [{ y: (v * 1000) / hs.em, label }]; }) : [{ y: 0, label: "preview.baseline" as const }];
  };
  const fit = () => {
    if (!width || own) return;
    const ys = levels().map((l) => l.y), box = boxOf(desk.drawn.shapes);
    // Room over the highest line for two names, and under the lowest for the sides' numbers.
    const top = Math.max(...ys, box?.t ?? 0), foot = Math.min(...ys, box?.b ?? 0), side = strip.offsetWidth + 24, over = 40, under = 36;
    const l = Math.min(0, box?.l ?? 0), r = Math.max(desk.drawn.advance, box?.r ?? 0);
    const k = Math.max(0.08, Math.min((height - over - under) / (top - foot), (width - side) / Math.max((r - l) * 1.25, 300)));
    view = { k, x: (width + side / 2) / 2 - ((l + r) * k) / 2, y: over + top * k + (height - over - under - (top - foot) * k) / 2 };
    draw();
  };
  const zoom = (by: number, x = width / 2, y = height / 2) => {
    const k = Math.min(12, Math.max(0.08, view.k * by)), f = k / view.k;
    view = { k, x: x - (x - view.x) * f, y: y - (y - view.y) * f };
    own = true;
    draw();
  };

  // Two letters every type designer sets beside a new one: a straight and a round.
  const beside = (key: string): [string, string] => {
    const c = variantOf(key)?.char ?? key;
    const [flat, round] = /\p{Lu}/u.test(c) ? ["H", "O"] : /\p{N}/u.test(c) ? ["1", "0"] : ["n", "o"];
    return c === flat ? [round!, round!] : c === round ? [flat!, flat!] : [flat!, round!];
  };

  const edge = (s: Shape): string => {
    const q = (p: Pt) => `${n1(X(p.x))} ${n1(Y(p.y))}`, { nodes } = s;
    return `M${q(nodes[0]!)}` + nodes.map((a, i) => {
      const b = nodes[(i + 1) % nodes.length]!;
      return a.out || b.in ? `C${q(a.out ?? a)} ${q(b.in ?? b)} ${q(b)}` : `L${q(b)}`;
    }).join("") + "Z";
  };
  // The picture.

  /** A new picture's place: one letter over the open one, a sheet with its tallest letter as high as a capital and its first line on the baseline. */
  const placed = (size: { readonly width: number; readonly height: number }, parts: readonly Part[]): Place => {
    const own = boxOf(desk.drawn.shapes), ys = levels().map((l) => l.y), foot = own?.b ?? 0, top = own?.t ?? levels().find((l) => l.label === "axis.YTUC")?.y ?? 700;
    const at = (k: number, x: number, y: number, px: number, py: number): Place => ({ k, a: 0, x: x - (px - size.width / 2) * k, y: y + (py - size.height / 2) * k });
    if (!parts.length) { const k = (Math.max(...ys) - Math.min(...ys)) / size.height; return { k, a: 0, x: desk.drawn.advance / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 }; }
    const high = (p: Part) => p.b - p.t, tallest = parts.reduce((a, b) => (high(b) > high(a) ? b : a)), big = parts.filter((p) => high(p) > 0.4 * high(tallest));
    const l = Math.min(...parts.map((p) => p.l)), t = Math.min(...parts.map((p) => p.t)), b = Math.max(...parts.map((p) => p.b));
    if (big.every((p) => Math.min(p.r, tallest.r) > Math.max(p.l, tallest.l))) return at((top - foot) / (b - t), own?.l ?? ROOM, foot, l, b);
    const line = big.filter((p) => p.t < Math.min(...big.map((q) => q.b))), first = line.reduce((a, q) => (q.l < a.l ? q : a)), caps = levels().find((v) => v.label === "axis.YTUC")?.y ?? 700;
    // Most letters of a line stand on it.
    return at(caps / high(tallest), ROOM, 0, first.l, line.map((q) => q.b).sort((a, c) => a - c)[line.length >> 1]!);
  };
  const lay = (from: Blob) => backdrop.open(from, placed).then(() => { if (backdrop.there) pick("picture"); });
  /** The letter in the picture at `p` becomes the open one, or with `more` a part of it. */
  let replaces: Drawn | null = null;
  const traceAt = async (p: Pt, more: boolean) => {
    const { canvas, place: laid } = backdrop, char = desk.char, before = desk.drawn, found = await backdrop.letter(p, (FINGER + 6) / view.k);
    if (desk.char !== char || desk.drawn !== before || backdrop.canvas !== canvas || backdrop.place !== laid) return;
    nothing = !found?.shapes.length;
    // A letter the user has drawn goes only on a second press.
    const sure = more || !before.shapes.length || !desk.isDrawn(char) || replaces === before;
    replaces = !nothing && !sure ? before : null;
    if (!found || nothing || !sure) return draw();
    const texts = found.shapes.map((s) => JSON.stringify(s)), kept = more ? before.shapes.filter((s) => !texts.includes(JSON.stringify(s))) : [], room = roomOf(before) ?? { left: ROOM, right: ROOM };
    const next = setRoom(setRoom({ shapes: [...kept, ...found.shapes], advance: 0 }, "left", room.left), "right", room.right), by = (next.shapes[kept.length]!.nodes[0]!.x - found.shapes[0]!.nodes[0]!.x);
    // The picture goes with the letter, which stays right over it.
    backdrop.put({ ...backdrop.place, x: backdrop.place.x + by });
    own = false;
    desk.edit(next, { shape: null, spots: [] });
    fit();
  };
  const rim = (): Pt[] => { const { width: w, height: hi } = backdrop.size; return ([[0, 0], [w, 0], [w, hi], [0, hi]] as const).map(([x, y]) => backdrop.toEm({ x, y })); };

  const glyph = (d: string, x: number, y: number, k: number, cls: string) => `<path class="${cls}" transform="matrix(${k} 0 0 ${-k} ${n1(x)} ${n1(y)})" d="${d}"/>`;

  /** Undo and its button take back the pen's last point while there is one. */
  const unpoint = () => { pen = pen.slice(0, -1); draw(); };
  function draw() {
    if (penning !== pen.length > 0) { penning = !penning; desk.drawing(penning ? unpoint : null); }
    if (queued || !shown) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!shown) return;
      paint();
      placeNotes();
      paintWords();
    });
  }

  /** Too many points to show them all: only the chosen shape's are, and only those are taken hold of. */
  const crowded = () => desk.drawn.shapes.reduce((sum, s) => sum + s.nodes.length, 0) > 60;

  function paint() {
    image.hidden = !backdrop.there;
    el.classList.toggle("has-picture", backdrop.there);
    if (backdrop.there) {
      const { x, y, k, a } = backdrop.place, { width: w, height: hi } = backdrop.size;
      if (image.firstChild !== backdrop.canvas) image.replaceChildren(backdrop.canvas!);
      Object.assign(image.style, { width: `${w}px`, height: `${hi}px`, opacity: String(backdrop.opacity), transform: `translate(${X(x) - w / 2}px, ${Y(y) - hi / 2}px) rotate(${-a}rad) scale(${k * view.k})` });
    }
    const { char, drawn, selection } = desk, { shapes, advance } = drawn, out: string[] = [], names: string[] = [];
    let taken = Infinity;
    for (const { y, label } of levels().sort((a, b) => a.y - b.y)) {
      out.push(`<path class="draw-line" d="M0 ${n1(Y(y))}H${width}"/>`);
      const place = Math.min(Y(y) - 5, taken - 14);
      taken = place;
      names.push(`<text class="draw-name" x="${width - 12}" y="${n1(place)}">${t(label)}</text>`);
    }
    const [before, after] = beside(char).map((c) => desk.look(c));
    if (before && !before.empty) out.push(glyph(before.d, X(-before.advance), view.y, view.k, "draw-beside"));
    if (after && !after.empty) out.push(glyph(after.d, X(advance), view.y, view.k, "draw-beside"));
    out.push(...names);
    for (const x of [0, advance]) out.push(`<path class="draw-side" d="M${n1(X(x))} 0V${height}"/>`);
    const drawnInk = inkOf(shapes), room = roomOf(drawn), { guide } = desk;
    if (guide) out.push(`<path class="draw-guide${shapes.length ? " is-under" : ""}" transform="matrix(${view.k} 0 0 ${-view.k} ${n1(X(0))} ${n1(view.y)})" d="${guide}"/>`);
    if (drawnInk) out.push(glyph(outlineOf(drawnInk), X(0), view.y, view.k, "draw-ink"));
    if (room) out.push(`<text class="draw-room" x="${n1(X(0))}" y="${height - 10}">${num(room.left)}</text><text class="draw-room" x="${n1(X(advance))}" y="${height - 10}">${num(room.right)}</text>`);
    shapes.forEach((s, i) => { if (s.nodes.length) out.push(`<path class="draw-shape${s.ink === "cut" ? " is-cut" : ""}${i === selection.shape || s === stroked?.shape ? " is-on" : ""}" data-shape="${i}" d="${edge(s)}"/>`); });
    // The chosen shape's points over the others', its handles too; another shape's points only while they are few.
    const chosen = (i: number, k: number) => selection.spots.some((p) => p.shape === i && p.node === k);
    const many = crowded();
    const order = shapes.map((_, i) => i).filter((i) => i !== selection.shape && !many).concat(selection.shape !== null && shapes[selection.shape] ? [selection.shape] : []);
    for (const i of order) {
      const s = shapes[i]!, on = i === selection.shape;
      s.nodes.forEach((p, k) => {
        const lit = chosen(i, k);
        if (on || lit) for (const side of ["in", "out"] as const) {
          const q = p[side];
          if (q) out.push(`<path class="draw-arm" d="M${n1(X(p.x))} ${n1(Y(p.y))}L${n1(X(q.x))} ${n1(Y(q.y))}"/><circle class="draw-handle" cx="${n1(X(q.x))}" cy="${n1(Y(q.y))}" r="3.5"/>`);
        }
        const cls = `draw-point${on ? " is-on" : ""}${lit ? " is-lit" : ""}`;
        out.push(p.smooth ? `<circle class="${cls}" cx="${n1(X(p.x))}" cy="${n1(Y(p.y))}" r="4.5"/>` : `<rect class="${cls}" x="${n1(X(p.x) - 4)}" y="${n1(Y(p.y) - 4)}" width="8" height="8"/>`);
      });
    }
    if (snaps.x !== null) out.push(`<path class="draw-snap" d="M${n1(X(snaps.x))} 0V${height}"/>`);
    if (snaps.y !== null) out.push(`<path class="draw-snap" d="M0 ${n1(Y(snaps.y))}H${width}"/>`);
    if (marquee) { const { a, b } = marquee; out.push(`<rect class="draw-marquee" x="${n1(Math.min(X(a.x), X(b.x)))}" y="${n1(Math.min(Y(a.y), Y(b.y)))}" width="${n1(Math.abs(a.x - b.x) * view.k)}" height="${n1(Math.abs(a.y - b.y) * view.k)}"/>`); }
    if (pen.length) {
      const path = pen.slice(1).reduce((d, b, i) => { const a = pen[i]!; return d + (a.out || b.in ? `C${[a.out ?? a, b.in ?? b, b].map((p) => `${n1(X(p.x))} ${n1(Y(p.y))}`).join(" ")}` : `L${n1(X(b.x))} ${n1(Y(b.y))}`); }, `M${n1(X(pen[0]!.x))} ${n1(Y(pen[0]!.y))}`);
      out.push(`<path class="draw-shape is-on is-pen" d="${path}${at ? `L${n1(X(at.x))} ${n1(Y(at.y))}` : ""}"/>`, ...pen.map((p, i) => `<rect class="draw-point is-on${i ? "" : " is-lit"}" x="${n1(X(p.x) - 4)}" y="${n1(Y(p.y) - 4)}" width="8" height="8"/>`));
    }
    if (tool === "picture" && backdrop.there) {
      const corners = rim();
      out.push(`<path class="draw-frame" d="M${corners.map((p) => `${n1(X(p.x))} ${n1(Y(p.y))}`).join("L")}Z"/>`, ...corners.map((p) => `<rect class="draw-point is-on" x="${n1(X(p.x) - 4)}" y="${n1(Y(p.y) - 4)}" width="8" height="8"/>`), `<path class="draw-target" d="M${n1(width / 2 - 8)} ${n1(height / 2)}h16M${n1(width / 2)} ${n1(height / 2 - 8)}v16"/>`);
    }
    if (tool === "note") out.push(`<path class="draw-target" d="M${n1(width / 2 - 8)} ${n1(height / 2)}h16M${n1(width / 2)} ${n1(height / 2 - 8)}v16"/>`);
    const onto = (p: Pt) => `${n1(X(p.x))} ${n1(Y(p.y))}`, sketched = [...desk.notes.flatMap((n) => (n === writing?.old ? [] : n.lines ?? [])), ...(writing?.lines ?? [])].map((l) => pathOf(l, onto));
    for (const d of [...sketched, ...(hand.length > 1 ? [`M${hand.map(onto).join("L")}`] : [])]) out.push(`<path class="draw-sketch" d="${d}"/>`);
    const stroke = touches.length ? strokeShape(touches, desk.nib, ink()) : null;
    if (stroke) out.push(`<path class="draw-stroke${cut ? " is-cut" : ""}" d="${edge(stroke)}"/>`);
    if (tool === "brush" && at && !touches.length) out.push(`<circle class="draw-nib" cx="${n1(X(at.x))}" cy="${n1(Y(at.y))}" r="${n1((desk.nib / 2) * view.k)}"/>`);
    svg.innerHTML = out.join("");
    svg.setAttribute("aria-label", t("desk.letter", { char }));
    const text = desk.failed ? t("desk.failed") : !desk.ready ? t("desk.reading") : backdrop.state === "reading" ? t("desk.pictureReading") : backdrop.state === "failed" ? t("desk.pictureFailed") : tool === "picture" && backdrop.state === "blank" ? t("desk.pictureBlank") : nothing ? t("desk.pictureNothing") : replaces === desk.drawn && tool === "picture" ? t(byTouch() ? "desk.pictureReplace.touch" : "desk.pictureReplace", { char }) : "";
    // An empty letter has no edge to double-click.
    const help = tool === "move" && !desk.drawn.shapes.length ? null : (byTouch() ? TOUCH_HELP : HELP)[tool];
    line.textContent = unsaved() ? t("mine.full") : help ? t(help) : "";
    note.hidden = !text;
    note.textContent = text;
  }

  // The sample line in the letters as they are at this moment, the user's pair spacing in it.
  function paintWords() {
    const s = store.get(), { paragraph } = SAMPLES[s.sample], out: string[] = [];
    const { kit, drawings, kerns, pairing } = s.settings, room = wordsAdded(s, standsInColumns(s.font)), { joined, char: open } = desk, other = variantOf(open);
    // The user's own text; else the sample's line, with the letter in it more often where it lacks it.
    // An accent typed apart, as from a Mac's files, is the accented letter where the font has it.
    const text = oneLine(s).replace(/\P{M}\p{M}+/gu, (typed) => { const one = typed.normalize("NFC"); return [...one].every((c) => isMark(c) || desk.look(c)?.d) ? one : typed; }), more = paragraph.split(/(?<=[.!?])\s/)[0] ?? paragraph;
    const rows: [string, number, number, string][] = height > 420 && words.clientHeight >= 104 ? [[text, 52, 62, ""], [more, 24, 104, " is-small"]] : [[text, 36, 46, ""]];
    // The letters that show are enough to know how the pairs reach and how even they are.
    const drawn = (c: string) => { const o = desk.look(c); return o?.d && !o.empty ? o : null; };
    const chars = [...new Set([STEMS.find(drawn) ?? "", ...rows.flatMap(([row]) => [...row])])], letters = Object.fromEntries(chars.flatMap((c) => { const o = c && drawn(c); return o ? [[c, o]] : []; })), kin = accentKin(chars);
    const pairs = kit ? kitPairs(kit, drawings, undefined, pairing.even) : pairing.even ? { kin, pairs: evenPairs(letters, kin) } : null, own = pairing.accents ? followed(kerns, chars, (c) => letters[c] ?? null) : kerns;
    // The first line stops before the field beside it, the one below runs under it.
    const beside = typed.offsetTop < words.clientHeight ? typed.offsetLeft - 16 : width - 16;
    for (const [row, size, y, cls] of rows) {
      const k = size / 1000, end = cls ? width - 16 : beside;
      const lookOf = (c: string) => desk.look(c === other?.char ? open : c), between = (a: string, b: string) => (pairs ? pairRoom(pairs, own, a, b) : desk.pairRoom(a, b) + (own[a + b] ?? 0)) * k;
      const step = (c: string) => (isMark(c) ? 0 : ((lookOf(c)?.advance ?? 250) + s.settings.tracking + (c === " " || c === "\u{A0}" ? room : 0)) * k);
      // As it is written first, for how much of it fits; then as it stands.
      const line: string[] = [];
      let x = 32, last = "", whole = 0;
      for (let i = 0; i < row.length;) {
        const c = joined.find((j) => row.startsWith(j, i) && !(other && j.includes(other.char))) ?? String.fromCodePoint(row.codePointAt(i)!);
        i += c.length;
        if (!isMark(c)) x += between(last, c);
        // The line that stops before the field ends with a whole word.
        if (end < width && c === " ") whole = line.length;
        if (x > width || (end < width && !isMark(c) && x + (lookOf(c)?.advance ?? 0) * k > end)) {
          if (end < width && whole) line.length = whole;
          break;
        }
        line.push(c);
        x += step(c);
        if (!isMark(c)) last = c;
      }
      let from = 32;
      x = 32;
      last = "";
      for (const { c, back } of standing(line)) {
        const look = lookOf(c), on = isMark(c);
        if (!on) from = x += back ? between(c, last) : between(last, c);
        // A mark with room of its own stands over the middle of its letter.
        const at = on && look?.advance ? from + ((lookOf(last)?.advance ?? 0) - look.advance) * k / 2 : x;
        if (look?.d) out.push(glyph(look.d, at, y, k, `draw-word${cls}${look.empty ? " is-empty" : ""}`));
        x += step(c);
        if (!on) last = c;
      }
    }
    words.innerHTML = out.join("");
    if (document.activeElement !== typed) typed.value = s.text ?? "";
  }

  // The nearest line, side or other point's height or place within a few pixels; Ctrl lets go of them.
  const lines = (but: readonly Spot[]) => {
    const others = desk.drawn.shapes.flatMap((s, shape) => s.nodes.filter((_, node) => !but.some((b) => same(b, { shape, node }))));
    return { xs: [0, desk.drawn.advance, ...others.map((p) => p.x)], ys: [...levels().map((l) => Math.round(l.y)), ...others.map((p) => p.y)] };
  };
  const pull = (points: readonly Pt[], by: Pt, to: ReturnType<typeof lines>, free: boolean): Pt => {
    const reach = SNAP / view.k, near = (vs: readonly number[], places: readonly number[]) => {
      let best: { off: number; at: number } | null = null;
      for (const v of vs) for (const place of places) if (Math.abs(place - v) <= (best ? Math.abs(best.off) - 1e-6 : reach)) best = { off: place - v, at: place };
      return best;
    };
    const x = free ? null : near(points.map((p) => p.x + by.x), to.xs), y = free ? null : near(points.map((p) => p.y + by.y), to.ys);
    snaps = { x: x?.at ?? null, y: y?.at ?? null };
    return { x: by.x + (x?.off ?? 0), y: by.y + (y?.off ?? 0) };
  };
  /** How far a drag has gone: with Shift along one way only, and by itself where the hand strayed a few pixels off a long straight pull. */
  const steer = (to: Pt, from: Pt, m: MouseEvent): Pt => {
    const x = to.x - from.x, y = to.y - from.y, stray = (off: number, along: number) => (m.shiftKey ? Math.abs(off) <= Math.abs(along) : Math.abs(off) * view.k <= 3 && Math.abs(along) > 6 * Math.abs(off));
    return stray(x, y) ? { x: 0, y } : stray(y, x) ? { x, y: 0 } : { x, y };
  };
  const place = (p: Pt, e: MouseEvent, but: readonly Spot[] = []): Pt => { const d = pull([p], { x: 0, y: 0 }, lines(but), e.ctrlKey || e.metaKey); return { x: Math.round(p.x + d.x), y: Math.round(p.y + d.y) }; };

  /** The handle or point under the pointer: the chosen shape's first, handles before the point they may lie on only when it is not nearer. */
  const hit = (p: Pt, reach: number): { spot: Spot; side: "in" | "out" | null } | null => {
    const { shapes } = desk.drawn, { shape, spots } = desk.selection, many = crowded();
    let best: { spot: Spot; side: "in" | "out" | null; far: number } | null = null;
    shapes.forEach((s, i) => s.nodes.forEach((q, k) => {
      if (many && i !== shape) return;
      const spot = { shape: i, node: k }, on = i === shape, near = (at: Pt, side: "in" | "out" | null, more: number) => {
        const far = Math.hypot(at.x - p.x, at.y - p.y) * view.k;
        if (far <= reach && (!best || far + more < best.far)) best = { spot, side, far: far + more };
      };
      near(q, null, on ? 0 : 2);
      if (on || spots.some((b) => same(b, spot))) for (const side of ["in", "out"] as const) if (q[side]) near(q[side]!, side, 0.5);
    }));
    return best;
  };

  const begin = (e: PointerEvent, move: NonNullable<typeof drag>, done: () => void) => {
    svg.setPointerCapture(e.pointerId);
    drag = move;
    dropped = done;
    held = { char: desk.char, drawing: store.get().settings.drawings[desk.char] };
  };
  const letGo = () => { drag = dropped = marquee = begun = null; touches = []; hand = []; snaps = { x: null, y: null }; };
  /** What the press had begun is put back. */
  const putBack = () => {
    if (begun) {
      pen = begun.pen;
      if (desk.drawn !== begun.drawn) { view = begun.view; desk.show(begun.drawn); }
      if (tool === "picture" && backdrop.there && backdrop.place !== begun.place) backdrop.put(begun.place);
    }
    letGo();
  };
  // Where the page is longer than the screen and the whole letter shows, an upright swipe scrolls the page.
  const scrolling = (e: PointerEvent) => {
    const from = !own && document.documentElement.scrollHeight > innerHeight + 1 ? scrollY : null;
    let scrolls: boolean | null = from === null ? false : null;
    return (m: PointerEvent): boolean => {
      const dx = Math.abs(m.clientX - e.clientX), dy = Math.abs(m.clientY - e.clientY);
      if (scrolls === null && Math.max(dx, dy) > 6) scrolls = dy > 1.5 * dx;
      if (scrolls) scrollTo(0, from! - (m.clientY - e.clientY));
      return !!scrolls;
    };
  };
  // By touch only what is chosen moves: a swipe over anything else moves the canvas, and a tap chooses it.
  const swipe = (e: PointerEvent, tap: () => void) => {
    const from = view, page = scrolling(e);
    let moved = false;
    begin(e, (_, m) => { if (!(moved ||= Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > 6) || page(m)) return; view = { ...from, x: from.x + m.clientX - e.clientX, y: from.y + m.clientY - e.clientY }; own = true; draw(); }, () => { if (!moved) tap(); });
  };
  // Two fingers move and zoom the canvas; what the first one had begun to change is put back.
  const fingers = new Map<number, Pt>();
  let begun: { drawn: Drawn; pen: Node[]; view: typeof view; place: Place } | null = null, pinch: { view: typeof view; mid: Pt; gap: number } | null = null;
  const spread = () => { const [a, b] = [...fingers.values()] as [Pt, Pt]; return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }; };
  const pinched = () => {
    const now = spread(), from = pinch!, r = svg.getBoundingClientRect(), k = Math.min(12, Math.max(0.08, (from.view.k * now.gap) / from.gap)), f = k / from.view.k;
    view = { k, x: now.mid.x - r.left - (from.mid.x - r.left - from.view.x) * f, y: now.mid.y - r.top - (from.mid.y - r.top - from.view.y) * f };
    own = true;
    draw();
  };
  const start = (e: PointerEvent) => {
    if (drag || !desk.ready) return;
    const wrote = !!writing, drawing = writing?.lines.length ? writing.at : null;
    svg.focus({ preventScroll: true });
    const p = point(e), first = { x: e.clientX, y: e.clientY };
    if (e.button === 1 || (e.button === 0 && panning)) {
      e.preventDefault();
      const from = view;
      return begin(e, (_, m) => { view = { ...from, x: from.x + m.clientX - first.x, y: from.y + m.clientY - first.y }; own = true; draw(); }, () => {});
    }
    if (e.button !== 0) return;
    e.preventDefault();
    if (tool === "pen") return penDown(e, p);
    if (tool === "brush") return brushDown(e, p);
    if (tool === "picture") return pictureDown(e, p);
    if (tool === "note") {
      // A press beside an open note only closes it.
      const write = () => { if (!wrote) openNote(null, { x: Math.round(p.x), y: Math.round(p.y) }); };
      if (e.pointerType === "touch") return swipe(e, write);
      // A drag draws a line; one more, right after another, goes with the same note.
      hand = [p];
      return begin(e, (q, m) => {
        const all = m.getCoalescedEvents?.() ?? [];
        hand = m.shiftKey ? [p, q] : [...hand, ...(all.length ? all.map(point) : [q])];
        draw();
      }, () => {
        const long = hand.some((q) => Math.hypot(q.x - p.x, q.y - p.y) * view.k > 6), line = long ? lineOf(hand) : null, end = hand.at(-1)!;
        hand = [];
        if (!line) { if (!long) write(); return; }
        const note = drawing && desk.notes.find((n) => n.x === drawing.x && n.y === drawing.y);
        if (note) openNote(note, note, [...(note.lines ?? []), line].slice(0, LINES_MAX)); else openNote(null, { x: Math.round(end.x), y: Math.round(end.y) }, [line]);
      });
    }
    const before = desk.drawn;
    if (tool !== "move") {
      const make = tool === "rectangle" ? rectangle : oval, a = place(p, e);
      let shape: Shape | null = null;
      return begin(e, (q, m) => {
        let b = place(q, m);
        if (m.shiftKey) { const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)); b = { x: a.x + Math.sign(b.x - a.x || 1) * side, y: a.y + Math.sign(b.y - a.y || 1) * side }; }
        shape = Math.abs(b.x - a.x) > 1 && Math.abs(b.y - a.y) > 1 ? make(ink(), a, b) : null;
        desk.show(shape ? { ...before, shapes: [...before.shapes, shape] } : before);
      }, () => {
        if (!shape) return desk.show(before);
        desk.editShapes([...before.shapes, shape], { shape: before.shapes.length, spots: [] });
        pick("move");
      });
    }
    const reach = e.pointerType === "touch" ? FINGER : REACH, on = hit(p, reach);
    let moved = false;
    const finish = () => { if (moved) desk.commit(); };
    // A press that stays put is a click, not a move.
    const going = (m: PointerEvent) => (moved ||= Math.hypot(m.clientX - first.x, m.clientY - first.y) > 3);
    const touched = e.pointerType === "touch", chosen = (i: number) => i === desk.selection.shape || desk.selection.spots.some((s) => s.shape === i);
    if (touched && on && !chosen(on.spot.shape)) return swipe(e, () => desk.select({ shape: on.spot.shape, spots: [on.spot] }));
    if (on?.side) {
      const { spot, side } = on, node = before.shapes[spot.shape]!.nodes[spot.node]!, others = lines([]);
      return begin(e, (q, m) => {
        if (!going(m)) return;
        let to = q;
        const level = Math.abs(q.y - node.y) * view.k < SNAP || (m.shiftKey && Math.abs(q.y - node.y) < Math.abs(q.x - node.x)), upright = Math.abs(q.x - node.x) * view.k < SNAP || (m.shiftKey && !level);
        if (!m.ctrlKey && !m.metaKey && (level || upright)) { to = level ? { x: q.x, y: node.y } : { x: node.x, y: q.y }; snaps = { x: null, y: null }; } else { const d = pull([q], { x: 0, y: 0 }, others, m.ctrlKey || m.metaKey); to = { x: q.x + d.x, y: q.y + d.y }; }
        // Alt lets one handle of a smooth point go its own way.
        const shapes = m.altKey && node.smooth ? setTurn(before.shapes, spot, "free") : before.shapes;
        desk.show({ ...before, shapes: moveHandle(shapes, spot, side, to) });
      }, finish);
    }
    if (on) {
      const { spot } = on, { spots } = desk.selection, had = spots.some((b) => same(b, spot));
      const next = e.shiftKey ? (had ? spots.filter((b) => !same(b, spot)) : [...spots, spot]) : had ? spots : [spot];
      // Points of more than one shape: no one shape is chosen, as with a box around them.
      const of = new Set(next.map((b) => b.shape));
      desk.select({ shape: of.size > 1 ? null : next[0]?.shape ?? spot.shape, spots: next });
      if (!next.some((b) => same(b, spot))) return;
      const grabbed = before.shapes[spot.shape]!.nodes[spot.node]!, others = lines(next);
      return begin(e, (q, m) => {
        if (!going(m)) return;
        const by = steer(q, p, m), d = pull([grabbed], by, others, m.ctrlKey || m.metaKey);
        desk.show({ ...before, shapes: moveNodes(before.shapes, next, by.x ? Math.round(d.x) : 0, by.y ? Math.round(d.y) : 0) });
      }, () => { if (!moved && !e.shiftKey) desk.select({ shape: spot.shape, spots: [spot] }); finish(); });
    }
    // The letter's sides: the ink stays where it is on the screen, the room beside it changes.
    const side = Math.abs(p.x - before.advance) * view.k < reach - 2 ? "right" : Math.abs(p.x) * view.k < reach - 2 ? "left" : null, room = roomOf(before);
    const edge = nearestEdge(before.shapes, p), under = (e.target as Element).closest<SVGElement>("[data-shape]");
    const onEdge = edge && edge.far * view.k < reach - 2 ? edge.shape : null;
    // By touch a level drag moves the side, an upright one the page or the canvas; at the foot, where the room's numbers stand, any does.
    if (side && onEdge === null) {
      const from = view, page = scrolling(e);
      let level: boolean | null = !touched || first.y > svg.getBoundingClientRect().bottom - 56 ? true : null;
      return begin(e, (q, m) => {
        const dx = m.clientX - first.x, dy = m.clientY - first.y;
        if (level === null && Math.hypot(dx, dy) > 6) level = Math.abs(dx) > 1.5 * Math.abs(dy);
        if (level === null) return;
        if (!level) { if (!page(m)) { view = { ...from, x: from.x + dx, y: from.y + dy }; own = true; draw(); } return; }
        if (!going(m)) return;
        own = true;
        if (side === "right") return desk.show(room ? setRoom(before, "right", room.right + q.x - p.x) : { ...before, advance: Math.max(0, Math.round(before.advance + q.x - p.x)) });
        const by = Math.round((m.clientX - first.x) / from.k);
        if (!room) return;
        view = { ...from, x: from.x + by * from.k };
        desk.show(setRoom(before, "left", room.left - by));
      }, finish);
    }
    const shape = onEdge ?? (under ? Number(under.dataset.shape) : null);
    if (shape !== null) {
      if (touched && !chosen(shape)) return swipe(e, () => desk.select({ shape, spots: [] }));
      // With more than this shape chosen, all that is chosen moves; a click still picks the one shape.
      const mine = before.shapes[shape]!.nodes.map((_, node) => ({ shape, node })), { spots: all } = desk.selection;
      const together = all.length > mine.length && mine.every((a) => all.some((b) => same(a, b)));
      if (!together && (shape !== desk.selection.shape || !e.shiftKey)) desk.select({ shape, spots: [] });
      const spots = together ? all : mine, box = boxOf([...new Set(spots.map((s) => s.shape))].map((i) => before.shapes[i]!)), others = lines(spots);
      return begin(e, (q, m) => {
        if (!going(m)) return;
        const by = steer(q, p, m), d = box ? pull([{ x: box.l, y: box.b }, { x: box.r, y: box.t }], by, others, m.ctrlKey || m.metaKey) : by;
        desk.show({ ...before, shapes: moveNodes(before.shapes, spots, by.x ? Math.round(d.x) : 0, by.y ? Math.round(d.y) : 0) });
      }, () => { if (!moved && together) desk.select({ shape, spots: [] }); finish(); });
    }
    // Nothing under the pointer: a box around the points to choose.
    const kept = e.shiftKey ? desk.selection.spots : [], page = touched ? scrolling(e) : () => false;
    let scrolled = false;
    begin(e, (q, m) => { if (page(m)) { scrolled = true; marquee = null; } else if (going(m)) { marquee = { a: p, b: q }; draw(); } }, () => {
      const box = marquee;
      marquee = null;
      if (scrolled) return;
      if (!box) return desk.select({ shape: null, spots: [] });
      const [l, r] = [box.a.x, box.b.x].sort((a, b) => a - b), [b, u] = [box.a.y, box.b.y].sort((a, b) => a - b);
      const inside = before.shapes.flatMap((s, i) => s.nodes.flatMap((q, node) => (q.x >= l! && q.x <= r! && q.y >= b! && q.y <= u! ? [{ shape: i, node }] : [])));
      const spots = [...kept, ...inside.filter((s) => !kept.some((k) => same(k, s)))], of = new Set(spots.map((s) => s.shape));
      desk.select({ shape: of.size === 1 ? spots[0]!.shape : null, spots });
    });
  };

  // The pen: a click is a sharp point, a press and drag a smooth one; the first point again, or Enter, closes the shape.
  function penDown(e: PointerEvent, p: Pt) {
    const first = pen[0];
    if (first && pen.length > 1 && Math.hypot(first.x - p.x, first.y - p.y) * view.k < REACH + 2) {
      // Two straight points close to nothing yet. The rest waits for the release: a second finger may come to zoom.
      if (pen.length > 2 || pen.some((n) => n.out)) begin(e, () => {}, () => endPen(true));
      return;
    }
    const a = place(p, e), i = pen.length;
    pen = [...pen, a];
    draw();
    begin(e, (q) => {
      if (Math.hypot(q.x - p.x, q.y - p.y) * view.k < 4) return;
      const out = { x: Math.round(q.x), y: Math.round(q.y) };
      pen = pen.map((n, k) => (k === i ? { ...a, out, in: { x: 2 * a.x - out.x, y: 2 * a.y - out.y }, smooth: true } : n));
      at = null;
      draw();
    }, () => {});
  }
  // The brush: a pen's pressure makes it wider or narrower; Shift draws a straight line.
  function brushDown(e: PointerEvent, p: Pt) {
    const wide = (m: PointerEvent) => (m.pointerType === "pen" ? 0.35 + 1.3 * m.pressure : 1), first: Touch = { ...p, wide: wide(e) }, before = desk.drawn;
    touches = [first];
    at = p;
    draw();
    begin(e, (q, m) => {
      const all = m.getCoalescedEvents?.() ?? [], fresh = (all.length ? all : [m]).map((c) => ({ ...point(c), wide: wide(c) }));
      touches = m.shiftKey ? [first, { ...q, wide: 1 }] : [...touches, ...fresh];
      at = q;
      draw();
    }, () => {
      const shape = strokeShape(touches, desk.nib, ink());
      stroked = shape && { touches, shape, nib: desk.nib };
      touches = [];
      if (shape) desk.editShapes([...before.shapes, shape], { shape: null, spots: [] });
    });
  }
  let resting = 0;
  const restroke = () => {
    const last = desk.drawn.shapes.at(-1);
    if (!stroked || tool !== "brush" || stroked.nib === desk.nib || last !== stroked.shape) return;
    const shape = strokeShape(stroked.touches, desk.nib, last.ink);
    if (!shape) return;
    stroked = { ...stroked, shape, nib: desk.nib };
    desk.show({ ...desk.drawn, shapes: [...desk.drawn.shapes.slice(0, -1), shape] });
    clearTimeout(resting);
    resting = window.setTimeout(() => desk.commit(), 200);
  };
  // The picture: a click traces the letter there, a drag moves it, a corner sizes it from the one across.
  function pictureDown(e: PointerEvent, p: Pt) {
    if (!backdrop.there) return;
    const from = backdrop.place, corners = rim(), reach = (e.pointerType === "touch" ? FINGER : REACH) / view.k, corner = corners.findIndex((c) => Math.hypot(c.x - p.x, c.y - p.y) <= reach), across = corners[(corner + 2) % 4]!;
    let moved = false;
    begin(e, (q, m) => {
      if (!(moved ||= Math.hypot(q.x - p.x, q.y - p.y) * view.k > 3)) return;
      nothing = false;
      if (corner < 0) return backdrop.put({ ...from, x: from.x + q.x - p.x, y: from.y + (m.shiftKey ? 0 : q.y - p.y) });
      const by = Math.max(0.02, Math.hypot(q.x - across.x, q.y - across.y) / Math.hypot(corners[corner]!.x - across.x, corners[corner]!.y - across.y));
      backdrop.put({ ...from, k: from.k * by, x: across.x + (from.x - across.x) * by, y: across.y + (from.y - across.y) * by });
    }, () => { if (!moved && corner < 0) void traceAt(p, e.shiftKey); });
  }
  function endPen(keep: boolean) {
    const nodes = pen;
    pen = [];
    at = null;
    if (keep && (nodes.length > 2 || (nodes.length === 2 && nodes.some((n) => n.out)))) {
      desk.editShapes([...desk.drawn.shapes, { ink: ink(), nodes }], { shape: desk.drawn.shapes.length, spots: [] });
      pick("move");
    } else draw();
  }

  svg.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) {
        e.preventDefault();
        svg.setPointerCapture(e.pointerId);
        putBack();
        pinch = { view, ...spread() };
      }
      if (fingers.size > 1) return;
    }
    if (!drag) begun = { drawn: desk.drawn, pen, view, place: backdrop.place };
    press = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    start(e);
  });
  svg.addEventListener("pointermove", (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) { if (fingers.size === 2) pinched(); return; }
    const p = point(e);
    if (drag) { drag(p, e); return; }
    if (pen.length) { at = place(p, e); draw(); }
    else if (tool === "brush" && e.pointerType !== "touch") { at = p; draw(); }
  });
  svg.addEventListener("pointerleave", () => { if (tool === "brush" && !drag) { at = null; draw(); } });
  const end = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    if (pinch) { if (!fingers.size) pinch = null; return; }
    const done = dropped;
    drag = dropped = null;
    snaps = { x: null, y: null };
    done?.();
    draw();
  };
  // The browser tells of no double click once the first press has drawn the shape under it anew, so it is counted here.
  let press: Pt | null = null, tapped: (Pt & { readonly at: number }) | null = null;
  svg.addEventListener("pointerup", (e) => {
    const still = press && !pinch && Math.hypot(press.x - e.clientX, press.y - e.clientY) <= 4, again = still && tapped && e.timeStamp - tapped.at < 450 && Math.hypot(tapped.x - e.clientX, tapped.y - e.clientY) <= 6;
    end(e);
    tapped = still && !again ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
    if (again) twice(e);
  });
  svg.addEventListener("pointercancel", (e) => { if (!pinch) putBack(); press = tapped = null; end(e); });
  // On an edge a double click adds a point; on a point it turns it from sharp to smooth and back.
  const twice = (e: PointerEvent) => {
    if (tool !== "move" || !desk.ready) return;
    const p = point(e), on = hit(p, e.pointerType === "touch" ? FINGER : REACH), { shapes } = desk.drawn;
    if (on && !on.side) {
      const node = shapes[on.spot.shape]!.nodes[on.spot.node]!;
      return desk.editShapes(setTurn(shapes, on.spot, turnOf(node) === "sharp" ? "smooth" : "sharp"), { shape: on.spot.shape, spots: [on.spot] });
    }
    const edge = nearestEdge(shapes, p);
    if (edge && edge.far * view.k < REACH) desk.editShapes(addNode(shapes, edge, edge.t), { shape: edge.shape, spots: [{ shape: edge.shape, node: edge.node + 1 }] });
  };
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) return zoom(Math.exp(-e.deltaY / 400), e.clientX - r.left, e.clientY - r.top);
    view = { ...view, x: view.x - (e.shiftKey ? e.deltaY : e.deltaX), y: view.y - (e.shiftKey ? 0 : e.deltaY) };
    own = true;
    draw();
  }, { passive: false });

  let panning = false;
  const setPanning = (on: boolean) => { panning = on; svg.classList.toggle("is-panning", on); };
  document.addEventListener("keyup", (e) => { if (e.key === " ") setPanning(false); });
  /** Whether the keys are the drawing's: on it, beside it, in its panel or on its own letter in the list. */
  const atLetter = () => { const focus = document.activeElement; return focus === document.body || el.contains(focus) || !!focus?.closest('.letter-panel, .letter-cell[aria-current="true"]'); };
  /** The shapes chosen, whole or by a point. */
  const picked = () => { const { shape, spots } = desk.selection; return new Set(shape !== null ? [shape] : spots.map((s) => s.shape)); };
  document.addEventListener("keydown", (e) => {
    const focus = document.activeElement, here = focus === svg || focus === document.body;
    // In a menu of choices the letters pick one.
    if (!shown || e.defaultPrevented || typing(focus) || focus instanceof HTMLSelectElement) return;
    const { shapes } = desk.drawn, { shape, spots } = desk.selection, key = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
    const whole = (i: number) => shapes[i]!.nodes.map((_, node) => ({ shape: i, node })), chosen = spots.length ? spots : shape !== null && shapes[shape] ? whole(shape) : [];
    // The middle of what is seen, where a tool works from the keyboard.
    const middle = () => ({ x: Math.round((width / 2 - view.x) / view.k), y: Math.round((view.y - height / 2) / view.k) });
    const does = (): boolean => {
      if (command && !e.altKey) {
        // Beside the drawing, its panel and its own letter in the list these keys are the page's own.
        if (!atLetter()) return false;
        if (key === "a") { desk.select({ shape: shapes.length === 1 ? 0 : null, spots: shapes.flatMap((_, i) => whole(i)) }); return true; }
        const of = shapes.filter((_, i) => picked().has(i));
        if (key === "d" && of.length) { desk.editShapes([...shapes, ...moveNodes(of, of.flatMap((s, i) => s.nodes.map((_, node) => ({ shape: i, node }))), 20, 0)], { shape: shapes.length, spots: [] }); return true; }
        return false;
      }
      if (e.altKey) return false;
      const byKey = TOOLS.find(([, k]) => k.toLowerCase() === key);
      if (byKey && (byKey[0] !== "note" || !toolButtons.at(-1)!.hidden)) { choose(byKey[0]); return true; }
      if (key === "x") { setCut(!cut); return true; }
      if (key === "+" || key === "=") { zoom(1.25); return true; }
      if (key === "-") { zoom(0.8); return true; }
      if (key === "0") { own = false; fit(); return true; }
      // Delete works from the list of shapes and from the letter's own place in the list too.
      if (!here && !((key === "delete" || key === "backspace") && focus?.closest('.shape-rows, .letter-cell[aria-current="true"]'))) return false;
      if (key === " ") { setPanning(true); return true; }
      if (key === "enter" && pen.length) { endPen(true); return true; }
      if (key === "enter" && desk.ready && focus === svg) {
        const { x, y } = middle();
        if (tool === "note") { openNote(null, { x, y }); return true; }
        if (tool === "picture" && backdrop.there) { void traceAt({ x, y }, e.shiftKey); return true; }
        if (tool === "rectangle" || tool === "oval") {
          desk.editShapes([...shapes, (tool === "oval" ? oval : rectangle)(ink(), { x: x - 100, y: y - 100 }, { x: x + 100, y: y + 100 })], { shape: shapes.length, spots: [] });
          pick("move");
          return true;
        }
      }
      // One point after another of the shape that is picked.
      if ((key === "." || key === ",") && tool === "move") {
        const of = shape ?? spots[0]?.shape, n = of === undefined ? 0 : shapes[of]?.nodes.length ?? 0;
        if (of === undefined || !n) return false;
        const by = key === "." ? 1 : -1, from = spots.length === 1 ? spots[0]!.node : by > 0 ? -1 : 0;
        desk.select({ shape: of, spots: [{ shape: of, node: (from + by + n) % n }] });
        return true;
      }
      if (key === "escape") {
        if (pen.length) endPen(false);
        else if (stroked) { stroked = null; draw(); }
        else if (tool !== "move") pick("move");
        else desk.select({ shape: spots.length ? shape : null, spots: [] });
        return true;
      }
      if (key === "delete" || key === "backspace") {
        if (pen.length) { unpoint(); return true; }
        if (!chosen.length) return false;
        desk.editShapes(removeNodes(shapes, chosen), { shape: null, spots: [] });
        return true;
      }
      const step = e.shiftKey ? 10 : 1, by = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, step], arrowdown: [0, -step] }[key];
      // The cross stays in the middle, so the letter goes under it.
      if (by && tool === "note") { view = { ...view, x: view.x - by[0]! * view.k, y: view.y + by[1]! * view.k }; own = true; draw(); return true; }
      if (by && tool === "picture" && backdrop.there) { backdrop.put({ ...backdrop.place, x: backdrop.place.x + by[0]!, y: backdrop.place.y + by[1]! }); return true; }
      if (!by || !chosen.length) return false;
      desk.editShapes(moveNodes(shapes, chosen, by[0]!, by[1]!));
      return true;
    };
    if (does()) e.preventDefault();
  });

  // A picture dropped or pasted here goes under the letter; any other file goes on to the page.
  const pictureIn = (list: FileList | undefined) => [...(list ?? [])].find((f) => f.type.startsWith("image/"));
  el.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.type.startsWith("image/"))) { e.preventDefault(); e.stopPropagation(); e.dataTransfer!.dropEffect = "copy"; } });
  el.addEventListener("drop", (e) => { const f = pictureIn(e.dataTransfer?.files); if (f) { e.preventDefault(); e.stopPropagation(); lay(f); } });
  // Shapes are copied through the computer's clipboard, so what was copied last, a shape here or a picture elsewhere, is what is pasted.
  const copy = (e: ClipboardEvent) => {
    const at = picked(), { shapes } = desk.drawn, of = shapes.filter((_, i) => at.has(i));
    if (!shown || !of.length || typing(document.activeElement) || !atLetter() || getSelection()?.toString()) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", desk.char);
    copied = of;
    if (e.type === "cut") desk.editShapes(shapes.filter((_, i) => !at.has(i)), { shape: null, spots: [] });
  };
  document.addEventListener("copy", copy);
  document.addEventListener("cut", copy);
  document.addEventListener("paste", (e) => {
    if (!shown || typing(document.activeElement)) return;
    const f = pictureIn(e.clipboardData?.files), { shapes } = desk.drawn;
    if (f) lay(f);
    else if (copied.length && atLetter()) desk.editShapes([...shapes, ...copied], { shape: shapes.length, spots: [] });
    else return;
    e.preventDefault();
  });
  backdrop.subscribe(() => { if (tool === "picture" && !backdrop.there && backdrop.state !== "reading") pick("move"); draw(); });

  // An empty letter has nothing to move: the brush is taken up for it, and put down again at the next drawn one.
  let brushed = false;
  const takeUp = () => {
    const empty = desk.blank && !desk.drawn.shapes.length;
    if (empty && tool === "move") { pick("brush"); brushed = true; } else if (!empty && brushed) { if (tool === "brush") pick("move"); brushed = false; }
  };
  desk.subscribe((news) => {
    // Nothing can be cut from an empty letter: its first shape adds ink.
    cutButton.disabled = !desk.drawn.shapes.length;
    if (cut && cutButton.disabled) setCut(false);
    if (!shown) return;
    if (news === "note" && desk.wanted) return openNote(desk.wanted, desk.wanted);
    if (news === "tool") { if (desk.tool !== tool) pick(desk.tool); restroke(); }
    if (news === "letter") {
      clearTimeout(resting);
      // An undo under a press changed the letter: what the press goes on with is gone.
      if (drag && held && (held.char !== desk.char || held.drawing !== store.get().settings.drawings[desk.char])) letGo();
      // The same letter comes again once its font is made, the stroke still in it.
      if (desk.drawn.shapes.at(-1) !== stroked?.shape) stroked = null;
      // Another letter is fitted anew; an undo leaves the view where the user took it.
      if (seen !== desk.char) { endPen(false); marquee = null; own = false; }
      if (seen !== desk.char) setCut(false);
      seen = desk.char;
      nothing = false;
      takeUp();
      fit();
    }
    draw();
  });
  store.subscribe((now, before) => { if (now.sample !== before.sample || now.text !== before.text || now.settings !== before.settings) draw(); });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => {
    const r = svg.getBoundingClientRect();
    if (!r.width || (r.width === width && r.height === height)) return;
    width = r.width;
    height = r.height;
    fit();
    draw();
  }).observe(svg);
  svg.dataset.tool = pins.dataset.tool = tool;

  return {
    el,
    line,
    get shown() { return shown; },
    show(on) {
      if (on === shown) return;
      shown = on;
      el.hidden = !on;
      if (on) { desk.wake(); takeUp(); draw(); } else { closeNote(true); endPen(false); }
    },
  };
}
