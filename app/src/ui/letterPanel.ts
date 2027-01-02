/** The Draw view's panel, in the place of Adjust: the open letter's room on each side, its shapes, and the chosen shape or points. */
import { boxOf, flipped, moveNodes, removeNodes, reordered, resized, roomOf, setRoom, setTurn, turnOf, type Box, type Turn } from "../core/shapeEdit";
import { charName } from "../core/draw";
import { KITS, KIT_IDS, type Kit } from "../core/kit";
import { joins } from "../core/ligatures";
import { drawnOutline, type Shape } from "../core/shapes";
import { variantOf } from "../core/variants";
import { t, tn, num, type Key } from "../i18n";
import { letterPicture, tileLetters } from "./alphabet";
import type { Backdrop } from "./backdrop";
import type { Desk } from "./desk";
import { choice } from "./choice";
import { h, keepChosen, listStep } from "./dom";
import { CAN } from "./live";
import { ORDER, inCell } from "./letterList";
import { slider, type Slider } from "./slider";

const ROOM = { min: -100, max: 300 };

/** What a shape looks like, for its row: a rectangle, an oval, or any other. */
function kind({ nodes }: Shape): Key {
  const level = nodes.every((p, i) => { const q = nodes[(i + 1) % nodes.length]!; return !p.in && !p.out && (p.x === q.x || p.y === q.y); });
  return nodes.length === 4 && level ? "desk.rectangle" : nodes.length === 4 && nodes.every((p) => p.smooth) ? "desk.oval" : "desk.shape";
}

/** `alphabet` puts a ready one under the letters; `fonts` shows the list, where another font is picked to draw on; `hand` is the handwriting's row, whose news come to its note. */
export function letterPanel(desk: Desk, backdrop: Backdrop, alphabet: (kit: Kit) => void, fonts: () => void, hand: (say: (text: string) => void) => HTMLElement): HTMLElement {
  const title = h("h2", { class: "title" });
  const lockIcon = h("span", { "aria-hidden": "true" }), lock = h("button", { class: "icon-button letter-lock", type: "button", onclick: () => desk.setLocked(!desk.isLocked(desk.char)) }, lockIcon);
  const notesHow = h("p", { class: "meta" }, t("desk.notesHow")), askNow = h("button", { class: "primary-button is-wide", type: "button", onclick: () => desk.asker?.send?.() });
  const noteRows = h("ol", { class: "note-rows" }), notesBox = h("div", { class: "letter-notes", hidden: true }, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.notes"))), noteRows, notesHow, askNow);
  const reset = h("button", { class: "text-button", type: "button", onclick: () => desk.reset() }, t("desk.reset"));
  const note = h("p", { class: "meta" });
  const followsBox = h("input", { type: "checkbox", class: "check", onchange: () => desk.setFollows(followsBox.checked) }) as HTMLInputElement;
  const follows = h("label", { class: "coding-all letter-follows", hidden: true }, followsBox, h("span", {}, t("desk.follows")));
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
    const all = [...rows.children] as HTMLElement[], i = all.indexOf(document.activeElement as HTMLElement), next = i < 0 ? null : e.key === "Enter" || e.key === " " ? i : listStep(e.key, i, all.length);
    if (next === null) return;
    e.preventDefault();
    desk.select({ shape: next, spots: [] });
    (rows.children[next] as HTMLElement).focus();
  });
  const shapesBox = h("div", {}, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.shapes")), h("button", { class: "text-button", type: "button", onclick: () => desk.editShapes([], { shape: null, spots: [] }) }, t("desk.clear"))), rows);

  const change = (to: (s: Shape) => Shape) => { const { shape } = desk.selection; if (shape !== null) desk.editShapes(desk.drawn.shapes.map((s, i) => (i === shape ? to(s) : s))); };
  const inks = choice("desk.does", [["add", "desk.adds"], ["cut", "desk.cuts"]], (id) => change((s) => ({ ...s, ink: id as Shape["ink"] })));
  const field = (key: Key, set: (v: number) => void) => {
    const input = h("input", { class: "input", type: "text", inputmode: "numeric", autocomplete: "off", onfocus: () => input.select(), onmousedown: keepChosen, ondblclick: () => input.select(), onchange: () => { put(); fill(); } }) as HTMLInputElement;
    /** Sets the number typed, `by` more; anything else is left alone. */
    const put = (by = 0) => { const v = Math.round(Number(input.value.replace(",", ".").replace("−", "-"))) + by; if (input.value.trim() && Number.isFinite(v) && Math.abs(v) < 10000) { set(v); if (by) input.value = String(v); } };
    input.addEventListener("keydown", (e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); put((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)); } });
    return { el: h("label", { class: "shape-field meta" }, t(key), input), input };
  };
  /** The chosen shape's box with one side changed. */
  const boxed = (to: (b: Box) => Box) => change((s) => { const b = boxOf([s])!; return resized(s, b, to(b)); });
  const fields = {
    x: field("desk.x", (v) => boxed((b) => ({ ...b, l: v, r: v + b.r - b.l }))), y: field("desk.y", (v) => boxed((b) => ({ ...b, b: v, t: v + b.t - b.b }))),
    w: field("desk.width", (v) => boxed((b) => ({ ...b, r: b.l + Math.max(2, v) }))), h: field("desk.height", (v) => boxed((b) => ({ ...b, t: b.b + Math.max(2, v) }))),
  };
  const act = (key: Key, icon: string, run: () => void) => h("button", { class: "icon-button", type: "button", title: t(key), "aria-label": t(key), onclick: run }, h("span", { class: `icon icon-${icon}`, "aria-hidden": "true" }));
  const move = (by: 1 | -1) => { const { shape } = desk.selection, { shapes } = desk.drawn; if (shape !== null && shapes[shape + by]) desk.editShapes(reordered(shapes, shape, shape + by), { shape: shape + by, spots: [] }); };
  const up = act("desk.earlier", "up", () => move(-1)), down = act("desk.later", "down", () => move(1));
  const shapeTitle = h("h3", { class: "label" });
  const shapeBox = h("div", {}, h("div", { class: "panel-head is-sub" }, shapeTitle), inks.el, h("div", { class: "shape-fields" }, ...Object.values(fields).map((f) => f.el)),
    h("div", { class: "shape-acts" }, up, down,
      act("desk.flipAcross", "flip-across", () => change((s) => flipped([s], "across")[0]!)), act("desk.flipDown", "flip-down", () => change((s) => flipped([s], "down")[0]!)),
      act("desk.duplicate", "copy", () => { const { shape } = desk.selection, { shapes } = desk.drawn, s = shapes[shape ?? -1]; if (s) desk.editShapes([...shapes, ...moveNodes([s], s.nodes.map((_, node) => ({ shape: 0, node })), 20, 0)], { shape: shapes.length, spots: [] }); }),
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
  const nibFrom = (usual: number) => ({ usual, slider: number("desk.nib", { min: 10, default: usual, max: Math.max(240, usual) }, "", (v) => desk.setNib(v)) });
  let nib = nibFrom(desk.usualNib);
  const brushBox = h("div", { class: "axis-list", hidden: true }, nib.slider.el);
  const fade = number("desk.pictureShows", { min: 10, default: 50, max: 100 }, "%", (v) => backdrop.fade(v / 100)), lean = number("desk.pictureTurn", { min: -20, default: 0, max: 20 }, "°", (v) => backdrop.put({ ...backdrop.place, a: (v * Math.PI) / 180 }));
  const pictureBox = h("div", { class: "letter-picture", hidden: true }, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.picture")), h("button", { class: "text-button", type: "button", onclick: () => backdrop.remove() }, t("desk.pictureRemove"))),
    h("div", { class: "axis-list" }, fade.el, lean.el));

  // Other letters with the edge that was changed here: each as it would be, all of them chosen at first.
  const spreadCells = h("div", { class: "letter-cells" }), spreadButton = h("button", { class: "secondary-button", type: "button", onclick: () => { if (stale) spreadNow(); else desk.spreadTo(spreads.filter((s) => !left.has(s.char))); } });
  const spreadBox = h("div", { class: "letter-spread", hidden: true }, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.spread"))), spreadCells, spreadButton);
  let spreads: ReturnType<Desk["spreads"]> = [], left = new Set<string>(), spreadsFor = "", looking = 0, stale = false;
  const countSpreads = () => { const n = spreads.filter((s) => !left.has(s.char)).length; spreadButton.textContent = tn("desk.spreadTo", n); spreadButton.disabled = !n; };
  const fillSpreads = () => {
    spreads = desk.spreads([desk.char, ...new Set([...ORDER, ...desk.drawnKeys].filter((c) => c !== desk.char && !joins(c) && !variantOf(c)))]);
    const key = spreads.map((s) => s.char).join("");
    // Which are left out holds while the same letters are on offer.
    if (key !== spreadsFor) left = new Set();
    spreadsFor = key;
    spreadBox.hidden = !spreads.length;
    spreadCells.classList.toggle("is-few", spreads.length < 5);
    const at = [...spreadCells.children].indexOf(document.activeElement!);
    spreadCells.replaceChildren(...spreads.map(({ char, drawn }) => {
      const cell = h("button", { class: "letter-cell", type: "button", "aria-label": charName(char), title: charName(char), "aria-pressed": String(!left.has(char)), onclick: () => {
        if (!left.delete(char)) left.add(char);
        cell.setAttribute("aria-pressed", String(!left.has(char)));
        countSpreads();
      } }, inCell(drawnOutline(drawn)!));
      return cell;
    }));
    (spreadCells.children[at] as HTMLElement | undefined)?.focus();
    countSpreads();
  };
  const spreadNow = () => { clearTimeout(looking); stale = false; if (!el.hidden) fillSpreads(); };
  // Until it is worked out again, the offer on show is of the letter as it was, so a press only brings it up to date.
  const spreadLater = () => { stale = true; clearTimeout(looking); looking = window.setTimeout(spreadNow, 250); };

  const plus = () => h("span", { class: "icon icon-plus", "aria-hidden": "true" });
  const another = h("button", { class: "text-button letter-another", type: "button", onclick: () => { const key = desk.another; if (key) desk.open(key); } }, plus(), t("desk.another"));
  // An empty letter starts from one that is drawn, or from the ready one.
  const startTiles = h("div", { class: "start-grid is-few" }), startBox = h("div", { hidden: true }, h("div", { class: "panel-head is-sub" }, h("h3", { class: "label" }, t("desk.startFrom"))), startTiles);
  // The whole alphabet at once: open while nothing is drawn, then folded.
  const kitTiles = KIT_IDS.map((id) => h("button", { class: "start", type: "button", onclick: () => alphabet(KITS[id]) }, h("span", { class: "start-letters" }), h("span", { class: "start-name" }, t(`kit.${id}`))));
  const handNote = h("p", { class: "meta", role: "status", hidden: true });
  const whole = h("details", { class: "fold letter-whole", hidden: true }, h("summary", {}, t("desk.whole")), h("div", { class: "fold-body" }, h("div", { class: "start-grid" }, ...kitTiles),
    h("div", { class: "letter-ways" }, h("button", { class: "text-button", type: "button", onclick: fonts }, t("desk.fromFont")), hand((text) => { handNote.textContent = text; handNote.hidden = !text; })), handNote)) as HTMLDetailsElement;
  let pictured = false, untouched: boolean | null = null, startsFor = "";
  const fillStarts = () => {
    const starts = desk.starts, key = starts.map(({ char, drawn }) => char + JSON.stringify(drawn)).join();
    startBox.hidden = !starts.length;
    if (startsFor !== key) {
      startsFor = key;
      startTiles.replaceChildren(...starts.map(({ char, drawn, ready }) => h("button", { class: "start", type: "button", onclick: () => { desk.take("move"); desk.edit(drawn, { shape: null, spots: [] }); } },
        h("span", { class: "start-letters" }, letterPicture([drawn])), h("span", { class: "start-name" }, ready ? t("desk.readyOne") : char))));
    }
    whole.hidden = !desk.blank;
    if (whole.hidden) return;
    if (!pictured) KIT_IDS.forEach((id, i) => kitTiles[i]!.firstElementChild!.append(tileLetters(KITS[id])));
    pictured = true;
    // What was read from the photos is said in there, so it stays open to be read.
    if (untouched !== desk.untouched) { untouched = desk.untouched; whole.open = untouched || !handNote.hidden; }
  };
  const go = (by: 1 | -1) => { const at = ORDER.indexOf(desk.char); if (at >= 0) desk.open(ORDER[(at + by + ORDER.length) % ORDER.length]!); };
  const steps = h("div", { class: "letter-steps" }, act("desk.previous", "back", () => go(-1)), act("desk.next", "next", () => go(1)));

  const el = h("section", { class: "panel letter-panel", "aria-label": t("desk.title"), hidden: true },
    h("div", { class: "panel-head" }, title, lock, steps), h("div", { class: "letter-own" }, reset), note, follows, brushBox, pictureBox, startBox, rooms, past, shapesBox, pointBox, shapeBox, spreadBox, another, notesBox, whole);
  // A number typed and entered gives the keys back to the drawing: copy, paste and undo are for shapes again.
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.target as Element).matches(".slider-number")) document.querySelector<SVGElement>(".draw-canvas")?.focus({ preventScroll: true }); });

  let rowsFor = "", notesFor = "";
  function fill() {
    const { char, drawn: { shapes }, selection: { shape, spots } } = desk, chosen = shape !== null ? shapes[shape] : undefined;
    title.textContent = t(joins(char) ? "desk.letters" : "desk.letter", { char: charName(char) });
    const drawn = desk.isDrawn(char), locked = desk.isLocked(char), { notes } = desk;
    lock.hidden = !CAN && !desk.marked;
    lock.setAttribute("aria-pressed", String(locked));
    lock.title = t(locked ? "desk.unlock" : "desk.lock");
    lock.setAttribute("aria-label", `${title.textContent}, ${t("desk.lock")}`);
    lockIcon.className = `icon icon-${locked ? "lock" : "unlock"}`;
    notesBox.hidden = !notes.length;
    const noted = JSON.stringify([char, notes]);
    // Left alone while they are the same, so the focused one stays.
    if (notesFor !== noted) noteRows.replaceChildren(...notes.map((n, i) => h("li", {}, h("button", { class: "note-row", type: "button", onclick: () => desk.openNote(n) }, h("b", {}, String(i + 1)), h("span", {}, n.text || t("desk.sketch"))))));
    notesFor = noted;
    notesHow.hidden = !!desk.asker;
    askNow.hidden = !desk.asker?.send;
    if (desk.asker) askNow.textContent = desk.asker.label(desk.noted.count);
    brushBox.hidden = desk.tool !== "brush";
    pictureBox.hidden = desk.tool !== "picture" || !backdrop.there;
    if (!brushBox.hidden && nib.usual !== desk.usualNib) { nib = nibFrom(desk.usualNib); brushBox.replaceChildren(nib.slider.el); }
    nib.slider.set(desk.nib);
    fade.set(Math.round(backdrop.opacity * 100));
    lean.set(Math.round((backdrop.place.a * 1800) / Math.PI) / 10);
    // Where the font has no such letter, as in an empty alphabet, there is none of its own to go back to.
    reset.hidden = !desk.changedSinceOpened && !desk.laidAside && (!desk.hasOwn || (!drawn && shapes.length > 0));
    reset.textContent = t(desk.changedSinceOpened ? "desk.reset" : desk.laidAside ? "desk.putBack" : "desk.resetOwn");
    another.hidden = !desk.ready || !desk.another || (desk.blank && !shapes.length);
    note.textContent = variantOf(char) ? t("desk.other") : joins(char) && !drawn && shapes.length ? t("desk.join", { char }) : !desk.blank && drawn && desk.home ? t("desk.yoursAt", { weight: num(desk.home) }) : "";
    note.hidden = !note.textContent;
    follows.hidden = desk.follows === null;
    followsBox.checked = desk.follows === true;
    fillStarts();
    steps.hidden = !ORDER.includes(char);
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
        h("span", { class: "shape-name" }, t(kind(s))), h("span", { class: "meta" }, t(s.ink === "add" ? "desk.adds" : "desk.cuts")), h("span", { class: "shape-points" }, t("desk.pointCount", { n: num(s.nodes.length) })))));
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
    if (news !== "selection" && news !== "tool") spreadLater();
    // Another letter's own offer takes the place of this one's at once.
    if (news === "letter") spreadBox.hidden = true;
    if (news === "letters") return;
    if (news === "letter") { clearTimeout(resting); sliding = false; buildRooms(); }
    later();
  });
  backdrop.subscribe(later);
  new MutationObserver(() => { if (!el.hidden) { buildRooms(); fill(); spreadLater(); } }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  return el;
}
