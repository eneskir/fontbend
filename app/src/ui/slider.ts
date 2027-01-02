import { breakPast, isBeyond, reach, type Axis } from "../core/axis";
import { fingerHold, fineStep, formatDelta, formatValue, nudged, nudgeSize, shownValue, stepFor, typedValue, type Nudge } from "../core/sliders";
import { t, withUnit } from "../i18n";
import { h, keepChosen } from "./dom";

/** `nudge` moves the slider for an arrow key press and says whether the key was one; `focus` gives its ruler the focus. */
export type Slider = { readonly el: HTMLElement; set(value: number): void; nudge(e: KeyboardEvent): boolean; focus(): void };

const ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
const nudgeOf = (e: KeyboardEvent): Nudge => (e.shiftKey ? "coarse" : e.ctrlKey || e.altKey ? "fine" : "step");

let next = 0;

/**
 * A ruler with a triangle handle, as in the design. A native range input sits on top, unseen,
 * so the keyboard (arrows, Page Up/Down, Home/End) and screen readers work as for any slider; an arrow
 * moves it one unit, ten with Shift, a tenth with Ctrl or Alt (core/sliders), and a drag lands on whole steps.
 * The ruler is solid over the font's own range and dashed past it, where Fontbend goes on
 * further than the font was drawn. The hollow marker shows the original value once the value
 * moves away from it. A short red mark crosses the ruler where some letters start to break.
 * `unit` follows every number shown ("%", "°"); a big slider is one of the five at the top, on its own card.
 * The number can be typed: Enter or leaving it applies, Escape takes it back, Up and Down nudge it.
 * Past the font's range, and where the change beside the name is hidden (two big sliders to a row), a moved
 * number reads from the original, "96 → -7", in place of the change (styles.css).
 * Under a big slider the numbers name its ends; under a font's own axis, the font's range, at its ticks.
 * A click anywhere on the slider but its number gives the ruler the focus, so the arrow keys move it.
 */
export function slider(opts: { label: string; tag?: string | null; axis: Axis; unit?: string; big?: boolean; showRange?: boolean; describedBy?: string; onInput: (value: number) => void }): Slider {
  const { axis } = opts;
  const unit = opts.unit ?? "";
  const step = stepFor(axis), fine = fineStep(axis);
  // The ends sit on the step grid, inside the reach, so the default stays a value the input can hold.
  const r = reach(axis);
  const lo = Math.ceil(r.min / step - 1e-9) * step, hi = Math.floor(r.max / step + 1e-9) * step;
  const id = `slider-${next++}`;
  const at = (v: number) => String((v - lo) / (hi - lo));

  const delta = h("span", { class: "slider-delta" });
  const zone = h("span", { class: "slider-zone" }, t("slider.experiment"));
  const typed = h("input", {
    class: "slider-number", type: "text", inputmode: "decimal", enterkeyhint: "done", autocomplete: "off", spellcheck: "false",
    "aria-label": t("slider.typed", { name: opts.label }),
    onfocus: () => { show(); typed.select(); },
    onmousedown: keepChosen,
    oninput: () => setTyping(typed.value !== formatValue(current, fine)),
    onchange: () => apply(),
    onblur: () => show(),
    onkeydown: (e) => {
      const key = (e as KeyboardEvent).key;
      if (key === "Enter") { apply(); typed.select(); }
      if (key === "Escape") { e.preventDefault(); show(); typed.select(); }
      if (key === "ArrowUp" || key === "ArrowDown") { apply(); nudge(e as KeyboardEvent); show(); typed.select(); }
    },
  });
  // The unit sits where the language writes it: Turkish puts the percent sign first.
  const [before, after] = withUnit("0", unit).split("0") as [string, string];
  const unitText = (text: string) => (text ? [h("span", { "aria-hidden": "true" }, text)] : []);
  const original = shownValue(axis.default, axis, unit);
  const from = h("span", { class: "slider-from", "aria-hidden": "true" }, `${original} →`);
  const value = h("label", { class: "slider-value" }, from, ...unitText(before), typed, ...unitText(after));
  const finger = fingerHold();
  const input = h("input", {
    id, type: "range", "aria-labelledby": `${id}-name`, "aria-describedby": opts.describedBy, min: lo, max: hi, step: fine, value: axis.default,
    oninput: () => {
      const v = Number((Math.round(input.valueAsNumber / step) * step).toFixed(6)) + 0;
      if (finger.holds(v)) input.value = String(current); else opts.onInput(v);
    },
    onpointerdown: (e) => { const p = e as PointerEvent; if (p.pointerType === "touch") finger.down(p.clientX, p.clientY); },
    onpointermove: (e) => finger.move((e as PointerEvent).clientX, (e as PointerEvent).clientY),
    onpointerup: () => { const v = finger.up(); if (v !== null && v !== current) opts.onInput(v); },
    onpointercancel: () => finger.cancel(),
    onkeydown: (e) => nudge(e as KeyboardEvent),
  });
  const track = h("div", { class: "slider-track" },
    input,
    h("span", { class: "slider-beyond" }),
    h("span", { class: "slider-base" }),
    h("span", { class: "slider-tick", style: "--at: var(--own-min)" }),
    h("span", { class: "slider-tick", style: "--at: var(--own-max)" }),
    ...[axis.breaksBelow, axis.breaksAbove].flatMap((b) => (b === undefined ? [] : [h("span", { class: "slider-break", style: `--at: ${at(b)}` })])),
    h("span", { class: "slider-original", "aria-hidden": "true" }),
    h("span", { class: "slider-handle", "aria-hidden": "true" }),
  );
  track.style.setProperty("--original", at(axis.default));

  const head = h("div", { class: "slider-head" },
    h("label", { class: "slider-name", for: id },
      h("span", { class: "slider-label", id: `${id}-name` }, opts.label, ...(opts.tag ? [" ", h("span", { class: "slider-tag" }, opts.tag)] : [])),
      delta, zone),
    value);
  // The ends row names the font's own range where it sits on the ruler, so the experiment past it shows no
  // numbers below the font's least (a weight of -300 read as broken to first-time users, persona round 20.12).
  const range = h("div", { class: "slider-range is-own", "aria-hidden": "true" },
      h("span", { style: "--at: var(--own-min)" }, shownValue(axis.min, axis, unit)), h("span", { style: "--at: var(--own-max)" }, shownValue(axis.max, axis, unit)));
  const el = h("div", { class: opts.big ? "slider is-big card" : "slider" }, head, track, ...(opts.showRange ? [range] : []));
  el.style.setProperty("--own-min", at(axis.min));
  el.style.setProperty("--own-max", at(axis.max));

  let current = axis.default, typing = false;
  // Undo's keys are the field's own only while there is something typed (ui/undo).
  function setTyping(on: boolean) { typing = on; typed.classList.toggle("is-typing", on); }
  // The number as the slider holds it, unless it is being typed.
  function show() {
    setTyping(false);
    typed.value = formatValue(current, fine);
    typed.style.setProperty("--chars", String(typed.value.length));
  }
  function apply() {
    const v = typedValue(typed.value, lo, hi, fine);
    if (v !== null && v !== current) opts.onInput(v);
    show();
  }

  function set(v: number) {
    const changed = v !== axis.default, beyond = isBeyond(axis, v);
    current = v;
    if (input.valueAsNumber !== v) input.value = String(v);
    track.style.setProperty("--at", at(v));
    el.classList.toggle("is-changed", changed);
    el.classList.toggle("is-beyond", beyond);
    if (!typing) { show(); if (document.activeElement === typed) typed.select(); }
    const shown = shownValue(v, axis, unit);
    delta.textContent = changed ? withUnit(formatDelta(v, axis.default, fine), unit) : "";
    const where = changed ? t("slider.changed", { value: shown, delta: delta.textContent, original }) : t("slider.original", { value: shown });
    // Drawn sliders break inside their own range.
    input.setAttribute("aria-valuetext", breakPast(axis, v) !== null ? t(beyond ? "slider.pastBreaks" : "slider.breaks", { where }) : beyond ? t("slider.past", { where }) : where);
  }
  function nudge(e: KeyboardEvent): boolean {
    const dir = ARROWS[e.key];
    if (dir === undefined || e.metaKey) return false;
    e.preventDefault();
    const v = nudged(current, dir * nudgeSize(axis, nudgeOf(e)), lo, hi, fine);
    if (v !== current) opts.onInput(v);
    return true;
  }
  el.addEventListener("click", (e) => { if (!(e.target as Element).closest(".slider-value")) input.focus(); });

  set(axis.default);
  return { el, set, nudge, focus: () => input.focus() };
}
