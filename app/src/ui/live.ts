/**
 * "Connect an AI" in the drawer: joins this page to an AI's program on the same computer (core/livePage). The user pastes
 * one message into the AI, and the page joins as soon as the program is there, by the code in the message. From then on
 * what the AI does shows on the canvas, each time as a step of History, with a note that says what it was and takes it
 * back. Letters it changed stay in the note, before and after, until the user has picked, and so do versions of one letter. A page that was reloaded, or an AI that was started again, is joined again without a word.
 */
import { afterAi, afterUser, choiceOf, choose, chooseNone, chosen, keepLocked, pick, redrawn, revised, sideOf, undoAll, type AiLetters, type Choice, type Side } from "../core/aiLetters";
import { BLANK_SHA256 } from "../core/blank";
import type { Catalog } from "../core/catalog";
import { marksOf, withAbout, withMarks, withShapes, type EditorState } from "../core/editor";
import { linkText, openLink } from "../core/link";
import { newCode, readCode, shownCode } from "../core/liveCode";
import { ASK_MAX, tryJoin, type Asks, type Joined, type Now, type Socket, type Versions } from "../core/livePage";
import { NO_MARKS } from "../core/marks";
import { baseFont } from "../core/mixing";
import { readProject, writeProject } from "../core/project";
import { inkBoxOf } from "../core/shapeEdit";
import { SAMPLE_IDS } from "../core/samples";
import { stepChange } from "../core/summary";
import { isVersion, versionOf } from "../core/versions";
import { t, tn } from "../i18n";
import { charName } from "../core/draw";
import type { Store } from "../store";
import type { Desk, Look } from "./desk";
import { h } from "./dom";
import { fontBytes } from "./faces";
import { knowFonts } from "./library";
import { menuButton } from "./menu";
import type { MyFonts } from "./myFonts";
import { allFonts } from "./opened";

/** Shown where a browser lets a page reach a program on its own computer, after asking: Chrome, Edge and their kin, not on a phone. */
export const CAN = "userAgentData" in navigator && !(navigator.userAgentData as { mobile?: boolean }).mobile;
const COPIED_FOR = 2000;
/** The code in use, kept over a reload of this tab. */
const KEPT = "fontbend.live";
/** How often the page looks for the program, and for how long. */
const LOOK_MS = 1000, LOOKS_FOR = 30 * 60_000;
/** How long the note stays, if nothing else changes first. */
const SEEN_MS = 10_000;
/** How many letters the note names and shows before it counts the rest. */
const NAMED = 10;
/** A shown letter's room over and under its baseline, in thousandths of an em. */
const OVER = 1000, UNDER = 300;
/** The least height a version of a letter is shown at, so a hyphen does not fill the note. */
const LEAST = 500;

/** What the AI did in one step: the letters it drew by name, then the rest as History tells it. */
function did(before: EditorState, now: EditorState): string {
  const b = now.settings.drawings, letters = redrawn(before, now);
  if (!letters.length) return stepChange(before, now);
  const rest = stepChange({ ...before, settings: { ...before.settings, drawings: b } }, now), named = letters.slice(0, NAMED).join(" ");
  return [letters.length > NAMED ? `${named} +${letters.length - NAMED}` : named, ...(rest === t("history.other") ? [] : [rest])].join(", ");
}

/** Kept for this tab alone; nowhere where the browser keeps nothing. */
const kept = {
  get: () => { try { return sessionStorage.getItem(KEPT); } catch { return null; } },
  set: (code: string | null) => { try { if (code) sessionStorage.setItem(KEPT, code); else sessionStorage.removeItem(KEPT); } catch { /* the page is joined until it is reloaded */ } },
};

export type LiveParts = {
  readonly mine: MyFonts;
  /** The empty font an alphabet of the user's own stands on. */
  blank(): Promise<unknown>;
  /** Does a change as one step of History; `undo` takes the last back. */
  apart(change: (s: EditorState) => EditorState): void;
  undo(): void;
  /** The page shows another font now, as when a project is opened. */
  opened(): void;
  readonly desk: Desk;
  /** Once the fonts the user opened before are back. */
  readonly restored: Promise<unknown>;
  /** Opens a letter in the Draw view. */
  openLetter(char: string): void;
};

export function liveLink(store: Store, catalog: Catalog, { mine, blank, apart, undo, opened, desk, restored, openLetter }: LiveParts): { readonly button: Node; readonly note: HTMLElement; readonly ask: HTMLElement; readonly heard: HTMLElement; readonly open: (() => void) | null } {
  const note = h("div", { class: "live-note", hidden: true }), ask = h("form", { class: "live-ask", hidden: true });
  // Always on the page, so the first AI update is heard: a live region inside a hidden note is not.
  const heard = h("div", { class: "visually-hidden", role: "status" });
  if (!CAN) return { button: document.createComment("no AI here"), note, ask, heard, open: null };

  let joined: Joined | null = null, who = "", ours = false, down = false, seen = 0;
  const waiting: (() => void)[] = [];
  document.addEventListener("pointerdown", () => { down = true; }, true);
  for (const up of ["pointerup", "pointercancel"]) document.addEventListener(up, () => { down = false; for (const go of waiting.splice(0)) setTimeout(go); }, true);

  // The sample may not hold a letter the AI drew, so the note shows each as the font has it now.
  let changed: string[] = [];
  const picture = (look: Look, over = OVER, under = UNDER) => {
    const box = document.createElementNS("http://www.w3.org/2000/svg", "svg"), wide = Math.max(look.advance, 1);
    box.setAttribute("aria-hidden", "true");
    box.setAttribute("viewBox", `0 ${-over} ${wide} ${over + under}`);
    box.innerHTML = `<path d="${look.d}" transform="scale(1 -1)"/>`;
    return box;
  };
  const cells = h("div", { class: "live-letters" }), rows = h("div", { class: "live-rows" });
  const said = h("span", { class: "live-did" }), line = h("div", { class: "live-line" });
  note.append(cells, rows, line);
  const showLetters = () => {
    cells.hidden = !!ai || !!choice || !changed.length;
    cells.replaceChildren(...changed.slice(0, NAMED).flatMap((c) => {
      const look = desk.look(c);
      return !look || look.empty ? [] : [h("button", { class: "live-letter", type: "button", title: charName(c), "aria-label": charName(c), onclick: () => { note.hidden = true; openLetter(c); } }, picture(look))];
    }));
  };

  // The letters that have a version before the AI and one after it, a column each; a press takes that version.
  let ai: AiLetters | null = null, columns = "";
  const buttons = new Map<string, Readonly<Record<Side, HTMLElement>>>();
  const button = (text: string, onclick: () => void) => h("button", { class: "text-button", type: "button", onclick }, text);
  const mineToo = (change: (s: EditorState) => EditorState) => { ours = true; try { apart(change); } finally { ours = false; } };
  // Versions of one letter come first, until one is kept.
  let choice: Choice | null = null, versions: readonly HTMLElement[] = [];
  const keep = button("", () => { if (choice) ai = revised(ai, store.get(), choice.char, true); choice = null; tell(); });
  const showChoice = (of: Choice) => {
    const now = store.get(), name = charName(of.char), at = chosen(of, now);
    // As large as the letter itself allows, all to one scale.
    const boxes = of.versions.flatMap((v) => inkBoxOf(v.drawing?.shapes ?? []) ?? []), under = Math.max(0, ...boxes.map((b) => -b.b)), over = Math.max(LEAST, ...boxes.map((b) => b.t));
    if (columns) {
      columns = "";
      versions = of.versions.map((_, k) => h("button", { class: "live-side is-version", type: "button", title: `${name}, ${k + 1}`, "aria-label": `${name}, ${k + 1}`, onclick: () => { if (choice) { mineToo((s) => choose(s, choice!, k)); showSides(); } } }));
      rows.replaceChildren(h("div", { class: "live-row", role: "group", "aria-label": name }, ...versions));
    }
    versions.forEach((b, k) => {
      const look = desk.lookAs(of.char, of.versions[k]!.drawing);
      b.setAttribute("aria-pressed", String(k === at));
      b.replaceChildren(...(look ? [picture(look, over, under)] : []), h("span", { class: "meta", "aria-hidden": "true" }, String(k + 1)));
    });
    keep.textContent = t("live.keep", { n: at + 1 });
  };
  const showSides = () => {
    rows.hidden = !ai && !choice;
    if (choice) return showChoice(choice);
    if (!ai) return;
    const chars = [...ai.letters.keys()], now = store.get();
    if (columns !== chars.join(" ")) {
      columns = chars.join(" ");
      buttons.clear();
      for (const c of chars) {
        const cell = (side: Side, name: string) => h("button", { class: "live-side", type: "button", title: charName(c), "aria-label": `${charName(c)}, ${name}`, onclick: () => { if (ai) { mineToo((s) => pick(s, ai!, c, side)); showSides(); } } });
        buttons.set(c, { before: cell("before", t("live.was")), after: cell("after", t("live.is")) });
      }
      const row = (side: Side, name: string) => h("div", { class: "live-row", role: "group", "aria-label": name }, h("span", { class: "meta", "aria-hidden": "true" }, name), ...chars.map((c) => buttons.get(c)![side]));
      rows.replaceChildren(row("before", t("live.was")), row("after", t("live.is")));
    }
    for (const [c, l] of ai.letters) for (const side of ["before", "after"] as const) {
      const look = desk.lookAs(c, l[side].drawing), at = buttons.get(c)![side];
      at.setAttribute("aria-pressed", String(sideOf(ai, now, c) === side));
      at.replaceChildren(...(look ? [picture(look)] : []));
    }
  };
  const close = () => { ai = choice = null; note.hidden = true; };
  desk.subscribe((news) => { if (news !== "selection" && !note.hidden) { if (ai || choice) showSides(); else if (changed.length) showLetters(); } });
  /** `now` is what the AI has just left. */
  const tellOf = (before: EditorState, now: EditorState, others: readonly EditorState[], char: string) => {
    changed = redrawn(before, now);
    ai = afterAi(ai, before, now);
    const come = others.length ? choiceOf(before, now, others, char) : null;
    if (come) { choice = come; columns = "-"; } else if (choice && chosen(choice, now) < 0) choice = null;
    if (changed.length) desk.wake();
    if (ai || choice) return tell();
    showLetters();
    showSides();
    said.textContent = t("live.did", { who, what: did(before, now) });
    heard.textContent = said.textContent;
    line.replaceChildren(said, button(t("adjust.undo"), undo));
    note.hidden = false;
    clearTimeout(seen);
    seen = window.setTimeout(() => { note.hidden = true; }, SEEN_MS);
  };
  /** What there is to pick, versions of a letter before the letters with a before and after; nothing left closes the note. */
  function tell() {
    clearTimeout(seen);
    if (!ai && !choice) return close();
    showLetters();
    showSides();
    if (choice) {
      said.textContent = t("live.versions", { who, n: choice.versions.length });
      heard.textContent = said.textContent;
      line.replaceChildren(said, button(t("adjust.undo"), () => { const of = choice; if (of) mineToo((s) => chooseNone(s, of)); if (of) ai = revised(ai, store.get(), of.char); choice = null; tell(); }), keep);
    } else if (ai) {
      const now = ai.last;
      // Locks are the person's own, and a note that is gone belongs to its letter.
      const rest = stepChange(withMarks({ ...ai.first, settings: { ...ai.first.settings, drawings: now.settings.drawings } }, marksOf(now)), now);
      said.textContent = [tn("live.letters", ai.letters.size, { who }), ...(rest === t("history.other") ? [] : [rest])].join(", ");
      heard.textContent = said.textContent;
      line.replaceChildren(said, button(t("live.undoAll"), () => { if (ai) mineToo((s) => undoAll(s, ai!)); close(); }), button(t("live.done"), close));
    }
    note.hidden = false;
  }

  // What the user wants, typed here while the AI waits for it, so they need not go back to its window.
  const words4ai = h("textarea", { class: "live-words", rows: 1, maxlength: ASK_MAX }) as HTMLTextAreaElement, state4ai = h("span", { class: "live-works", role: "status" });
  const send = h("button", { class: "primary-button live-send", type: "submit", title: t("live.send"), "aria-label": t("live.send"), disabled: true }, h("span", { class: "icon icon-up", "aria-hidden": "true" }));
  ask.append(state4ai, words4ai, send);
  // The notes stand over it, however many lines it has.
  new ResizeObserver(() => { if (ask.offsetHeight) note.style.setProperty("--ask", `${ask.offsetHeight}px`); }).observe(ask);
  // `asked` is what was typed, given back if the AI never takes it; notes stay on their letters.
  let mode: Asks | null = null, asked = "", typing = false, gone = 0;
  const canSend = () => send.toggleAttribute("disabled", mode !== "ready" || !words4ai.value.trim());
  const askLabel = (notes: number) => t("live.askNow", { who }) + (notes > 1 ? ` (${notes})` : "");
  const sendNotes = () => {
    const { letters, count } = desk.noted;
    if (mode !== "ready" || !joined || !count) return;
    joined.ask(`Make the changes in my notes: ${count} on ${letters.join(" ")}, all in the file. Take each away once it is done.`.slice(0, ASK_MAX), null);
    showAsk("busy");
  };
  const sayTo = (text: string) => { if (mode === "ready" && joined) { joined.ask(text.slice(0, ASK_MAX), null); showAsk("busy"); } };
  const showAsk = (now: Asks | null) => {
    // An AI that stops listening is told of once, as the field would go without a word.
    const lost = now === "off" && (mode === "ready" || mode === "busy");
    if (now === "off" && !lost) return;
    clearTimeout(gone);
    mode = now;
    if ((lost || !now) && asked) { words4ai.value = [asked, words4ai.value].filter(Boolean).join("\n"); asked = ""; }
    ask.hidden = !now;
    // The next request can be written while the AI is at work on the last.
    words4ai.hidden = send.hidden = now !== "ready" && now !== "busy";
    words4ai.placeholder = t(now === "busy" ? "live.works" : "live.ask", { who });
    words4ai.setAttribute("aria-label", t("live.ask", { who }));
    canSend();
    state4ai.hidden = now === "ready";
    state4ai.replaceChildren(...(now === "busy" ? [h("span", { class: "live-dot", "aria-hidden": "true" }), h("span", { class: "visually-hidden" }, t("live.works", { who }))] : lost ? [t("live.deaf", { who })] : []));
    if (now === "ready") { asked = ""; if (typing && document.activeElement === document.body) words4ai.focus(); }
    desk.setAsker(now === "ready" ? { label: askLabel, send: sendNotes, say: sayTo } : now === "busy" ? { label: askLabel, send: null, say: null } : null);
    if (lost) gone = window.setTimeout(() => { ask.hidden = true; }, SEEN_MS);
  };
  words4ai.addEventListener("input", canSend);
  words4ai.addEventListener("focus", () => { typing = true; });
  words4ai.addEventListener("blur", () => { typing = words4ai.hidden === true; });
  words4ai.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask.requestSubmit(); } });
  ask.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = words4ai.value.trim();
    if (!text || mode !== "ready" || !joined) return;
    asked = text;
    typing = true;
    joined.ask(text, document.querySelector(".stage.is-draw") ? desk.char : null);
    words4ai.value = "";
    showAsk("busy");
  });

  // What the AI is told: the font alone, not what the user typed to look at it.
  const now = (): Now => {
    const s = store.get(), told = { ...s, sample: SAMPLE_IDS[0]!, text: null, size: null }, link = linkText(s), local = baseFont(s.font).local;
    return {
      project: writeProject(told, link, null, [], true),
      file: local && local.sha256 !== BLANK_SHA256 ? local.sha256 : null,
      whole: async () => writeProject(told, link, { fileName: local!.fileName, bytes: await fontBytes(baseFont(s.font).files.upright) }, [], true),
    };
  };
  const read = async (project: string) => {
    const p = readProject(project);
    if (!p) throw new Error("not a project");
    if (p.link.includes(BLANK_SHA256)) await blank();
    await knowFonts(catalog, [p.link]);
    const { state, opened: how } = openLink(allFonts(catalog), p.link);
    if (["damaged", "newer", "noFile"].includes(how.kind)) throw new Error(how.kind);
    return { p, made: { ...withShapes(state, p.shapes), name: p.name } };
  };
  const ready = async (project: string, open: boolean, versions: Versions | null) => {
    const { p, made } = await read(project), others: EditorState[] = [];
    for (const o of versions?.others ?? []) others.push((await read(o)).made);
    return () => {
      const before = store.get();
      // An older program knows of no notes, and only the person locks and unlocks.
      const mark = marksOf(before);
      const next = withAbout(open ? withMarks(made, p.marks ?? NO_MARKS) : keepLocked(before, withMarks(made, { notes: p.marks?.notes ?? mark.notes, locked: mark.locked })), p.about === undefined && !open ? before.settings.about : p.about ?? undefined);
      if (!open) keepBefore(before);
      ours = true;
      try {
        if (open) mine.detach();
        apart((s) => ({ ...next, sample: s.sample, text: s.text, size: s.size, work: open ? next.work : s.work }));
      } finally { ours = false; }
      if (open) { close(); return opened(); }
      tellOf(before, store.get(), others, versions?.char ?? "");
    };
  };
  // The font as it was before the AI's first change stays as a version of it.
  const saved = new WeakSet<object>();
  const keepBefore = (s: EditorState) => {
    if (saved.has(s.work)) return;
    saved.add(s.work);
    const list = mine.versions();
    if (!list[0] || !isVersion(list[0], s)) mine.setVersions([versionOf(s, t("live.before", { who }), Date.now()), ...list]);
  };
  store.subscribe(() => {
    const now = store.get(), had = choice, at = choice ? chosen(choice, now) : -1;
    if (choice && at >= 0) ai = revised(ai, now, choice.char);
    if (!ours) {
      if (at < 0) choice = null;
      if (ai) ai = afterUser(ai, now);
      if (had && !choice) tell(); else if (ai || choice) showSides(); else note.hidden = true;
    }
    joined?.changed();
  });

  const label = h("span"), icon = h("span", { "aria-hidden": "true" }), body = h("div", { class: "live-body" });
  const item = menuButton("live-menu", t("live.connect"), [icon, label], [body], "secondary-button foot-link live-button");
  const say = h("p", { class: "meta live-say", role: "status" });
  let code = readCode(kept.get() ?? "") ?? readCode(newCode())!;
  const words = h("span"), phrase = () => t("live.phrase", { code: shownCode(code.code) }), sign = h("span", { class: "icon icon-copy", "aria-hidden": "true" });
  let rest = 0;
  const copy = h("button", { class: "live-phrase", type: "button", title: t("desk.copy"), onclick: () => {
    look();
    void navigator.clipboard.writeText(phrase()).then(() => {
      sign.className = "icon icon-check";
      heard.textContent = t("download.copied");
      clearTimeout(rest);
      rest = window.setTimeout(() => { sign.className = "icon icon-copy"; }, COPIED_FOR);
    }, () => { /* the browser refused the clipboard: the sign stays as it was */ });
  } }, words, sign);

  const permission = async () => { try { return (await navigator.permissions.query({ name: "loopback-network" as PermissionName })).state; } catch { return null; } };
  /** Until when the page looks for the program; 0 while it doesn't. */
  let until = 0, soon = 0;
  const stop = () => { until = 0; clearTimeout(soon); kept.set(null); code = readCode(newCode())!; };
  const look = () => {
    until = Date.now() + LOOKS_FOR;
    say.textContent = t("live.wait");
    if (!joined) join();
  };
  const left = async (why: "code" | "font" | null) => {
    joined = null;
    showAsk(null);
    if (who) { who = ""; until &&= Date.now() + LOOKS_FOR; }
    if (why === "font") stop();
    show();
    const state = until ? await permission() : null;
    if (joined) return;
    const now = why === "font" ? t("live.font") : !until ? "" : state === "denied" ? t("live.blocked") : state === "prompt" ? `${t("live.wait")} ${t("live.allow")}` : t("live.wait");
    // The same words again would be read out again.
    if (say.textContent !== now) say.textContent = now;
    clearTimeout(soon);
    if (until > Date.now()) soon = window.setTimeout(join, LOOK_MS);
    else if (until) { stop(); show(); say.textContent = ""; }
  };
  function join() {
    clearTimeout(soon);
    if (joined || !until) return;
    joined = tryJoin(() => new WebSocket(`ws://127.0.0.1:${code.port}`) as unknown as Socket, code.code, {
      now, ready,
      rest: async () => {
        if (down) await new Promise<void>((ok) => waiting.push(ok));
        desk.flush();
      },
      joined: (name) => { who = name && name !== "AI" ? name : t("live.someone"); say.textContent = ""; kept.set(code.code); show(); },
      asks: showAsk,
      left: (why) => void left(why),
    });
  }
  // A page in the background looks seldom, so it looks at once when the user is back.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && until && !joined) join(); });
  if (kept.get()) void restored.then(look);
  const steps = h("div", { class: "live-steps" }, h("span", {}, t("live.write")), copy, say);
  const leave = h("button", { class: "secondary-button", type: "button", onclick: () => { stop(); joined?.leave(); item.querySelector("button")?.focus(); } }, t("live.leave"));
  function show() {
    label.textContent = who ? t("live.on", { who }) : t("live.connect");
    icon.className = who ? "live-dot" : "icon icon-plug";
    words.textContent = phrase();
    body.replaceChildren(...(who ? [leave] : [steps]));
  }
  show();
  return { button: item, note, ask, heard, open: () => item.querySelector<HTMLElement>(".menu")!.showPopover() };
}
