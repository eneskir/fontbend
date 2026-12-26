/** The Draw view's panel, in the place of Adjust: the open letter's room on each side, its shapes, and the chosen shape or points. */
import { boxOf, flipped, moveNodes, removeNodes, reordered, resized, roomOf, setRoom, setTurn, turnOf, type Box, type Turn } from "../core/shapeEdit";
import { charName } from "../core/draw";
import { joins } from "../core/ligatures";
import type { Shape } from "../core/shapes";
import { variantOf } from "../core/variants";
import { t, num, type Key } from "../i18n";
import type { Backdrop } from "./backdrop";
import type { Desk } from "./desk";
import { choice } from "./choice";
import { h, listStep } from "./dom";
import { slider, type Slider } from "./slider";

const ROOM = { min: -100, max: 300 };

/** What a shape looks like, for its row: a rectangle, an oval, or any other. */
function kind({ nodes }: Shape): Key {
  const level = nodes.every((p, i) => { const q = nodes[(i + 1) % nodes.length]!; return !p.in && !p.out && (p.x === q.x || p.y === q.y); });
  return nodes.length === 4 && level ? "desk.rectangle" : nodes.length === 4 && nodes.every((p) => p.smooth) ? "desk.oval" : "desk.shape";
}

export function letterPanel(desk: Desk, backdrop: Backdrop, alphabet: () => void): HTMLElement {
  const title = h("h2", { class: "title" });
  const reset = h("button", { class: "text-button", type: "button", onclick: () => desk.reset() }, t("desk.reset"));
  const note = h("p", { class: "meta" });
  const followsBox = h("input", { type: "checkbox", class: "check", onchange: () => desk.setFollows(followsBox.checked) }) as HTMLInputElement;
  const follows = h("label", { class: "coding-all letter-follows", hidden: true }, followsBox, h("span", {}, t("desk.follows"), h("span", { class: "meta" }, t("desk.followsNote"))));
  const rooms = h("div", { class: "axis-list" });
  let sliders: { left: Slider; right: Slider } | null = null, resting = 0, sliding = false, from = "";
  // The ruler's mark stands where the drawing left the room; only the slider's own moves count from it.
  const buildRooms = () => {
    const room = roomOf(desk.drawn);
    from = JSON.stringify(room);
    rooms.hidden = !room;
    if (!room) { sliders = null; rooms.replaceChildren(); return; }
    const one = (side: "left" | "right") => slider({ label: t(side === "left" ? "tweak.left" : "tweak.right"), showRange: true,
      axis: { tag: side, min: Math.min(ROOM.min, room[side]), default: room[side], max: Math.max(ROOM.max, room[side]), synthetic: "drawn" },
      onInput: (v) => {
        sliding = true;
        desk.show(setRoom(desk.drawn, side, v));
        clearTimeout(resting);
        resting = window.setTimeout(() => { desk.commit(); sliding = false; }, 200);
      } });
    sliders = { left: one("left"), right: one("right") };
    rooms.replaceChildren(sliders.left.el, sliders.right.el);
  };

  // Said once a letter that kept to its sides goes past one: a corner dragged over the line, mostly.
  const past = h("p", { class: "meta letter-past", role: "status", hidden: true }, t("desk.pastSide"));
  let began: { readonly char: string; readonly room: { readonly left: number; readonly right: number } | null } = { char: "", room: null };

  const rows = h("ul", { class: "shape-rows", role: "listbox", "aria-label": t("desk.shapes") });
  rows.addEventListener("keydown", (e) => {
    const all = [...rows.children] as HTMLElement[], i = all.indexOf(document.activeElement as HTMLElement), next = i < 0 ? null : listStep(e.key, i, all.length);
    if (next === null) return;
    e.preventDefault();
    desk.select({ shape: next, spots: [] });
    (rows.children[next] as HTMLElement).focus();
  });
  const shapesBox = h("div", {}, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.shapes")), h("button", { class: "text-button", type: "button", onclick: () => desk.editShapes([], { shape: null, spots: [] }) }, t("desk.clear"))), rows);

  const change = (to: (s: Shape) => Shape) => { const { shape } = desk.selection; if (shape !== null) desk.editShapes(desk.drawn.shapes.map((s, i) => (i === shape ? to(s) : s))); };
  const inks = choice("desk.does", [["add", "desk.adds"], ["cut", "desk.cuts"]], (id) => change((s) => ({ ...s, ink: id as Shape["ink"] })));
  const field = (key: Key, set: (v: number) => void) => {
    const input = h("input", { class: "input", type: "text", inputmode: "numeric", autocomplete: "off", onfocus: () => input.select(), ondblclick: () => input.select(), onchange: () => { const v = Math.round(Number(input.value.replace(",", ".").replace("−", "-"))); if (input.value.trim() && Number.isFinite(v) && Math.abs(v) < 10000) set(v); fill(); } }) as HTMLInputElement;
    input.addEventListener("keydown", (e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); set(Number(input.value) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)); } });
    return { el: h("label", { class: "shape-field meta" }, t(key), input), input };
  };
  /** The chosen shape's box with one side changed. */
  const boxed = (to: (b: Box) => Box) => change((s) => { const b = boxOf([s])!; return resized(s, b, to(b)); });
  const fields = {
    x: field("desk.x", (v) => boxed((b) => ({ ...b, l: v, r: v + b.r - b.l }))), y: field("desk.y", (v) => boxed((b) => ({ ...b, b: v, t: v + b.t - b.b }))),
    w: field("desk.width", (v) => boxed((b) => ({ ...b, r: b.l + Math.max(1, v) }))), h: field("desk.height", (v) => boxed((b) => ({ ...b, t: b.b + Math.max(1, v) }))),
  };
  const act = (key: Key, icon: string, run: () => void) => h("button", { class: "icon-button", type: "button", title: t(key), "aria-label": t(key), onclick: run }, h("span", { class: `icon icon-${icon}`, "aria-hidden": "true" }));
  const move = (by: 1 | -1) => { const { shape } = desk.selection, { shapes } = desk.drawn; if (shape !== null && shapes[shape + by]) desk.editShapes(reordered(shapes, shape, shape + by), { shape: shape + by, spots: [] }); };
  const up = act("desk.earlier", "up", () => move(-1)), down = act("desk.later", "down", () => move(1));
  const shapeTitle = h("h3", { class: "label" });
  const shapeBox = h("div", {}, h("div", { class: "panel-head is-sub" }, shapeTitle), inks.el, h("div", { class: "shape-fields" }, ...Object.values(fields).map((f) => f.el)),
    h("div", { class: "shape-acts" }, up, down,
      act("desk.flipAcross", "flip-across", () => change((s) => flipped([s], "across")[0]!)), act("desk.flipDown", "flip-down", () => change((s) => flipped([s], "down")[0]!)),
      act("desk.copy", "copy", () => { const { shape } = desk.selection, { shapes } = desk.drawn, s = shapes[shape ?? -1]; if (s) desk.editShapes([...shapes, ...moveNodes([s], s.nodes.map((_, node) => ({ shape: 0, node })), 20, 0)], { shape: shapes.length, spots: [] }); }),
      act("desk.delete", "bin", () => { const { shape } = desk.selection; desk.editShapes(desk.drawn.shapes.filter((_, i) => i !== shape), { shape: null, spots: [] }); })));
  const pointTitle = h("h3", { class: "label" });
  const turns = choice("desk.points", [["sharp", "desk.sharp"], ["smooth", "desk.smooth"], ["free", "desk.free"]], (id) => desk.editShapes(desk.selection.spots.reduce((shapes, spot) => setTurn(shapes, spot, id as Turn), [...desk.drawn.shapes])));
  /** The lowest left of the chosen points; a new number moves them all by the difference. */
  const placeOf = () => {
    const { drawn: { shapes }, selection: { spots } } = desk, nodes = spots.flatMap((s) => shapes[s.shape]?.nodes[s.node] ?? []);
    return nodes.length ? { x: Math.min(...nodes.map((n) => n.x)), y: Math.min(...nodes.map((n) => n.y)) } : null;
  };
  const place = (side: "x" | "y", v: number) => {
    const at = placeOf();
    if (at) desk.editShapes(moveNodes(desk.drawn.shapes, desk.selection.spots, side === "x" ? v - at.x : 0, side === "y" ? v - at.y : 0));
  };
  const places = { x: field("desk.x", (v) => place("x", v)), y: field("desk.y", (v) => place("y", v)) };
  const pointBox = h("div", {}, h("div", { class: "panel-head is-sub" }, pointTitle, h("button", { class: "text-button", type: "button", onclick: () => desk.editShapes(removeNodes(desk.drawn.shapes, desk.selection.spots), { shape: null, spots: [] }) }, t("desk.delete"))), turns.el, h("div", { class: "shape-fields" }, places.x.el, places.y.el));

  // The tool in hand: how wide the brush is, how the picture shows.
  const number = (key: Key, axis: { min: number; default: number; max: number }, unit: string, onInput: (v: number) => void) => slider({ label: t(key), unit, showRange: true, axis: { tag: key, ...axis, synthetic: "drawn" }, onInput });
  const nib = number("desk.nib", { min: 10, default: 80, max: 240 }, "", (v) => desk.setNib(v));
  const brushBox = h("div", { class: "axis-list", hidden: true }, nib.el, h("p", { class: "meta" }, t("desk.nibNote")));
  const fade = number("desk.pictureShows", { min: 10, default: 50, max: 100 }, "%", (v) => backdrop.fade(v / 100)), lean = number("desk.pictureTurn", { min: -20, default: 0, max: 20 }, "°", (v) => backdrop.put({ ...backdrop.place, a: (v * Math.PI) / 180 }));
  const pictureBox = h("div", { class: "letter-picture", hidden: true }, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.picture")), h("button", { class: "text-button", type: "button", onclick: () => backdrop.remove() }, t("desk.pictureRemove"))),
    h("p", { class: "meta" }, t("desk.pictureNote")), h("div", { class: "axis-list" }, fade.el, lean.el));

  const plus = () => h("span", { class: "icon icon-plus", "aria-hidden": "true" });
  const another = h("button", { class: "text-button letter-another", type: "button", onclick: () => { const key = desk.another; if (key) desk.open(key); } }, plus(), t("desk.another"));
  const ready = h("button", { class: "text-button letter-ready", type: "button", onclick: alphabet }, plus(), t("desk.ready"));

  const el = h("section", { class: "panel letter-panel", "aria-label": t("desk.title"), hidden: true },
    h("div", { class: "panel-head" }, title, reset), note, follows, ready, brushBox, pictureBox, rooms, past, another, shapesBox, pointBox, shapeBox);

  let rowsFor = "";
  function fill() {
    const { char, drawn: { shapes }, selection: { shape, spots } } = desk, chosen = shape !== null ? shapes[shape] : undefined;
    title.textContent = t(joins(char) ? "desk.letters" : "desk.letter", { char: charName(char) });
    const drawn = desk.isDrawn(char);
    brushBox.hidden = desk.tool !== "brush";
    pictureBox.hidden = desk.tool !== "picture" || !backdrop.there;
    nib.set(desk.nib);
    fade.set(Math.round(backdrop.opacity * 100));
    lean.set(Math.round((backdrop.place.a * 1800) / Math.PI) / 10);
    // In an empty alphabet there is no letter of the font's own to go back to.
    reset.hidden = desk.blank ? !desk.changedSinceOpened : !drawn && shapes.length > 0;
    reset.textContent = t(desk.changedSinceOpened ? "desk.reset" : "desk.resetOwn");
    another.hidden = !desk.ready || !desk.another || (desk.blank && !shapes.length);
    note.textContent = variantOf(char) ? t("desk.other") : joins(char) && !drawn && shapes.length ? t("desk.join", { char }) : desk.blank ? (shapes.length ? "" : t("desk.start")) : drawn ? (desk.home ? t("desk.yoursAt", { weight: num(desk.home) }) : t("desk.yours")) : t("desk.fonts");
    note.hidden = !note.textContent;
    follows.hidden = desk.follows === null;
    followsBox.checked = desk.follows === true;
    ready.hidden = !desk.blank;
    const room = roomOf(desk.drawn);
    if (began.char !== char || !began.room) began = { char, room };
    past.hidden = !room || !((room.left < 0 && (began.room?.left ?? 0) >= 0) || (room.right < 0 && (began.room?.right ?? 0) >= 0));
    if (!sliding && !rooms.contains(document.activeElement) && from !== JSON.stringify(room)) buildRooms();
    if (room && sliders) { sliders.left.set(room.left); sliders.right.set(room.right); }
    const key = shapes.map((s) => `${s.ink}${kind(s)}${s.nodes.length}`).join();
    if (rowsFor !== key) {
      rowsFor = key;
      const focused = rows.contains(document.activeElement);
      rows.replaceChildren(...shapes.map((s, i) => h("li", { class: "shape-row", role: "option", tabindex: "-1", onclick: () => desk.select({ shape: i, spots: [] }) },
        h("span", { class: "shape-sign", "aria-label": t(s.ink === "add" ? "desk.adds" : "desk.cuts") }, s.ink === "add" ? "+" : "−"), h("span", { class: "shape-name" }, t(kind(s))), h("span", { class: "shape-points" }, t("desk.pointCount", { n: num(s.nodes.length) })))));
      if (focused) (rows.children[shape ?? 0] as HTMLElement | undefined)?.focus();
    }
    [...rows.children].forEach((r, i) => { r.setAttribute("aria-selected", String(i === shape)); (r as HTMLElement).tabIndex = i === (shape ?? 0) ? 0 : -1; });
    shapesBox.hidden = !shapes.length;
    pointBox.hidden = !spots.length;
    if (spots.length) {
      pointTitle.textContent = spots.length === 1 ? t("desk.onePoint") : t("desk.pointCount", { n: num(spots.length) });
      const kinds = new Set(spots.map((s) => { const node = shapes[s.shape]?.nodes[s.node]; return node && turnOf(node); }));
      turns.set(kinds.size === 1 ? [...kinds][0] ?? null : null);
      const at = placeOf();
      if (at) for (const [f, v] of [[places.x, at.x], [places.y, at.y]] as const) if (document.activeElement !== f.input || !f.input.value) f.input.value = String(v);
    }
    shapeBox.hidden = !chosen;
    if (!chosen) return;
    shapeTitle.textContent = t(kind(chosen));
    inks.set(chosen.ink);
    up.disabled = shape === 0;
    down.disabled = shape === shapes.length - 1;
    const b = boxOf([chosen]);
    if (b) for (const [f, v] of [[fields.x, b.l], [fields.y, b.b], [fields.w, b.r - b.l], [fields.h, b.t - b.b]] as const) if (document.activeElement !== f.input || !f.input.value) f.input.value = String(v);
  }
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (!el.hidden) fill(); });
  };
  desk.subscribe((news) => {
    if (news === "letters") return;
    if (news === "letter") { clearTimeout(resting); sliding = false; buildRooms(); }
    later();
  });
  backdrop.subscribe(later);
  new MutationObserver(() => { if (!el.hidden) { buildRooms(); fill(); } }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  return el;
}
