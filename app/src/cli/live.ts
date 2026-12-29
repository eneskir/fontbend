/**
 * The font a person has open on fontbend.com, as one of the AI's files. The page joins with the code that stood in the
 * person's message and sends its font as a project; that becomes the file. What the AI changes there goes to the page at
 * once, as a step of its History, and what the person changes comes into the file before the AI's next step (engine's
 * take). A page that was reloaded joins again by itself, with the same code. Page and program are on one computer, and
 * nothing passes between them that goes anywhere else.
 */
import { readCode } from "../core/liveCode";
import { readProject } from "../core/project";
import type { EditorState } from "../core/editor";
import { ASK_MAX, type Asks } from "../core/livePage";
import { AnotherFont, homesOf, ownOf, type Own, type Taken } from "./engine";
import { engineOf, type Around } from "./run";
import { drawnLetter, keepLocked, keepUnread, letterText, marksSaid, readSource, writeSource, type LetterText, type Source } from "./source";

export class Busy extends Error {}

/** The steps that change the file, so the page shows them. */
export const WRITES = ["change", "take", "hand"];

type Picks = { readonly letter: string; readonly versions: readonly LetterText[] };

/** One page, as text both ways. */
export type Line = { send(text: string): void; close(): void; said: (text: string) => void; gone: () => void };
/** Waits for pages at a port (core/liveCode). */
export type Listen = (port: number, met: (line: Line) => void) => Promise<{ close(): void }>;
/** A page joined, it was closed or reloaded, or the person disconnected it. */
export type Heard = "joined" | "away" | "left";

/** How long the program waits for a page, how often its code may be missed, how long a page may take to say its code, and to answer. */
export const HOLDS = 30 * 60_000;
const MISSES = 3000, HELLO = 20_000, ANSWER = 30_000;
const NO_CODE = 'connect needs the code in their message. If it has none, ask them to reload fontbend.com, press "Connect an AI" at the lower left and paste the message there again';
/** What to tell them when no page comes. */
export const NO_PAGE = "Their page has not joined yet. fontbend.com stays open in Chrome or Edge on this computer, and they allow the connection if the browser asks.";

/** The font as the page has it: `v` counts what it told of its font. */
type Told = { readonly v: number; readonly project: string };
type Answer = { readonly v: number; readonly done: boolean; readonly failed: boolean };
/** `theirs`: the font as the page has it now, `held`: as the file has it, by its number. `fonts`: projects that brought a font file. */
type Page = { readonly line: Line; theirs: Told; held: number; readonly fonts: string[]; readonly waits: Map<number, (a: Answer | null) => void> };

/** What changed in the file from `a` to `b`, by letter, pair, slider or part. */
function changedIn(a: string, b: string): Set<string> {
  const was = readSource(a), now = readSource(b), parts = ["letters", "pairs", "axes"] as const, off = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y);
  return new Set([
    ...parts.flatMap((p) => Object.keys({ ...was[p], ...now[p] }).filter((k) => off((was[p] as Record<string, unknown> | undefined)?.[k], (now[p] as Record<string, unknown> | undefined)?.[k]))),
    ...(["name", "settings", "alphabet", "space", "evenPairs"] as const).filter((p) => off(was[p], now[p])),
  ]);
}

/** What both `a` and `b` changed in the file as it was at `from`. */
export function clashes(from: string, a: string, b: string): string[] {
  const theirs = changedIn(from, b);
  return [...changedIn(from, a)].filter((k) => theirs.has(k));
}

/** Said of a change made for the font they had before. */
export const ELSEWHERE = "nothing was changed, as this was for the font before; if you mean this one, do it again";
/** How what is told of another font begins. */
export const OPENED = "they opened another font";

export function live(given: Around, listen: Listen, heard: (now: Heard, why?: string) => void = () => {}, asked: (text: string, letter: string | null) => void = () => {}) {
  let file = "", who = "AI", code: ReturnType<typeof readCode> = null, until = 0, misses = 0, door: Awaited<ReturnType<Listen>> | null = null;
  /** The file as page and program both had it last, by which a page that comes back is told from another. */
  let both: string | null = null, seen: string | null = null, comers: (() => void)[] = [];
  let page: Page | null = null, owns: readonly Own[] = [], count = 0, news: string[] = [];
  /** The name the file got for a font that has none on the page yet, which stays so there. */
  let unnamed = "", openFile = false;
  /** The last versions of a letter the page was given, as the AI wrote them, and those of the step at work. */
  let asks: Asks | null = null;
  let picks: Picks | null = null, offered: Picks | null = null;
  const around: Around = { ...given, own: () => owns, offer: (letter, versions) => {
    if (!page) throw new Error(`${letter}: several drawings are for them to pick from, and their page is closed; give one`);
    offered = { letter, versions };
  } };
  // The page's hello and the AI's steps take turns, so no two write the file at once.
  let turn: Promise<unknown> = Promise.resolve();
  const next = <T>(go: () => Promise<T>): Promise<T> => { const made = turn.then(go); turn = made.catch(() => {}); return made; };

  const text = async () => new TextDecoder().decode(await around.read(file));
  /** The file as the page takes it. */
  const project = async () => {
    const from = await text(), app = await engineOf(around), state = await app.stateOf(readSource(from));
    const told = (s: EditorState) => app.projectOf(s.name === unnamed ? { ...s, name: null } : s, false), others: string[] = [];
    for (const v of offered?.versions.slice(1) ?? []) others.push(await told(await app.stateOf(withLetter(readSource(from), offered!.letter, v))));
    return { from, set: await told(state), ...(offered && { char: offered.letter, others }) };
  };
  /** The file as a font of theirs came into it. */
  let fresh: string | null = null;
  /** Whether the file is an open font as it came, with nothing drawn or spaced. */
  const untouched = async () => {
    const now = await text();
    if (now !== fresh) return false;
    const { alphabet, letters, pairs, notes, locked } = readSource(now);
    return !alphabet && !locked?.length && [letters, pairs, notes].every((part) => !Object.keys(part ?? {}).length);
  };
  /** The font as the page has it, made into the file. */
  const begun = async (from: string) => {
    const source = await (await engineOf(around)).sourceOf(from);
    unnamed = readProject(from)?.name === null ? source.name : "";
    await around.write(file, writeSource(source));
    const marks = marksSaid(source);
    if (marks) news.push(marks);
    return source.name;
  };
  /** A letter drawn before the AI's step belongs to the weight it was drawn at, as on the page, whatever the step did to the weight. */
  const settled = async (before: string) => {
    const app = await engineOf(around), was = await app.stateOf(readSource(before)).catch(() => null), source = readSource(await text());
    if (!was || !source.axes) return;
    const kept = await app.homed(source, homesOf(was));
    if (kept.settings !== source.settings) await around.write(file, writeSource(kept));
  };

  /** Letters they locked that were drawn again in the file itself, as an editor does it, drawn as they were. */
  const relocked = async (): Promise<readonly string[]> => {
    const now = await text(), was = both && now !== both ? readSource(both) : null;
    if (!was) return [];
    let edited: Source;
    // One that can't be read is mended by the step itself.
    try { edited = readSource(now); } catch { return []; }
    const drawn = keepLocked(was, edited), { source, kept: still } = await (await engineOf(around)).lockedStill(was, drawn.source), kept = [...drawn.kept, ...still];
    if (source !== edited) await around.write(file, writeSource(source));
    return kept.length ? [`${kept.join(" ")}: locked, so drawn as before in ${file}`] : [];
  };

  /** Notes they wrote since the AI last read the file, put back where its change took them away. */
  const unread = async (known: string, before: string) => {
    if (known === before) return;
    let was: Source, of: Source;
    try { was = readSource(before); of = readSource(known); } catch { return; }
    const now = readSource(await text()), kept = keepUnread(of, was, now);
    if (kept !== now) await around.write(file, writeSource(kept));
  };

  const away = () => `their page was closed or reloaded; ${file} keeps what you change, and they see it once the page is back`;
  const shut = () => { door?.close(); door = null; };
  const wait = async () => {
    const mine = code!;
    misses = MISSES;
    until = Date.now() + HOLDS;
    const opened = await listen(mine.port, met);
    // Another connect, or the end, came first.
    if (code === mine) door = opened; else opened.close();
  };
  /** Ends with the page, `again`: until it is back. */
  const leave = (said: string, again = false) => {
    const was = page;
    if (!was) return;
    page = null;
    if (!again) code = null;
    news.unshift(said);
    for (const w of was.waits.values()) w(null);
    was.line.gone();
    was.line.gone = () => {};
    was.line.close();
    if (!again) return heard("left", said);
    heard("away");
    const mine = code;
    wait().catch((e: Error) => { if (code === mine) { code = null; heard("left", e.message); } });
  };

  /** Shows `set` on the page. "late": the person changed something first, which is in `theirs` now. */
  async function show({ from, ...sent }: { readonly set: string; readonly from: string; readonly char?: string; readonly others?: readonly string[] }, open = false): Promise<"done" | "late" | "failed" | "gone" | "silent"> {
    const to = page;
    if (!to) return "gone";
    const n = ++count;
    const answer = await new Promise<Answer | null | undefined>((ok) => {
      const late = setTimeout(() => ok(undefined), ANSWER);
      to.waits.set(n, (a) => { clearTimeout(late); ok(a); });
      to.line.send(JSON.stringify({ n, on: to.held, ...sent, ...(open && { open }) }));
    });
    to.waits.delete(n);
    if (!answer) return answer === null ? "gone" : "silent";
    if (answer.failed) return "failed";
    if (!answer.done) return "late";
    to.held = answer.v;
    // What was sent, as the file may have been changed since.
    both = from;
    return "done";
  }

  /** Takes in the font files the page brought since. */
  async function brought(from: Page): Promise<void> {
    for (const project of from.fonts.splice(0)) {
      const own = await ownOf(project);
      if (own) owns = [...owns.filter((o) => o.font.id !== own.font.id), own];
    }
  }

  const backup = async () => {
    let kept = "";
    for (let i = 1; !kept || await around.exists(kept); i++) kept = file.replace(/[.]json$/i, `-before${i > 1 ? `-${i}` : ""}.json`);
    await around.write(kept, await around.read(file));
    return kept;
  };

  /** What the person changed since the file last had it all, a line for each. */
  async function theirs(joining = false, base?: string): Promise<readonly string[]> {
    const from = page;
    if (!from || (!joining && from.theirs.v === from.held)) return [];
    await brought(from);
    const { v, project: now } = from.theirs;
    let said: readonly string[];
    try {
      const current = await text(), { source, changes } = picked(await (await engineOf(around)).take(readSource(base ?? current), now), picks);
      if (joining && readProject(now)?.name === null) unnamed = source.name;
      const kept = joining && changes.length ? await backup() : "";
      both = changes.length ? writeSource(source) : base ?? current;
      if (changes.length) await around.write(file, base ? together(base, current, both) : both);
      said = kept ? [`previous file saved as ${kept}`, ...changes] : changes;
    } catch (e) {
      if (!(e instanceof AnotherFont)) throw e;
      // Of a font they only looked at, nothing is worth a file.
      const kept = await untouched() ? "" : `, and what was in it is in ${await backup()}`;
      said = [`${OPENED}, "${await begun(now)}"; ${file} holds it now${kept}`];
      both = fresh = await text();
    }
    from.held = v;
    return said;
  }

  async function begin(to: Page): Promise<void> {
    const last = both;
    try {
      if (last !== null) {
        to.held = -1;
        news = news.filter((n) => n !== away());
        news.push(...await theirs(false, last));
      } else if (openFile) {
        await brought(to);
        if (await show(await project(), true) !== "done") throw new Error("their page did not open the file");
      } else if (await around.exists(file)) {
        news.push(...await theirs(true));
      } else {
        await brought(to);
        to.held = to.theirs.v;
        await begun(to.theirs.project);
        both = fresh = await text();
      }
      if (page !== to) return;
      // A note written after this is one the AI has yet to read.
      seen ??= both;
      to.line.send(JSON.stringify({ ok: true, who }));
      if (asks) to.line.send(JSON.stringify({ asks }));
      heard("joined");
      for (const go of comers.splice(0)) go();
      // What the AI did while the page was away.
      const base = both;
      if (last !== null && await text() !== base) void step(true, async () => {}, base ?? undefined).then(({ said }) => { if (said) news.push(said); }, () => {});
    } catch (e) {
      if (page !== to) return;
      to.line.send(JSON.stringify({ no: "font" }));
      leave(`a page joined, but its font can't be used here: ${(e as Error).message}`);
    }
  }

  const met = (line: Line) => {
    const late = setTimeout(() => line.close(), HELLO);
    line.gone = () => clearTimeout(late);
    line.said = (first) => {
      clearTimeout(late);
      line.said = () => {};
      const m = read(first), typed = typeof m.code === "string" ? readCode(m.code) : null;
      if (page || !code || misses <= 0 || Date.now() > until || typed?.code !== code.code) {
        // Not endless tries for one code, so it can't be found by trying them all.
        if (typed?.code !== code?.code) misses--;
        line.send(JSON.stringify({ no: "code" }));
        return line.close();
      }
      shut();
      const joined: Page = { line, theirs: { v: 0, project: "" }, held: 0, fonts: [], waits: new Map() };
      const told = (v: number, project: string, file: unknown) => { joined.theirs = { v, project }; if (file === true) joined.fonts.push(project); };
      const font = setTimeout(() => { if (page === joined) leave("the page sent no font", true); }, HELLO);
      page = joined;
      line.gone = () => { clearTimeout(font); if (page === joined) leave(away(), true); };
      line.said = (said) => {
        const a = read(said);
        if (page === joined && a.leave === true) { clearTimeout(font); return leave(`they disconnected; ${file} stays as it was last`); }
        if (page === joined && typeof a.ask === "string" && a.ask.trim()) return asked(a.ask.trim().slice(0, ASK_MAX), typeof a.char === "string" ? a.char.slice(0, 16) : null);
        if (page !== joined || !a.project || typeof a.project !== "string" || typeof a.v !== "number") return;
        const first = !joined.theirs.project;
        told(a.v, a.project, a.file);
        if (first) {
          clearTimeout(font);
          joined.held = a.v;
          return void next(() => begin(joined));
        }
        if (typeof a.n === "number") joined.waits.get(a.n)?.({ v: a.v, done: a.done === true, failed: a.failed === true });
      };
      line.send(JSON.stringify({ accepted: true }));
    };
  };

  /** One step of the AI on that file, and what the person did before it. `writes`: it changes the file, so the page shows it. `unheard`: the AI is told of it later, by `told`. `at`: the file as the page has it. */
  const step = <T>(writes: boolean, go: () => Promise<T>, base?: string, unheard = false): Promise<{ readonly said: string; readonly made: T; readonly at: string }> => next(async () => {
    if (page && !page.theirs.project) throw new Error("waiting for their font");
    // Their font goes into the file as soon as they join, over whatever was done there before.
    if (!page && code && both === null) throw new Error(NO_PAGE);
    const said = news.splice(0), told = () => said.join("\n"), known = page ? seen ?? await text() : "";
    try {
      if (page) said.push(...await relocked());
      said.push(...await theirs(false, base));
      const elsewhere = () => { if (writes && !base && page && said.some((l) => l.includes(OPENED))) throw new Busy(`${told()}\n${ELSEWHERE}`); };
      elsewhere();
      if (!writes || !page) {
        const known = await text(), made = await go();
        if (page && !unheard) seen = known;
        return { made, said: told(), at: writes ? await text() : known };
      }
      const atOnce = (keys: readonly string[]) => new Busy(`${told()}\nthey changed ${keys.join(" ")} at the same moment, so yours was left out; look at theirs, and do it again only if it is still wanted`);
      const newer = new Set<string>();
      for (let i = 0; i < 3; i++) {
        offered = null;
        const before = await text(), made = await go();
        // A value the AI gave that was in the file already shows only now that theirs is another.
        const over = newer.size ? [...changedIn(before, await text())].filter((k) => newer.has(k)) : [];
        if (over.length) { await around.write(file, before); throw atOnce(over); }
        let set: Awaited<ReturnType<typeof project>>;
        try { await unread(known, before); await settled(before); set = await project(); } catch (e) { await around.write(file, before); throw e; }
        const sent = set.from, came = await show(set), edited = await text() !== sent;
        // What was saved in the file meanwhile is newer than this step.
        if (edited && (came === "failed" || came === "late")) throw new Busy(`${told()}\n${file} was saved again while their page took this change, so it stays as it is; look at it, and do this again if it is still wanted`.trim());
        if (came === "failed") { await around.write(file, before); throw new Error("their page could not open the font after this change; the file is as it was before it"); }
        if (came !== "late") {
          said.push(...news.splice(0), ...(came === "silent" ? ["it has not shown this yet"] : []));
          if (offered) picks = offered;
          // What a page that came back told is not read until the next answer.
          if (!unheard) seen = set.from;
          return { made, said: told(), at: set.from };
        }
        await around.write(file, before);
        said.push(...await theirs(false, base));
        elsewhere();
        if (base) continue;
        const now = await text(), both = clashes(before, sent, now);
        if (both.length) throw atOnce(both);
        for (const k of changedIn(before, now)) newer.add(k);
      }
      if (base) news.push(...new Set(said));
      throw new Busy(`they are changing the font right now; try again in a moment\n${told()}`);
    } catch (e) {
      // An error of the AI's own says nothing of what they did, so its next answer does.
      if (!(e instanceof Busy)) news.unshift(...said);
      throw e;
    } finally { offered = null; }
  });

  return {
    around, step,
    /** The AI has heard of the file as it is. */
    told: async () => { if (page) seen = await text(); },
    /** Tells the page whether the AI waits for their words, now and when it comes back. */
    asks: (now: Asks) => { if (asks !== now) { asks = now; if (page?.held) page.line.send(JSON.stringify({ asks })); } },
    finish: () => next(async () => { shut(); code = null; leave("stopped"); }),
    /** Waits for the person's page as `name`. `typed`: the code of their message, `by`: what the page calls the AI. */
    connect: (name: string, typed: string, by: string, open = false): Promise<string> => next(async () => {
      if (!/[.]json$/i.test(name)) throw new Error(`${name}: the font's file ends in .json`);
      if (page && !page.theirs.project) throw new Error("waiting for their font");
      if (page && file === name) return `connected already; ${file} is the font they have open`;
      if (page) throw new Error(`${file} is connected; they press Disconnect first`);
      const read = readCode(typed);
      if (!read) throw new Error(NO_CODE);
      if (open && !await around.exists(name)) throw new Error(`${name} does not exist`);
      shut();
      code = read;
      both = seen = fresh = picks = offered = null;
      openFile = open;
      unnamed = "";
      file = name;
      who = by;
      news = [];
      try { await wait(); } catch (e) { code = null; throw e; }
      return "Waiting for their page, which joins by itself.";
    }),
    /** Whether the page is there within `ms`. */
    arrived: (ms: number): Promise<boolean> => page?.held ? Promise.resolve(true) : new Promise((ok) => {
      const late = setTimeout(() => ok(false), ms);
      comers.push(() => { clearTimeout(late); ok(true); });
    }),
    /** Whether `name` is the file the page stands behind, or will. */
    holds: (name: unknown): boolean => name === file && file !== "",
  };
}

const withLetter = (s: Source, c: string, text: LetterText): Source => ({ ...s, letters: { ...s.letters, [c]: text } });

/** What the person changed, with the version of a letter they took in the words the AI gave it. */
function picked(taken: Taken, picks: Picks | null): Taken {
  const { source, changes } = taken, c = picks?.letter ?? "", is = picks && source.letters[c] && drawnLetter(source, c), said = changes.findIndex((l) => l.startsWith(`${c}: `));
  if (!picks || !is || said < 0) return taken;
  const at = picks.versions.findIndex((v) => { try { return JSON.stringify(letterText(drawnLetter(withLetter(source, c, v), c)!)) === JSON.stringify(letterText(is)); } catch { return false; } });
  if (at < 0) return taken;
  // Letters made of this one were written out from the drawing on the page, so those stay with it.
  const used = Object.entries(source.letters).some(([o, l]) => o !== c && l.shapes.some((s) => s.replace(/^cut +/, "").split(" ")[0] === `@${c}`));
  return { source: used ? source : withLetter(source, c, picks.versions[at]!), changes: changes.map((l, i) => (i === said ? `${c}: they have version ${at + 1} now` : l)) };
}

// A hand edit is already on disk. Apply only what changed on the page since the last shared copy.
function together(base: string, disk: string, page: string): string {
  const merge = (was: unknown, now: unknown, theirs: unknown, depth: number): unknown => {
    if (JSON.stringify(was) === JSON.stringify(theirs)) return now;
    if (!depth || ![was, now, theirs].every((v) => v === undefined || (v && typeof v === "object" && !Array.isArray(v)))) return theirs;
    const a = (was ?? {}) as Record<string, unknown>, b = (now ?? {}) as Record<string, unknown>, c = (theirs ?? {}) as Record<string, unknown>;
    return Object.fromEntries(Object.keys({ ...a, ...b, ...c }).map((k) => [k, merge(a[k], b[k], c[k], depth - 1)]));
  };
  return writeSource(readSource(JSON.stringify(merge(JSON.parse(base), JSON.parse(disk), JSON.parse(page), 2))));
}

function read(text: string): Record<string, unknown> {
  try {
    const m: unknown = JSON.parse(text);
    return typeof m === "object" && m !== null ? m as Record<string, unknown> : {};
  } catch { return {}; }
}
