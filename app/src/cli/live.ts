/**
 * The font a person has open on fontbend.com, as one of the AI's files. The page joins with a code the person enters and
 * sends its font as a project; that becomes the file. What the AI changes there goes to the page at once, as a step of its
 * History, and what the person changes comes into the file before the AI's next step (engine's take). Page and program are
 * on one computer, and nothing passes between them that goes anywhere else.
 */
import { newCode, readCode, shownCode } from "../core/liveCode";
import { readProject } from "../core/project";
import { AnotherFont, homesOf, ownOf, type Own } from "./engine";
import { engineOf, type Around } from "./run";
import { readSource, writeSource } from "./source";

export class Busy extends Error {}

/** The steps that change the file, so the page shows them. */
export const WRITES = ["change", "take", "hand"];

/** One page, as text both ways. */
export type Line = { send(text: string): void; close(): void; said: (text: string) => void; gone: () => void };
/** Waits for pages at one of the ports (core/liveCode); `at` says which. */
export type Listen = (met: (line: Line) => void) => Promise<{ readonly at: number; close(): void }>;

/** How long a code holds, how often it may be missed, how long a page may take to say its code, and to answer. */
const HOLDS = 10 * 60_000, MISSES = 5, HELLO = 20_000, ANSWER = 30_000;

/** The font as the page has it: `v` counts what it told of its font. */
type Told = { readonly v: number; readonly project: string };
type Answer = { readonly v: number; readonly done: boolean; readonly failed: boolean };
/** `theirs`: the font as the page has it now, `held`: as the file has it, by its number. `fonts`: projects that brought a font file. */
type Page = { readonly line: Line; theirs: Told; held: number; readonly fonts: string[]; readonly waits: Map<number, (a: Answer | null) => void> };

/** `heard`: a page joined, or it left. */
export function live(given: Around, listen: Listen, heard: (now: "joined" | "left") => void = () => {}) {
  let file = "", who = "AI", code = "", until = 0, misses = 0, door: Awaited<ReturnType<Listen>> | null = null;
  let page: Page | null = null, owns: readonly Own[] = [], count = 0, news: string[] = [];
  /** The name the file got for a font that has none on the page yet, which stays so there. */
  let unnamed = "", openFile = false;
  const around: Around = { ...given, own: () => owns };
  // The page's hello and the AI's steps take turns, so no two write the file at once.
  let turn: Promise<unknown> = Promise.resolve();
  const next = <T>(go: () => Promise<T>): Promise<T> => { const made = turn.then(go); turn = made.catch(() => {}); return made; };

  const text = async () => new TextDecoder().decode(await around.read(file));
  /** The file as the page takes it. */
  const project = async () => {
    const app = await engineOf(around), state = await app.stateOf(readSource(await text()));
    return app.projectOf(state.name === unnamed ? { ...state, name: null } : state, false);
  };
  /** The font as the page has it, made into the file. */
  const begun = async (from: string) => {
    const source = await (await engineOf(around)).sourceOf(from);
    unnamed = readProject(from)?.name === null ? source.name : "";
    await around.write(file, writeSource(source));
    return source.name;
  };
  /** A letter drawn before the AI's step belongs to the weight it was drawn at, as on the page, whatever the step did to the weight. */
  const settled = async (before: string) => {
    const app = await engineOf(around), was = await app.stateOf(readSource(before)).catch(() => null), source = readSource(await text());
    if (!was || !source.axes) return;
    const kept = await app.homed(source, homesOf(was));
    if (kept.settings !== source.settings) await around.write(file, writeSource(kept));
  };

  const shut = () => { door?.close(); door = null; code = ""; };
  const leave = (said: string) => {
    const was = page;
    if (!was) return;
    page = null;
    news.unshift(said);
    for (const w of was.waits.values()) w(null);
    was.line.gone();
    was.line.gone = () => {};
    was.line.close();
    heard("left");
  };

  /** Shows `set` on the page. "late": the person changed something first, which is in `theirs` now. */
  async function show(set: string, open = false): Promise<"done" | "late" | "failed" | "gone" | "silent"> {
    const to = page;
    if (!to) return "gone";
    const n = ++count;
    const answer = await new Promise<Answer | null | undefined>((ok) => {
      const late = setTimeout(() => ok(undefined), ANSWER);
      to.waits.set(n, (a) => { clearTimeout(late); ok(a); });
      to.line.send(JSON.stringify({ n, on: to.held, set, ...(open && { open }) }));
    });
    to.waits.delete(n);
    if (!answer) return answer === null ? "gone" : "silent";
    if (answer.failed) return "failed";
    if (!answer.done) return "late";
    to.held = answer.v;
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
      const current = await text(), { source, changes } = await (await engineOf(around)).take(readSource(base ?? current), now);
      if (joining && readProject(now)?.name === null) unnamed = source.name;
      const kept = joining && changes.length ? await backup() : "";
      if (changes.length) await around.write(file, base ? together(base, current, writeSource(source)) : writeSource(source));
      said = kept ? [`previous file saved as ${kept}`, ...changes] : changes;
    } catch (e) {
      if (!(e instanceof AnotherFont)) throw e;
      const kept = await backup();
      said = [`they opened another font, "${await begun(now)}"; ${file} holds it now, and what was in it is in ${kept}`];
    }
    from.held = v;
    return said;
  }

  async function begin(to: Page): Promise<void> {
    try {
      if (openFile) {
        await brought(to);
        if (await show(await project(), true) !== "done") throw new Error("their page did not open the file");
      } else if (await around.exists(file)) {
        news.push(...await theirs(true));
      } else {
        await brought(to);
        to.held = to.theirs.v;
        await begun(to.theirs.project);
      }
      if (page !== to) return;
      to.line.send(JSON.stringify({ ok: true, who }));
      heard("joined");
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
      if (page || !code || Date.now() > until || typed?.code !== code) {
        // Few tries for one code, so it can't be found by trying them all.
        if (code && --misses <= 0) code = "";
        line.send(JSON.stringify({ no: "code" }));
        return line.close();
      }
      shut();
      const joined: Page = { line, theirs: { v: 0, project: "" }, held: 0, fonts: [], waits: new Map() };
      const told = (v: number, project: string, file: unknown) => { joined.theirs = { v, project }; if (file === true) joined.fonts.push(project); };
      const font = setTimeout(() => { if (page === joined) leave("the page sent no font"); }, HELLO);
      page = joined;
      line.gone = () => { clearTimeout(font); if (page === joined) leave(`they disconnected; ${file} stays as it was last, and connect gives a new code`); };
      line.said = (said) => {
        const a = read(said);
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

  return {
    around,
    finish: () => next(async () => { shut(); leave("stopped"); }),
    /** Waits for the person's page as `name`; what to tell them. `by`: what the page calls the AI. */
    connect: (name: string, by: string, open = false): Promise<string> => next(async () => {
      if (!/[.]json$/i.test(name)) throw new Error(`${name}: the font's file ends in .json`);
      if (page && !page.theirs.project) throw new Error("waiting for their font");
      if (page && file === name) return `connected already; ${file} is the font they have open`;
      if (page) throw new Error(`${file} is connected; they press Disconnect first`);
      if (open && !await around.exists(name)) throw new Error(`${name} does not exist`);
      openFile = open;
      unnamed = "";
      file = name;
      who = by;
      news = [];
      door ??= await listen(met);
      code = newCode(door.at);
      misses = MISSES;
      until = Date.now() + HOLDS;
      const then = open ? `${name} opens on their page` : `the font they have open is in ${name}`;
      return `Tell them the code ${shownCode(code)}: on fontbend.com, in Chrome or Edge, they press "Connect an AI" at the lower left and enter it within 10 minutes.\nThen ${then}. From there on change shows on their page at once, and what they change comes into the file before your next step.`;
    }),
    /** Whether `name` is the file the page stands behind, or will. */
    holds: (name: unknown): boolean => name === file && file !== "",
    /** One step of the AI on that file, and what the person did before it. `writes`: it changes the file, so the page shows it. */
    step: <T>(writes: boolean, go: () => Promise<T>, base?: string): Promise<{ readonly said: string; readonly made: T }> => next(async () => {
      if (page && !page.theirs.project) throw new Error("waiting for their font");
      if (!page && code && Date.now() < until && !await around.exists(file)) throw new Error(`no one has entered the code ${shownCode(code)} yet; go on once they say so`);
      const said = [...news.splice(0), ...await theirs(false, base)], told = () => said.join("\n");
      if (!writes || !page) return { made: await go(), said: told() };
      for (let i = 0; i < 3; i++) {
        const before = await text(), made = await go();
        let set: string;
        try { await settled(before); set = await project(); } catch (e) { await around.write(file, before); throw e; }
        const came = await show(set);
        if (came === "failed") { await around.write(file, before); throw new Error("their page could not open the font after this change; the file is as it was before it"); }
        if (came !== "late") {
          said.push(...news.splice(0), ...(came === "silent" ? ["it has not shown this yet"] : []));
          return { made, said: told() };
        }
        await around.write(file, before);
        said.push(...await theirs(false, base));
      }
      if (base) news.push(...new Set(said));
      throw new Busy(`they are changing the font right now; try again in a moment\n${told()}`);
    }),
  };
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
