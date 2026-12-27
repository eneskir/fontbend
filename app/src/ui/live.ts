/**
 * "Connect an AI" in the drawer: joins this page to an AI's program on the same computer (core/livePage). The user pastes
 * one message into the AI, and the page joins as soon as the program is there, by the code in the message. From then on
 * what the AI does shows on the canvas, each time as a step of History, with a note that says what it was and takes it
 * back. A page that was reloaded, or an AI that was started again, is joined again without a word.
 */
import { BLANK_SHA256 } from "../core/blank";
import type { Catalog } from "../core/catalog";
import { withShapes, type EditorState } from "../core/editor";
import { linkText, openLink } from "../core/link";
import { newCode, readCode, shownCode } from "../core/liveCode";
import { tryJoin, type Joined, type Now, type Socket } from "../core/livePage";
import { baseFont } from "../core/mixing";
import { readProject, writeProject } from "../core/project";
import { SAMPLE_IDS } from "../core/samples";
import { stepChange } from "../core/summary";
import { isVersion, versionOf } from "../core/versions";
import { t } from "../i18n";
import { charName } from "../core/draw";
import type { Store } from "../store";
import type { Desk } from "./desk";
import { h } from "./dom";
import { fontBytes } from "./faces";
import { knowFonts } from "./library";
import { menuButton } from "./menu";
import type { MyFonts } from "./myFonts";
import { allFonts } from "./opened";

/** Shown where a browser lets a page reach a program on its own computer, after asking: Chrome, Edge and their kin, not on a phone. */
const CAN = "userAgentData" in navigator && !(navigator.userAgentData as { mobile?: boolean }).mobile;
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

/** The letters whose drawing differs. */
function redrawn(before: EditorState, now: EditorState): string[] {
  const a = before.settings.drawings, b = now.settings.drawings;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((c) => a[c] !== b[c] && JSON.stringify(a[c]) !== JSON.stringify(b[c]));
}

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

export function liveLink(store: Store, catalog: Catalog, { mine, blank, apart, undo, opened, desk, restored, openLetter }: LiveParts): { readonly button: Node; readonly note: HTMLElement; readonly open: (() => void) | null } {
  const note = h("div", { class: "live-note", role: "status", hidden: true });
  if (!CAN) return { button: document.createComment("no AI here"), note, open: null };

  let joined: Joined | null = null, who = "", ours = false, down = false, seen = 0;
  const waiting: (() => void)[] = [];
  document.addEventListener("pointerdown", () => { down = true; }, true);
  for (const up of ["pointerup", "pointercancel"]) document.addEventListener(up, () => { down = false; for (const go of waiting.splice(0)) setTimeout(go); }, true);

  // The sample may not hold a letter the AI drew, so the note shows each as the font has it now.
  let changed: string[] = [];
  const cells = h("div", { class: "live-letters" });
  const showLetters = () => {
    cells.hidden = !changed.length;
    cells.replaceChildren(...changed.slice(0, NAMED).flatMap((c) => {
      const look = desk.look(c);
      if (!look || look.empty) return [];
      const box = document.createElementNS("http://www.w3.org/2000/svg", "svg"), wide = Math.max(look.advance, 1);
      box.setAttribute("aria-hidden", "true");
      box.setAttribute("viewBox", `0 ${-OVER} ${wide} ${OVER + UNDER}`);
      box.innerHTML = `<path d="${look.d}" transform="scale(1 -1)"/>`;
      return [h("button", { class: "live-letter", type: "button", title: charName(c), "aria-label": charName(c), onclick: () => { note.hidden = true; openLetter(c); } }, box)];
    }));
  };
  desk.subscribe((news) => { if (news !== "selection" && !note.hidden && changed.length) showLetters(); });

  // What the AI is told: the font alone, not what the user typed to look at it.
  const now = (): Now => {
    const s = store.get(), told = { ...s, sample: SAMPLE_IDS[0]!, text: null, size: null }, link = linkText(s), local = baseFont(s.font).local;
    return {
      project: writeProject(told, link, null),
      file: local && local.sha256 !== BLANK_SHA256 ? local.sha256 : null,
      whole: async () => writeProject(told, link, { fileName: local!.fileName, bytes: await fontBytes(baseFont(s.font).files.upright) }),
    };
  };
  const ready = async (project: string, open: boolean) => {
    const p = readProject(project);
    if (!p) throw new Error("not a project");
    if (p.link.includes(BLANK_SHA256)) await blank();
    await knowFonts(catalog, [p.link]);
    const { state, opened: how } = openLink(allFonts(catalog), p.link);
    if (["damaged", "newer", "noFile"].includes(how.kind)) throw new Error(how.kind);
    const next = { ...withShapes(state, p.shapes), name: p.name };
    return () => {
      const before = store.get();
      if (!open) keepBefore(before);
      ours = true;
      try {
        if (open) mine.detach();
        apart((s) => ({ ...next, sample: s.sample, text: s.text, size: s.size, work: open ? next.work : s.work }));
      } finally { ours = false; }
      if (open) return opened();
      changed = redrawn(before, store.get());
      if (changed.length) desk.wake();
      showLetters();
      note.replaceChildren(cells, h("div", { class: "live-line" }, h("span", { class: "live-did" }, t("live.did", { who, what: did(before, store.get()) })), h("button", { class: "text-button", type: "button", onclick: undo }, t("adjust.undo"))));
      note.hidden = false;
      clearTimeout(seen);
      seen = window.setTimeout(() => { note.hidden = true; }, SEEN_MS);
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
    if (!ours) note.hidden = true;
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
  return { button: item, note, open: () => item.querySelector<HTMLElement>(".menu")!.showPopover() };
}
