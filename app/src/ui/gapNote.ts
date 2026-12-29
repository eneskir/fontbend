/**
 * A word to a connected AI about the room between two letters. While it waits for one, the caret between two
 * characters of the main line has a button under it, which opens a box to say what is wrong there.
 */
import { kernRoom, pairAsk, pairChars } from "../core/kern";
import { NOTE_MAX } from "../core/marks";
import { t } from "../i18n";
import type { Store } from "../store";
import type { Desk } from "./desk";
import { h } from "./dom";

/** Where the caret stands in `line`, and the characters at its sides; null where it is not between two. */
export function caretPair(line: HTMLElement): { readonly pair: string; readonly node: Node; readonly offset: number } | null {
  const sel = getSelection();
  if (!sel?.isCollapsed || !sel.anchorNode || !line.contains(sel.anchorNode)) return null;
  const range = document.createRange();
  range.setStart(line, 0);
  range.setEnd(sel.anchorNode, sel.anchorOffset);
  // A letter and an accent typed apart are one letter in the font.
  const before = range.toString(), letters = new Intl.Segmenter(), left = [...letters.segment(before)].at(-1)?.segment ?? "", right = letters.segment((line.textContent ?? "").slice(before.length)).containing(0)?.segment ?? "";
  const pair = (left + "\n" + right).normalize("NFC").replace("\n", "");
  return /^\p{M}/u.test(right) || !pairChars(pair) ? null : { pair, node: sel.anchorNode, offset: sel.anchorOffset };
}

/** The button's and the box's own room: from the letters, and from the edge of the row. */
const AWAY = 4, BUTTON = 24, IN = 16;

export function gapNote(row: HTMLElement, line: HTMLElement, store: Store, desk: Desk): void {
  let at: ReturnType<typeof caretPair> = null, typing = false, open = false, sent = false;
  const still = (e: Event) => e.preventDefault();
  const words = h("textarea", { class: "input note-field", rows: 2, maxlength: NOTE_MAX, placeholder: t("desk.noteHint") }) as HTMLTextAreaElement;
  const go = h("button", { class: "primary-button", type: "button", onmousedown: still }), box = h("div", { class: "note-box", hidden: true }, words, h("div", { class: "note-ask" }, go));
  const mark = h("span", { class: "gap-line", "aria-hidden": "true", hidden: true }), button = h("button", { class: "gap-button", type: "button", hidden: true, onmousedown: still }, h("span", { class: "icon icon-note", "aria-hidden": "true" }));
  row.append(mark, button, box);
  // The row's own presses drag the lines of the heights (ui/dragGuides).
  for (const el of [button, box]) el.addEventListener("pointerdown", (e) => e.stopPropagation());

  const show = () => {
    const { asker } = desk, on = !!at && !!asker && at.node.isConnected && (open || !!asker.say);
    if (!on) open = false;
    mark.hidden = !on;
    button.hidden = !on || open;
    box.hidden = !open;
    if (!on) return;
    const range = document.createRange(), frame = row.getBoundingClientRect();
    range.setStart(at!.node, Math.min(at!.offset, at!.node.textContent?.length ?? 0));
    const caret = range.getBoundingClientRect(), x = caret.left - frame.left, low = caret.bottom - frame.top;
    mark.style.cssText = `left: ${x - 1}px; top: ${caret.top - frame.top}px; height: ${caret.height}px`;
    button.style.cssText = `left: ${x - BUTTON / 2}px; top: ${low}px`;
    box.style.cssText = `left: ${Math.max(0, Math.min(x - IN, row.clientWidth - box.offsetWidth))}px; top: ${low + AWAY}px`;
    button.title = go.textContent = asker!.label(1);
    button.setAttribute("aria-label", `${button.title}: ${at!.pair}`);
    words.setAttribute("aria-label", `${t("desk.note")}: ${at!.pair}`);
    go.toggleAttribute("disabled", !asker!.say || !words.value.trim());
  };
  const close = (back: boolean) => {
    open = false;
    if (back && at) { line.focus({ preventScroll: true }); if (at.node.isConnected) getSelection()?.collapse(at.node, Math.min(at.offset, at.node.textContent?.length ?? 0)); }
    show();
  };
  const look = () => {
    if (open || document.activeElement !== line) return;
    const next = typing ? null : caretPair(line);
    // What was begun for one pair is not for another.
    if (next && next.pair !== at?.pair) words.value = "";
    if (next || !words.value) at = next;
    if (!next) { mark.hidden = button.hidden = true; return; }
    show();
  };
  const send = () => {
    const say = desk.asker?.say, text = words.value.trim();
    if (!say || !text || !at) return;
    const { kerns, pairing } = store.get().settings;
    sent = true;
    say(pairAsk(at.pair, kernRoom(kerns, pairing.accents, ...pairChars(at.pair)!), text));
    close(true);
  };

  document.addEventListener("selectionchange", look);
  // Nobody at the keyboard wants a button at every letter; a click or an arrow brings it back.
  line.addEventListener("input", () => { typing = true; look(); });
  line.addEventListener("pointerdown", () => { typing = false; });
  line.addEventListener("keydown", (e) => { if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") typing = false; });
  row.addEventListener("focusout", (e) => {
    if (e.relatedTarget instanceof window.Node && [line, button, box].some((el) => el.contains(e.relatedTarget as Node))) return;
    open = false;
    mark.hidden = button.hidden = box.hidden = true;
  });
  // The words take the focus before the button goes, or the row would seem left.
  button.addEventListener("click", () => { open = true; box.hidden = false; words.focus({ preventScroll: true }); show(); box.scrollIntoView({ block: "nearest" }); });
  go.addEventListener("click", send);
  words.addEventListener("input", show);
  box.addEventListener("keydown", (e) => {
    if (e.isComposing || (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey || e.target !== words))) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") close(true); else send();
  });
  desk.subscribe((news) => {
    if (news !== "marks") return;
    if (!desk.asker) sent = false;
    // Taken, so the words are done with; an AI that went away before it did leaves them here.
    if (sent && desk.asker?.say) { sent = false; words.value = ""; }
    if (open) show(); else look();
  });
  const moved = () => { if (!mark.hidden) show(); };
  store.subscribe(() => requestAnimationFrame(moved));
  new ResizeObserver(moved).observe(line);
}
